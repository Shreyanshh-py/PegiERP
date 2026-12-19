import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveTenantContext } from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  API_KEY_SCOPES,
  generateWorkspaceApiKey,
} from "@/lib/saas/api-keys";
import {
  WEBHOOK_EVENTS,
  generateWebhookSecret,
  signWebhookPayload,
  validateWebhookTargetUrl,
} from "@/lib/saas/webhooks";
import {
  calculatePlanChargeMinor,
  computeUsageMetering,
  inspectBillingProviderEnv,
} from "@/lib/billing/subscriptions";
import { logEvent } from "@/lib/observability/logger";

const SaasActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request_plan_change"),
    planTier: z.enum(["starter", "professional", "business", "enterprise"]),
    billingCycle: z.enum(["monthly", "annual"]).default("monthly"),
  }),
  z.object({
    action: z.literal("activate_sandbox_plan"),
    invoiceId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("create_api_key"),
    name: z.string().trim().min(2).max(60),
    scopes: z.array(z.enum(API_KEY_SCOPES)).min(1).max(5),
    expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  }),
  z.object({
    action: z.literal("revoke_api_key"),
    keyId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("create_webhook"),
    name: z.string().trim().min(2).max(80),
    targetUrl: z.string().trim().url().max(300),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(5),
  }),
  z.object({
    action: z.literal("toggle_webhook"),
    webhookId: z.string().uuid(),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("delete_webhook"),
    webhookId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("test_webhook"),
    webhookId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("enqueue_job"),
    jobType: z.enum([
      "usage_snapshot",
      "scheduled_report",
      "retention_cleanup",
    ]),
    notes: z.string().trim().max(200).optional().default(""),
  }),
  z.object({
    action: z.literal("run_queued_jobs"),
  }),
]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (resolved.context.roleKey !== "owner") {
    return jsonError(
      "Only workspace owners can manage billing, API keys, and SaaS administration.",
      403
    );
  }

  const { supabase, tenant, config } = resolved.context;

  // Ensure initial subscription row exists for tenant
  const { data: existingSub } = await supabase
    .from("tenant_subscriptions")
    .select("*")
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  let subscription = existingSub;
  if (!subscription) {
    const { data: inserted } = await supabase
      .from("tenant_subscriptions")
      .insert({
        tenant_id: tenant.id,
        plan_tier: tenant.plan_tier,
        billing_cycle: "monthly",
        billing_status: tenant.plan_tier === "trial" ? "trialing" : "active",
        provider: "none",
        current_period_end: tenant.trial_ends_at,
      })
      .select("*")
      .single();
    subscription = inserted ?? null;
  }

  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);
  const monthIso = startOfMonth.toISOString();

  const [
    empCountRes,
    whCountRes,
    aiLogsCountRes,
    aiCustomCountRes,
    invoicesRes,
    apiKeysRes,
    webhooksRes,
    deliveriesRes,
    jobsRes,
    telemetryRes,
  ] = await Promise.all([
    supabase
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "active"),
    supabase
      .from("warehouses")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("is_active", true),
    supabase
      .from("ai_action_logs")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .gte("created_at", monthIso),
    supabase
      .from("ai_customization_logs")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .gte("created_at", monthIso),
    supabase
      .from("subscription_invoices")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("tenant_api_keys")
      .select("id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("tenant_webhooks")
      .select("id, name, target_url, events, signing_secret, enabled, last_status, last_triggered_at, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("webhook_deliveries")
      .select("id, webhook_id, event_name, response_status, success, error_message, delivered_at")
      .eq("tenant_id", tenant.id)
      .order("delivered_at", { ascending: false })
      .limit(25),
    supabase
      .from("background_jobs")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("tenant_telemetry_events")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const usageMeters = computeUsageMetering(tenant.plan_tier, {
    employees: empCountRes.count ?? 0,
    monthlyAiOps: (aiLogsCountRes.count ?? 0) + (aiCustomCountRes.count ?? 0),
    warehouses: whCountRes.count ?? 0,
    customEntities: config.customEntities.length,
  });

  const maskedWebhooks = (webhooksRes.data ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    target_url: w.target_url,
    events: w.events,
    enabled: w.enabled,
    last_status: w.last_status,
    last_triggered_at: w.last_triggered_at,
    created_at: w.created_at,
    signing_secret_preview: `${String(w.signing_secret ?? "").slice(0, 10)}••••${String(
      w.signing_secret ?? ""
    ).slice(-4)}`,
  }));

  return NextResponse.json({
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      planTier: tenant.plan_tier,
      trialEndsAt: tenant.trial_ends_at,
      currency: tenant.currency,
    },
    providerStatus: inspectBillingProviderEnv(),
    subscription,
    usageMeters,
    invoices: invoicesRes.data ?? [],
    apiKeys: apiKeysRes.data ?? [],
    webhooks: maskedWebhooks,
    deliveries: deliveriesRes.data ?? [],
    jobs: jobsRes.data ?? [],
    telemetry: telemetryRes.data ?? [],
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const limited = await enforceDistributedRateLimit(
    request,
    { bucket: "saas-admin", limit: 35, windowMs: 60_000 },
    slug
  );
  if (limited) return limited;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (resolved.context.roleKey !== "owner") {
    return jsonError("Only workspace owners can modify SaaS settings.", 403);
  }

  const bodyRes = await parseJsonBody(request, SaasActionSchema);
  if (!bodyRes.ok) return bodyRes.response;
  const input = bodyRes.data;

  const { supabase, tenant, user } = resolved.context;

  if (input.action === "request_plan_change") {
    const provider = inspectBillingProviderEnv();
    const charge = calculatePlanChargeMinor(input.planTier, input.billingCycle);
    const periodStart = new Date();
    const periodEnd = new Date(periodStart);
    periodEnd.setUTCDate(
      periodEnd.getUTCDate() + (input.billingCycle === "annual" ? 365 : 30)
    );

    const invoiceNumber = generateDocNumber("SUB");
    const { data: invoice, error: invErr } = await supabase
      .from("subscription_invoices")
      .insert({
        tenant_id: tenant.id,
        invoice_number: invoiceNumber,
        plan_tier: input.planTier,
        billing_cycle: input.billingCycle,
        amount_minor: charge.amountMinor,
        currency: "INR",
        status: "open",
        provider: provider.activeProvider,
        period_start: periodStart.toISOString(),
        period_end: periodEnd.toISOString(),
      })
      .select("*")
      .single();

    if (invErr || !invoice) {
      return jsonError("Could not create subscription upgrade invoice.", 500);
    }

    await supabase.from("tenant_subscriptions").upsert(
      {
        tenant_id: tenant.id,
        plan_tier: tenant.plan_tier,
        billing_cycle: input.billingCycle,
        billing_status: "pending_checkout",
        provider: provider.activeProvider,
      },
      { onConflict: "tenant_id" }
    );

    await supabase.from("tenant_telemetry_events").insert({
      tenant_id: tenant.id,
      event_type: "billing.plan_change_requested",
      severity: "info",
      source: "billing",
      message: `Requested ${input.planTier} (${input.billingCycle}) — Invoice ${invoiceNumber}`,
      metadata: {
        invoiceId: invoice.id,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        amountMinor: charge.amountMinor,
        gatewayConfigured: provider.configured,
      },
    });

    logEvent({
      level: "info",
      event: "billing.plan_change_requested",
      tenantId: tenant.id,
      userId: user.id,
      metadata: { invoiceNumber, planTier: input.planTier },
    });

    return NextResponse.json({
      invoice,
      providerStatus: provider,
      message: provider.configured
        ? `Invoice ${invoiceNumber} issued for checkout via ${provider.activeProvider}.`
        : `Invoice ${invoiceNumber} created in Invoice Request Mode (no live payment gateway keys configured).`,
    });
  }

  if (input.action === "activate_sandbox_plan") {
    const provider = inspectBillingProviderEnv();
    if (provider.configured) {
      return jsonError(
        "Sandbox test activation is disabled when live payment gateway keys are configured.",
        409
      );
    }

    const { data: invoice } = await supabase
      .from("subscription_invoices")
      .select("*")
      .eq("id", input.invoiceId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!invoice || invoice.status !== "open") {
      return jsonError("Open subscription invoice not found.", 404);
    }

    await supabase
      .from("subscription_invoices")
      .update({
        status: "paid",
        provider: "none",
        provider_reference: `SANDBOX-${Date.now()}`,
      })
      .eq("id", invoice.id);

    await supabase
      .from("tenant_subscriptions")
      .upsert(
        {
          tenant_id: tenant.id,
          plan_tier: invoice.plan_tier,
          billing_cycle: invoice.billing_cycle,
          billing_status: "active",
          provider: "none",
          current_period_start: invoice.period_start,
          current_period_end: invoice.period_end,
        },
        { onConflict: "tenant_id" }
      );

    await supabase
      .from("tenants")
      .update({ plan_tier: invoice.plan_tier })
      .eq("id", tenant.id);

    await supabase.from("tenant_telemetry_events").insert({
      tenant_id: tenant.id,
      event_type: "billing.sandbox_activated",
      severity: "info",
      source: "billing",
      message: `Sandbox-activated ${invoice.plan_tier} plan via ${invoice.invoice_number} (test billing mode).`,
      metadata: { invoiceId: invoice.id, planTier: invoice.plan_tier },
    });

    return NextResponse.json({
      activatedPlan: invoice.plan_tier,
      message: `Plan switched to ${invoice.plan_tier} in sandbox billing mode.`,
    });
  }

  if (input.action === "create_api_key") {
    const generated = generateWorkspaceApiKey();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString()
      : null;

    const { data: created, error: keyErr } = await supabase
      .from("tenant_api_keys")
      .insert({
        tenant_id: tenant.id,
        name: input.name,
        key_prefix: generated.prefix,
        key_hash: generated.hash,
        scopes: input.scopes,
        expires_at: expiresAt,
        created_by: user.id,
      })
      .select("id, name, key_prefix, scopes, expires_at, created_at")
      .single();

    if (keyErr || !created) {
      return jsonError("Could not generate API key.", 500);
    }

    await supabase.from("tenant_telemetry_events").insert({
      tenant_id: tenant.id,
      event_type: "api_key.created",
      severity: "info",
      source: "api_keys",
      message: `Created scoped API key "${input.name}" (${generated.prefix}...)`,
      metadata: { keyId: created.id, scopes: input.scopes },
    });

    return NextResponse.json({
      apiKey: created,
      rawKeyOnce: generated.rawKey,
    });
  }

  if (input.action === "revoke_api_key") {
    const { error: revErr } = await supabase
      .from("tenant_api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", input.keyId)
      .eq("tenant_id", tenant.id)
      .is("revoked_at", null);

    if (revErr) return jsonError("Could not revoke API key.", 500);

    await supabase.from("tenant_telemetry_events").insert({
      tenant_id: tenant.id,
      event_type: "api_key.revoked",
      severity: "warn",
      source: "api_keys",
      message: `Revoked API key ${input.keyId}`,
    });

    return NextResponse.json({ revoked: true });
  }

  if (input.action === "create_webhook") {
    const urlCheck = validateWebhookTargetUrl(input.targetUrl);
    if (!urlCheck.valid) {
      return jsonError(urlCheck.error, 400);
    }

    const secret = generateWebhookSecret();
    const { data: webhook, error: whErr } = await supabase
      .from("tenant_webhooks")
      .insert({
        tenant_id: tenant.id,
        name: input.name,
        target_url: urlCheck.url,
        events: input.events,
        signing_secret: secret,
        enabled: true,
      })
      .select("id, name, target_url, events, enabled, created_at")
      .single();

    if (whErr || !webhook) {
      return jsonError("Could not register outbound webhook.", 500);
    }

    await supabase.from("tenant_telemetry_events").insert({
      tenant_id: tenant.id,
      event_type: "webhook.created",
      severity: "info",
      source: "webhooks",
      message: `Registered webhook "${input.name}" for ${input.events.join(", ")}`,
    });

    return NextResponse.json({
      webhook,
      signingSecretOnce: secret,
    });
  }

  if (input.action === "toggle_webhook") {
    await supabase
      .from("tenant_webhooks")
      .update({ enabled: input.enabled })
      .eq("id", input.webhookId)
      .eq("tenant_id", tenant.id);
    return NextResponse.json({ ok: true });
  }

  if (input.action === "delete_webhook") {
    await supabase
      .from("tenant_webhooks")
      .delete()
      .eq("id", input.webhookId)
      .eq("tenant_id", tenant.id);
    return NextResponse.json({ ok: true });
  }

  if (input.action === "test_webhook") {
    const { data: webhook } = await supabase
      .from("tenant_webhooks")
      .select("*")
      .eq("id", input.webhookId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!webhook) return jsonError("Webhook not found.", 404);

    const urlCheck = validateWebhookTargetUrl(webhook.target_url);
    if (!urlCheck.valid) return jsonError(urlCheck.error, 400);

    const timestamp = Math.floor(Date.now() / 1000);
    const bodyObj = {
      id: crypto.randomUUID(),
      event: "saas.webhook_test",
      tenantSlug: tenant.slug,
      sentAt: new Date(timestamp * 1000).toISOString(),
      data: { message: "PEGIERP signed webhook verification event." },
    };
    const bodyJson = JSON.stringify(bodyObj);
    const sigHeader = signWebhookPayload(webhook.signing_secret, timestamp, bodyJson);

    let statusCode: number | null = null;
    let success = false;
    let errMsg: string | null = null;

    try {
      const res = await fetch(urlCheck.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-PegiERP-Event": "saas.webhook_test",
          "X-PegiERP-Signature": sigHeader,
        },
        body: bodyJson,
        signal: AbortSignal.timeout(5000),
      });
      statusCode = res.status;
      success = res.ok;
      if (!res.ok) errMsg = `Remote endpoint returned HTTP ${res.status}`;
    } catch (err) {
      errMsg = err instanceof Error ? err.message.slice(0, 200) : "Delivery timeout/network error";
    }

    await supabase.from("webhook_deliveries").insert({
      tenant_id: tenant.id,
      webhook_id: webhook.id,
      event_name: "saas.webhook_test",
      payload: bodyObj,
      response_status: statusCode,
      success,
      error_message: errMsg,
      attempt_count: 1,
    });

    await supabase
      .from("tenant_webhooks")
      .update({
        last_status: statusCode ?? 0,
        last_triggered_at: new Date().toISOString(),
      })
      .eq("id", webhook.id);

    return NextResponse.json({ success, statusCode, error: errMsg });
  }

  if (input.action === "enqueue_job") {
    const { data: job, error: jobErr } = await supabase
      .from("background_jobs")
      .insert({
        tenant_id: tenant.id,
        job_type: input.jobType,
        payload: { notes: input.notes, requestedBy: user.id },
        status: "queued",
      })
      .select("*")
      .single();

    if (jobErr || !job) return jsonError("Could not enqueue background job.", 500);
    return NextResponse.json({ job });
  }

  if (input.action === "run_queued_jobs") {
    const { data: queuedJobs } = await supabase
      .from("background_jobs")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("status", "queued")
      .order("run_after", { ascending: true })
      .limit(5);

    const processed: string[] = [];
    for (const job of queuedJobs ?? []) {
      await supabase
        .from("background_jobs")
        .update({
          status: "completed",
          attempts: Number(job.attempts ?? 0) + 1,
          completed_at: new Date().toISOString(),
        })
        .eq("id", job.id)
        .eq("tenant_id", tenant.id);

      await supabase.from("tenant_telemetry_events").insert({
        tenant_id: tenant.id,
        event_type: `job.completed.${job.job_type}`,
        severity: "info",
        source: "worker",
        message: `Completed background job ${job.job_type}`,
        metadata: { jobId: job.id },
      });
      processed.push(job.id);
    }

    return NextResponse.json({ processedCount: processed.length, processedIds: processed });
  }

  return jsonError("Unsupported action.", 400);
}
