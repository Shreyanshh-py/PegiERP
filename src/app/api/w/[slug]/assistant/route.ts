import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveTenantContext } from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { fromMinorUnits, toMinorUnits } from "@/lib/erp/money";
import {
  AI_TOOL_REGISTRY,
  assertAiToolAuthorized,
  validateAiToolArgs,
  type AiToolName,
} from "@/lib/ai/ai-tool-registry";
import {
  DOCUMENT_KINDS,
  ExtractedDocumentSchema,
} from "@/lib/ai/document-intelligence";
import {
  executeApprovedMutatingAiTool,
  executeReadOnlyAiTool,
  extractDocumentWithAi,
  planAiAssistantAction,
} from "@/lib/ai/universal-assistant";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const { supabase, tenant, user, roleKey } = resolved.context;

  const [logsRes, docsRes] = await Promise.all([
    supabase
      .from("ai_action_logs")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("ai_document_extractions")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  return NextResponse.json({
    roleKey,
    userId: user.id,
    actionLogs: logsRes.data ?? [],
    documentExtractions: docsRes.data ?? [],
  });
}

const AssistantPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("chat"),
    prompt: z.string().trim().min(2).max(800),
    activeModule: z.string().trim().max(40).default("dashboard"),
  }),
  z.object({
    action: z.literal("approve_action"),
    logId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("reject_action"),
    logId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("extract_document"),
    kind: z.enum(DOCUMENT_KINDS),
    fileName: z.string().trim().max(120).default("pasted-document.txt"),
    rawText: z.string().trim().min(10).max(12000),
  }),
  z.object({
    action: z.literal("import_extracted_draft"),
    extractionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("discard_extracted_draft"),
    extractionId: z.string().uuid(),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:assistant", limit: 30, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const parsed = await parseJsonBody(request, AssistantPostSchema);
  if (!parsed.ok) return parsed.response;

  const {
    supabase,
    tenant,
    config,
    user,
    roleKey,
    iamPermissions,
    hasIamRoleRow,
    trialExpired,
  } = resolved.context;
  const payload = parsed.data;

  if (payload.action === "chat") {
    const plan = await planAiAssistantAction({
      prompt: payload.prompt,
      activeModule: payload.activeModule,
      config,
      roleKey,
    });

    const authCheck = assertAiToolAuthorized({
      toolName: plan.toolName,
      config,
      roleKey,
      trialExpired,
      iamPermissions,
      hasIamRoleRow,
    });

    if (!authCheck.allowed) {
      await supabase.from("ai_action_logs").insert({
        tenant_id: tenant.id,
        actor_user_id: user.id,
        role_key: roleKey,
        active_module: payload.activeModule,
        user_prompt: payload.prompt,
        intent_summary: plan.summary,
        tool_name: plan.toolName,
        risk_tier: plan.riskTier,
        tool_args: plan.args,
        approval_status: "failed",
        execution_result: { error: authCheck.reason },
      });
      return jsonError(authCheck.reason, authCheck.status);
    }

    if (plan.riskTier === "read_only") {
      const output = await executeReadOnlyAiTool({
        toolName: plan.toolName,
        args: plan.args,
        supabase,
        tenantId: tenant.id,
        currency: config.business.currency,
      });

      const { data: logRow } = await supabase
        .from("ai_action_logs")
        .insert({
          tenant_id: tenant.id,
          actor_user_id: user.id,
          role_key: roleKey,
          active_module: payload.activeModule,
          user_prompt: payload.prompt,
          intent_summary: plan.summary,
          tool_name: plan.toolName,
          risk_tier: plan.riskTier,
          tool_args: plan.args,
          approval_status: "auto_executed",
          execution_result: output,
          records_affected: output.recordsAffected,
        })
        .select("*")
        .single();

      return NextResponse.json({
        mode: "executed",
        provider: plan.provider,
        model: plan.model,
        log: logRow,
        output,
      });
    }

    // Mutating / approval_required action — NEVER execute silently; create pending_approval log
    const { data: pendingRow, error: insErr } = await supabase
      .from("ai_action_logs")
      .insert({
        tenant_id: tenant.id,
        actor_user_id: user.id,
        role_key: roleKey,
        active_module: payload.activeModule,
        user_prompt: payload.prompt,
        intent_summary: plan.summary,
        tool_name: plan.toolName,
        risk_tier: plan.riskTier,
        tool_args: plan.args,
        approval_status: "pending_approval",
        execution_result: {},
      })
      .select("*")
      .single();

    if (insErr) return jsonError(insErr.message, 500);

    return NextResponse.json({
      mode: "pending_approval",
      provider: plan.provider,
      model: plan.model,
      log: pendingRow,
    });
  }

  if (payload.action === "approve_action") {
    const { data: logRow, error: fetchErr } = await supabase
      .from("ai_action_logs")
      .select("*")
      .eq("id", payload.logId)
      .eq("tenant_id", tenant.id)
      .single();

    if (fetchErr || !logRow) return jsonError("Pending AI action not found.", 404);
    if (logRow.approval_status !== "pending_approval") {
      return jsonError("This AI action has already been processed.", 409);
    }

    const toolName = logRow.tool_name as AiToolName;
    if (!AI_TOOL_REGISTRY[toolName]) {
      return jsonError("Unknown tool on action log.", 400);
    }

    const argsCheck = validateAiToolArgs(toolName, logRow.tool_args);
    if (!argsCheck.ok) return jsonError(argsCheck.error, 400);

    try {
      const output = await executeApprovedMutatingAiTool({
        toolName,
        args: argsCheck.args,
        supabase,
        tenantId: tenant.id,
        userId: user.id,
        config,
        roleKey,
        trialExpired,
      });

      const { data: updated } = await supabase
        .from("ai_action_logs")
        .update({
          approval_status: "executed",
          approved_by: user.id,
          approved_at: new Date().toISOString(),
          execution_result: output,
          records_affected: output.recordsAffected,
        })
        .eq("id", logRow.id)
        .eq("tenant_id", tenant.id)
        .select("*")
        .single();

      return NextResponse.json({ ok: true, log: updated, output });
    } catch (execErr) {
      return jsonError(
        execErr instanceof Error ? execErr.message : "Failed to execute AI action.",
        400
      );
    }
  }

  if (payload.action === "reject_action") {
    const { data: updated, error } = await supabase
      .from("ai_action_logs")
      .update({
        approval_status: "rejected",
        approved_by: user.id,
        approved_at: new Date().toISOString(),
      })
      .eq("id", payload.logId)
      .eq("tenant_id", tenant.id)
      .eq("approval_status", "pending_approval")
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ ok: true, log: updated });
  }

  if (payload.action === "extract_document") {
    if (trialExpired) {
      return jsonError("Trial expired. Upgrade plan to run Document Intelligence.", 402);
    }
    const { extracted, provider } = await extractDocumentWithAi({
      kind: payload.kind,
      rawText: payload.rawText,
    });

    const { data: row, error } = await supabase
      .from("ai_document_extractions")
      .insert({
        tenant_id: tenant.id,
        document_kind: payload.kind,
        file_name: payload.fileName,
        raw_excerpt: payload.rawText.slice(0, 600),
        extracted_data: extracted,
        confidence_notes: `${extracted.confidenceNotes} (via ${provider})`,
        status: "draft_review",
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ extraction: row }, { status: 201 });
  }

  if (payload.action === "discard_extracted_draft") {
    const { error } = await supabase
      .from("ai_document_extractions")
      .update({ status: "discarded", reviewed_by: user.id })
      .eq("id", payload.extractionId)
      .eq("tenant_id", tenant.id);
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ ok: true });
  }

  // import_extracted_draft — requires explicit human review and imports strictly as DRAFT records
  if (trialExpired) {
    return jsonError("Trial expired. Upgrade plan to import drafts.", 402);
  }

  const { data: extRow, error: extErr } = await supabase
    .from("ai_document_extractions")
    .select("*")
    .eq("id", payload.extractionId)
    .eq("tenant_id", tenant.id)
    .single();

  if (extErr || !extRow) return jsonError("Extracted document draft not found.", 404);
  if (extRow.status !== "draft_review") {
    return jsonError("This extracted draft has already been processed.", 409);
  }

  const parsedDoc = ExtractedDocumentSchema.safeParse(extRow.extracted_data);
  if (!parsedDoc.success) {
    return jsonError("Stored extracted payload failed schema validation.", 400);
  }
  const docData = parsedDoc.data;

  if (
    extRow.document_kind === "supplier_bill" ||
    extRow.document_kind === "purchase_order"
  ) {
    const authPo = assertAiToolAuthorized({
      toolName: "create_purchase_order_draft",
      config,
      roleKey,
      trialExpired,
      iamPermissions,
      hasIamRoleRow,
    });
    if (!authPo.allowed) return jsonError(authPo.reason, authPo.status);

    const items = (docData.lineItems.length > 0
      ? docData.lineItems
      : [{ sku: "", name: docData.documentNumber || "Imported Item", qty: 1, unitPrice: docData.totalAmount }]
    ).map((i) => ({
      product_id: null,
      sku: i.sku,
      name: i.name,
      qty: i.qty,
      received_qty: 0,
      unit_cost: i.unitPrice,
      line_total: fromMinorUnits(i.qty * toMinorUnits(i.unitPrice)),
    }));

    const { error: poErr } = await supabase.from("purchase_orders").insert({
      tenant_id: tenant.id,
      po_number: generateDocNumber("PO"),
      supplier_name: docData.partyName || "Extracted Supplier",
      status: "draft",
      total_amount: docData.totalAmount,
      items,
      notes: `Imported from Document Intelligence (${extRow.file_name})`,
      created_by: user.id,
    });
    if (poErr) return jsonError(poErr.message, 400);
  } else if (extRow.document_kind === "product_catalog") {
    const items = docData.lineItems.slice(0, 30);
    for (const item of items) {
      const sku = (item.sku || generateDocNumber("SKU")).toUpperCase().slice(0, 40);
      await supabase.from("products").upsert(
        {
          tenant_id: tenant.id,
          sku,
          name: item.name,
          selling_price: item.unitPrice,
          stock_quantity: item.qty,
          reorder_level: 10,
        },
        { onConflict: "tenant_id,sku" }
      );
    }
  } else {
    const authQ = assertAiToolAuthorized({
      toolName: "create_sales_quotation_draft",
      config,
      roleKey,
      trialExpired,
      iamPermissions,
      hasIamRoleRow,
    });
    if (!authQ.allowed) return jsonError(authQ.reason, authQ.status);

    await supabase.from("sales_quotations").insert({
      tenant_id: tenant.id,
      quote_number: generateDocNumber("QTN"),
      customer_name: docData.partyName || "Extracted Customer",
      status: "draft",
      total_minor: toMinorUnits(docData.totalAmount),
      subtotal_minor: toMinorUnits(docData.totalAmount),
      tax_minor: toMinorUnits(docData.taxAmount),
      items: docData.lineItems.map((i) => ({
        sku: i.sku,
        name: i.name,
        qty: i.qty,
        unit_price: i.unitPrice,
      })),
      notes: `Imported from Document Intelligence (${extRow.file_name})`,
      created_by: user.id,
    });
  }

  await supabase
    .from("ai_document_extractions")
    .update({ status: "approved_imported", reviewed_by: user.id })
    .eq("id", extRow.id)
    .eq("tenant_id", tenant.id);

  return NextResponse.json({ ok: true, importedKind: extRow.document_kind });
}
