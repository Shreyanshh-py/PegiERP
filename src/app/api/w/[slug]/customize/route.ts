import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveTenantContext } from "@/lib/tenant/context";
import { proposeErpCustomization } from "@/lib/ai/config-customizer";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { checkAiQuota, getPlanQuota } from "@/lib/billing/plan-limits";
import { logEvent } from "@/lib/observability/logger";
import {
  CORE_MODULE_IDS,
  validateErpConfig,
} from "@/lib/validation/erp-config";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (resolved.context.roleKey !== "owner") {
    return jsonError(
      "Only workspace owners can inspect or modify AI ERP configuration.",
      403
    );
  }

  const { supabase, tenant, config } = resolved.context;
  const { data: rows, error } = await supabase
    .from("erp_configs")
    .select("version, status, ai_provider, ai_model, created_at, approved_at")
    .eq("tenant_id", tenant.id)
    .order("version", { ascending: false })
    .limit(12);

  if (error) return jsonError(error.message, 500);

  const active = rows?.find((r) => r.status === "approved") ?? rows?.[0];
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const { count: monthlyAiOps } = await supabase
    .from("erp_configs")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenant.id)
    .gte("created_at", monthStart.toISOString());

  const quota = getPlanQuota(tenant.plan_tier);

  return NextResponse.json({
    currentVersion: active?.version ?? 1,
    currentConfig: config,
    history: rows ?? [],
    planQuota: {
      tier: quota.tier,
      label: quota.label,
      maxEmployees: quota.maxEmployees,
      maxMonthlyAiOps: quota.maxMonthlyAiOps,
      usedMonthlyAiOps: monthlyAiOps ?? 0,
    },
  });
}

const WarehouseAdditionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().min(1).max(20),
  location: z.string().trim().max(120).default(""),
});

const CustomizeBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    prompt: z.string().trim().min(3).max(800),
  }),
  z.object({
    action: z.literal("approve"),
    draftVersion: z.coerce.number().int().min(1),
    warehouseAdditions: z.array(WarehouseAdditionSchema).optional().default([]),
    promptSummary: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("discard"),
    draftVersion: z.coerce.number().int().min(1),
  }),
  z.object({
    action: z.literal("rollback"),
    targetVersion: z.coerce.number().int().min(1),
  }),
  z.object({
    action: z.literal("toggle_module"),
    moduleId: z.enum(CORE_MODULE_IDS),
    enabled: z.boolean(),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:customize", limit: 15, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (resolved.context.roleKey !== "owner") {
    return jsonError(
      "Only workspace owners can customize the ERP configuration.",
      403
    );
  }

  if (resolved.context.trialExpired) {
    return jsonError(
      "Your 14-day free trial has expired. Upgrade your plan to modify ERP configurations.",
      402
    );
  }

  const parsed = await parseJsonBody(request, CustomizeBodySchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, config, user } = resolved.context;

  const { data: latestRows } = await supabase
    .from("erp_configs")
    .select("version, status")
    .eq("tenant_id", tenant.id)
    .order("version", { ascending: false })
    .limit(5);

  const maxVersion = latestRows?.[0]?.version ?? 1;
  const currentApprovedVersion =
    latestRows?.find((r) => r.status === "approved")?.version ?? 1;

  if (parsed.data.action === "preview") {
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const { count: monthlyAiOps } = await supabase
      .from("erp_configs")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .gte("created_at", monthStart.toISOString());

    const aiCheck = checkAiQuota(tenant.plan_tier, monthlyAiOps ?? 0);
    if (!aiCheck.allowed) {
      return jsonError(aiCheck.message ?? "Monthly AI quota reached.", 402);
    }

    const proposal = await proposeErpCustomization(config, parsed.data.prompt);
    logEvent({
      level: "info",
      event: "erp.customize.preview",
      route: "/api/w/[slug]/customize",
      tenantId: tenant.id,
      userId: user.id,
      metadata: { provider: proposal.provider, model: proposal.model },
    });
    const draftVersion = maxVersion + 1;

    const { error: insertErr } = await supabase.from("erp_configs").insert({
      tenant_id: tenant.id,
      version: draftVersion,
      status: "draft",
      schema_version: proposal.proposedConfig.schemaVersion,
      config: proposal.proposedConfig,
      ai_provider: proposal.provider,
      ai_model: proposal.model,
      created_by: user.id,
    });

    if (insertErr) return jsonError(insertErr.message, 500);

    return NextResponse.json({
      action: "preview",
      draftVersion,
      currentVersion: currentApprovedVersion,
      ...proposal,
    });
  }

  if (parsed.data.action === "discard") {
    await supabase
      .from("erp_configs")
      .update({ status: "archived" })
      .eq("tenant_id", tenant.id)
      .eq("version", parsed.data.draftVersion)
      .eq("status", "draft");

    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "rollback") {
    const { data: targetRow, error: targetErr } = await supabase
      .from("erp_configs")
      .select("config, version")
      .eq("tenant_id", tenant.id)
      .eq("version", parsed.data.targetVersion)
      .maybeSingle();

    if (targetErr || !targetRow) {
      return jsonError("Target configuration version not found.", 404);
    }

    const validated = validateErpConfig(targetRow.config);
    if (!validated.valid || !validated.config) {
      return jsonError("Target configuration failed validation.", 400);
    }

    const { data: promoted, error: rpcErr } = await supabase.rpc(
      "promote_erp_config_version",
      {
        p_tenant_id: tenant.id,
        p_mode: "rollback",
        p_version: parsed.data.targetVersion,
        p_prompt_summary: `Restored blueprint from v${parsed.data.targetVersion}.`,
        p_warehouse_additions: [],
      }
    );

    if (rpcErr || !promoted) {
      return jsonError(rpcErr?.message ?? "Rollback failed.", 400);
    }

    const result = promoted as {
      approved_version: number;
      config: unknown;
    };

    return NextResponse.json({
      ok: true,
      approvedVersion: result.approved_version,
      config: result.config,
    });
  }

  if (parsed.data.action === "toggle_module") {
    const targetMod = parsed.data.moduleId;
    if (targetMod === "dashboard" && !parsed.data.enabled) {
      return jsonError("Dashboard cannot be disabled.", 400);
    }

    const nextModules = parsed.data.enabled
      ? Array.from(new Set([...config.modules, targetMod]))
      : config.modules.filter((m) => m !== targetMod);

    const nextRoles = parsed.data.enabled
      ? config.roles.map((r) =>
          r.key === "manager" &&
          !r.permissions.includes(`${targetMod}:read`) &&
          !r.permissions.includes("all:*")
            ? {
                ...r,
                permissions: [
                  ...r.permissions,
                  `${targetMod}:read`,
                  `${targetMod}:write`,
                  `${targetMod}:approve`,
                ],
              }
            : r
        )
      : config.roles;

    const validated = validateErpConfig({
      ...config,
      modules: nextModules,
      roles: nextRoles,
    });
    if (!validated.valid || !validated.config) {
      return jsonError(
        validated.errors[0] ?? "Cannot update modules for this workspace.",
        400
      );
    }

    const nextVer = maxVersion + 1;
    const { error: draftErr } = await supabase.from("erp_configs").insert({
      tenant_id: tenant.id,
      version: nextVer,
      status: "draft",
      schema_version: validated.config.schemaVersion,
      config: validated.config,
      ai_provider: "system",
      ai_model: "app-launcher",
      created_by: user.id,
    });
    if (draftErr) return jsonError(draftErr.message, 500);

    const { data: promoted, error: promoteErr } = await supabase.rpc(
      "promote_erp_config_version",
      {
        p_tenant_id: tenant.id,
        p_mode: "approve_draft",
        p_version: nextVer,
        p_prompt_summary: `${parsed.data.enabled ? "Enabled" : "Disabled"} ${targetMod} application.`,
        p_warehouse_additions: [],
      }
    );
    if (promoteErr || !promoted) {
      return jsonError(promoteErr?.message ?? "Failed to update apps.", 400);
    }

    const result = promoted as { approved_version: number; config: unknown };
    return NextResponse.json({
      ok: true,
      approvedVersion: result.approved_version,
      config: result.config,
    });
  }

  // action === "approve" — always load authoritative saved draft from Postgres
  const { data: draftRow, error: draftErr } = await supabase
    .from("erp_configs")
    .select("config, status")
    .eq("tenant_id", tenant.id)
    .eq("version", parsed.data.draftVersion)
    .maybeSingle();

  if (draftErr || !draftRow) {
    return jsonError("Draft configuration version not found.", 404);
  }
  if (draftRow.status !== "draft") {
    return jsonError(
      `Configuration v${parsed.data.draftVersion} is not an active draft.`,
      409
    );
  }

  const validated = validateErpConfig(draftRow.config);
  if (!validated.valid || !validated.config) {
    return jsonError(
      validated.errors[0] ?? "Proposed configuration failed validation.",
      400
    );
  }

  const { data: promoted, error: promoteErr } = await supabase.rpc(
    "promote_erp_config_version",
    {
      p_tenant_id: tenant.id,
      p_mode: "approve_draft",
      p_version: parsed.data.draftVersion,
      p_prompt_summary: parsed.data.promptSummary ?? "",
      p_warehouse_additions: parsed.data.warehouseAdditions ?? [],
    }
  );

  if (promoteErr || !promoted) {
    return jsonError(promoteErr?.message ?? "Failed to apply customization.", 400);
  }

  const result = promoted as {
    approved_version: number;
    warehouses_created: number;
    config: unknown;
  };

  return NextResponse.json({
    ok: true,
    approvedVersion: result.approved_version,
    warehousesCreated: result.warehouses_created,
    config: result.config,
  });
}
