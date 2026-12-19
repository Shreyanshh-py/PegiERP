import { NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
import { validateCustomFieldValues } from "@/lib/tenant/permissions";
import { emitWorkflowEvent } from "@/lib/erp/workflow-engine";
import { postJournalForPurchaseReceipt } from "@/lib/accounting/accounting-service";
import { logEvent } from "@/lib/observability/logger";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  fromMinorUnits,
  multiplyQuantityByUnitPriceMinor,
  sumMinorUnits,
  toMinorUnits,
} from "@/lib/erp/money";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "purchases", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [
    poRes,
    suppliersRes,
    productsRes,
    warehousesRes,
    reqsRes,
    grnsRes,
    approvalsRes,
  ] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select(
        "id, po_number, supplier_id, supplier_name, status, total_amount, items, expected_date, received_at, notes, custom_fields, created_at"
      )
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("suppliers")
      .select("id, name, contact_name, email, phone, city, payment_terms")
      .eq("tenant_id", tenant.id)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("id, sku, name, cost_price, stock_quantity")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("warehouses")
      .select("id, name, code")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("is_default", { ascending: false }),
    supabase
      .from("purchase_requisitions")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(40),
    supabase
      .from("goods_receipts")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("received_at", { ascending: false })
      .limit(40),
    supabase
      .from("approval_requests")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("module", "purchases")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  if (poRes.error) return jsonError(poRes.error.message, 500);

  return NextResponse.json({
    purchaseOrders: poRes.data ?? [],
    suppliers: suppliersRes.data ?? [],
    products: productsRes.data ?? [],
    warehouses: warehousesRes.data ?? [],
    requisitions: reqsRes.data ?? [],
    goodsReceipts: grnsRes.data ?? [],
    approvals: approvalsRes.data ?? [],
  });
}

const CreateSupplierSchema = z.object({
  action: z.literal("create_supplier"),
  name: z.string().trim().min(1).max(120),
  contactName: z.string().trim().max(100).default(""),
  email: z.string().trim().max(140).default(""),
  phone: z.string().trim().max(40).default(""),
  city: z.string().trim().max(80).default(""),
  paymentTerms: z.string().trim().max(60).default("Net 30"),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

const PurchaseLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  sku: z.string().trim().max(60).default(""),
  name: z.string().trim().min(1).max(140),
  qty: z.coerce.number().int().min(1).max(1_000_000),
  unitCost: z.coerce.number().min(0).max(100_000_000),
});

const CreatePurchaseOrderSchema = z.object({
  action: z.literal("create_po").optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  supplierId: z.string().uuid().optional().nullable(),
  supplierName: z.string().trim().min(1).max(120),
  expectedDate: z.string().optional().nullable(),
  notes: z.string().trim().max(500).default(""),
  items: z.array(PurchaseLineSchema).min(1).max(100),
});

const CreateRequisitionSchema = z.object({
  action: z.literal("create_requisition"),
  department: z.string().trim().min(1).max(80).default("Operations"),
  requestedByName: z.string().trim().min(1).max(120),
  neededBy: z.string().nullable().optional(),
  notes: z.string().trim().max(400).default(""),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional().nullable(),
        name: z.string().trim().min(1).max(140),
        qty: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

const PurchasesPostSchema = z.union([
  CreateSupplierSchema,
  CreateRequisitionSchema,
  CreatePurchaseOrderSchema,
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:purchases:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "purchases", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, PurchasesPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, config, user } = auth.context;
  const payload = parsed.data;

  if (payload.action === "create_supplier") {
    const cf = validateCustomFieldValues(
      config,
      "suppliers",
      payload.customFields
    );
    if (!cf.valid) return jsonError(cf.errors[0], 400);

    const { data, error } = await supabase
      .from("suppliers")
      .insert({
        tenant_id: tenant.id,
        name: payload.name,
        contact_name: payload.contactName,
        email: payload.email,
        phone: payload.phone,
        city: payload.city,
        payment_terms: payload.paymentTerms,
        custom_fields: cf.data,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ supplier: data }, { status: 201 });
  }

  if (payload.action === "create_requisition") {
    const { data, error } = await supabase
      .from("purchase_requisitions")
      .insert({
        tenant_id: tenant.id,
        req_number: generateDocNumber("PR"),
        department: payload.department,
        requested_by_name: payload.requestedByName,
        needed_by: payload.neededBy || null,
        status: "pending_approval",
        items: payload.items,
        notes: payload.notes,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ requisition: data }, { status: 201 });
  }

  const headerIdempotencyKey =
    request.headers.get("Idempotency-Key")?.trim().slice(0, 120) ||
    payload.idempotencyKey ||
    null;

  if (headerIdempotencyKey) {
    const { data: existingPo } = await supabase
      .from("purchase_orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("idempotency_key", headerIdempotencyKey)
      .maybeSingle();

    if (existingPo) {
      return NextResponse.json({
        purchaseOrder: existingPo,
        idempotentReplay: true,
      });
    }
  }

  const productIds = Array.from(
    new Set(
      payload.items
        .map((i) => i.productId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const validProductIds = new Set<string>();
  if (productIds.length > 0) {
    const { data: catalogRows, error: catErr } = await supabase
      .from("products")
      .select("id")
      .eq("tenant_id", tenant.id)
      .in("id", productIds);
    if (catErr) return jsonError(catErr.message, 500);
    for (const row of catalogRows ?? []) {
      validProductIds.add(row.id);
    }
  }

  const lineMinorTotals: number[] = [];
  const normalizedItems = [];

  for (const item of payload.items) {
    if (item.productId && !validProductIds.has(item.productId)) {
      return jsonError(
        `Referenced product '${item.name}' does not belong to this workspace.`,
        400
      );
    }
    const unitCostMinor = toMinorUnits(item.unitCost);
    const lineMinor = multiplyQuantityByUnitPriceMinor(item.qty, unitCostMinor);
    lineMinorTotals.push(lineMinor);

    normalizedItems.push({
      product_id: item.productId ?? null,
      sku: item.sku,
      name: item.name,
      qty: item.qty,
      received_qty: 0,
      unit_cost: fromMinorUnits(unitCostMinor),
      line_total: fromMinorUnits(lineMinor),
    });
  }

  const totalMinor = sumMinorUnits(lineMinorTotals);
  const totalAmount = fromMinorUnits(totalMinor);

  const { data: po, error } = await supabase
    .from("purchase_orders")
    .insert({
      tenant_id: tenant.id,
      po_number: generateDocNumber("PO"),
      idempotency_key: headerIdempotencyKey,
      supplier_id: payload.supplierId ?? null,
      supplier_name: payload.supplierName,
      status: "draft",
      total_amount: totalAmount,
      items: normalizedItems,
      expected_date: payload.expectedDate || null,
      notes: payload.notes,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  // Create approval workflow gate when PO >= 50,000
  if (totalMinor >= 5_000_000) {
    await supabase.from("approval_requests").insert({
      tenant_id: tenant.id,
      module: "purchases",
      entity_id: po.id,
      entity_ref: po.po_number,
      rule_name: "High-value PO approval (>= 50,000)",
      amount_minor: totalMinor,
      status: "pending",
      requested_by: user.id,
    });
  }

  await emitWorkflowEvent({
    supabase,
    tenantId: tenant.id,
    config,
    trigger: "purchases.po_created",
    actorUserId: user.id,
    title: `Purchase order ${po.po_number}`,
    message: `Draft PO for ${po.supplier_name} (${tenant.currency} ${totalAmount.toFixed(2)}) created.`,
    severity: "info",
    metadata: { po_id: po.id, po_number: po.po_number },
  });

  return NextResponse.json({ purchaseOrder: po }, { status: 201 });
}

const PurchasePatchSchema = z.discriminatedUnion("action", [
  z.object({
    id: z.string().uuid(),
    action: z.enum(["approve", "receive", "cancel"]),
  }),
  z.object({
    action: z.literal("receive_partial"),
    id: z.string().uuid(),
    warehouseId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(300).default(""),
    receivedLines: z
      .array(
        z.object({
          productId: z.string().uuid(),
          qty: z.coerce.number().int().min(1),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal("decide_requisition"),
    requisitionId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
  }),
  z.object({
    action: z.literal("decide_approval"),
    approvalId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    notes: z.string().trim().max(240).default(""),
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:purchases:patch", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, PurchasePatchSchema);
  if (!parsed.ok) return parsed.response;

  const requiredAction = "approve";
  const auth = await requireTenantModuleAccess(slug, "purchases", requiredAction);
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, config, user } = auth.context;

  if (parsed.data.action === "receive_partial") {
    const { data, error } = await supabase.rpc("receive_purchase_partial", {
      p_tenant_id: tenant.id,
      p_po_id: parsed.data.id,
      p_warehouse_id: parsed.data.warehouseId ?? null,
      p_received_lines: parsed.data.receivedLines,
      p_notes: parsed.data.notes,
    });
    if (error) return jsonError(error.message, 400);

    const grnRes = data as {
      grn_id: string;
      grn_number: string;
      po_number: string;
      total_received_minor: number;
    };

    try {
      const { data: poRow } = await supabase
        .from("purchase_orders")
        .select("supplier_id, supplier_name")
        .eq("id", parsed.data.id)
        .eq("tenant_id", tenant.id)
        .maybeSingle();

      if (grnRes.total_received_minor > 0 && poRow) {
        await postJournalForPurchaseReceipt({
          supabase,
          tenantId: tenant.id,
          poId: grnRes.grn_id,
          poNumber: `${grnRes.po_number}/${grnRes.grn_number}`,
          supplierId: poRow.supplier_id ?? null,
          supplierName: poRow.supplier_name,
          entryDate: new Date().toISOString().slice(0, 10),
          totalAmount: fromMinorUnits(grnRes.total_received_minor),
        });
      }
    } catch (accErr) {
      logEvent({
        level: "warn",
        event: "accounting.partial_grn_post_failed",
        route: "/api/w/[slug]/purchases",
        tenantId: tenant.id,
        error: accErr,
      });
    }

    await emitWorkflowEvent({
      supabase,
      tenantId: tenant.id,
      config,
      trigger: "purchases.goods_received",
      actorUserId: user.id,
      title: `Goods Receipt ${grnRes.grn_number}`,
      message: `Received partial/GRN items against ${grnRes.po_number}.`,
      severity: "success",
      metadata: grnRes,
    });

    return NextResponse.json({ result: grnRes });
  }

  if (parsed.data.action === "decide_requisition") {
    const { data, error } = await supabase
      .from("purchase_requisitions")
      .update({ status: parsed.data.decision, approved_by: user.id })
      .eq("id", parsed.data.requisitionId)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ requisition: data });
  }

  if (parsed.data.action === "decide_approval") {
    const { data: reqRow, error: appErr } = await supabase
      .from("approval_requests")
      .update({
        status: parsed.data.decision,
        decision_notes: parsed.data.notes,
        decided_by: user.id,
        decided_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.approvalId)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (appErr) return jsonError(appErr.message, 400);

    if (parsed.data.decision === "approved" && reqRow.entity_id) {
      await supabase
        .from("purchase_orders")
        .update({ status: "approved" })
        .eq("id", reqRow.entity_id)
        .eq("tenant_id", tenant.id)
        .eq("status", "draft");
    }

    return NextResponse.json({ approval: reqRow });
  }

  if (parsed.data.action === "receive") {
    const { data, error } = await supabase.rpc("receive_purchase_order", {
      p_tenant_id: tenant.id,
      p_po_id: parsed.data.id,
    });

    if (error) return jsonError(error.message, 400);

    const res = data as { po_number: string; stock_items_updated: number };

    try {
      const { data: poRow } = await supabase
        .from("purchase_orders")
        .select("id, po_number, supplier_id, supplier_name, total_amount, received_at")
        .eq("id", parsed.data.id)
        .eq("tenant_id", tenant.id)
        .maybeSingle();
      if (poRow && Number(poRow.total_amount ?? 0) > 0) {
        await postJournalForPurchaseReceipt({
          supabase,
          tenantId: tenant.id,
          poId: poRow.id,
          poNumber: poRow.po_number,
          supplierId: poRow.supplier_id ?? null,
          supplierName: poRow.supplier_name,
          entryDate: (poRow.received_at ?? new Date().toISOString()).slice(0, 10),
          totalAmount: Number(poRow.total_amount),
        });
      }
    } catch (accErr) {
      logEvent({
        level: "warn",
        event: "accounting.purchase_receipt_post_failed",
        route: "/api/w/[slug]/purchases",
        tenantId: tenant.id,
        error: accErr,
      });
    }

    await emitWorkflowEvent({
      supabase,
      tenantId: tenant.id,
      config,
      trigger: "purchases.goods_received",
      actorUserId: user.id,
      title: `Goods received (${res.po_number})`,
      message: `Updated inventory stock for ${res.stock_items_updated} SKU(s).`,
      severity: "success",
      metadata: res,
    });

    return NextResponse.json({ result: res });
  }

  const { data: currentPo, error: fetchErr } = await supabase
    .from("purchase_orders")
    .select("id, status")
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (fetchErr || !currentPo) {
    return jsonError("Purchase order not found.", 404);
  }

  if (parsed.data.action === "approve" && currentPo.status !== "draft") {
    return jsonError(
      `Only draft purchase orders can be approved (current: ${currentPo.status}).`,
      409
    );
  }

  if (
    parsed.data.action === "cancel" &&
    (currentPo.status === "received" || currentPo.status === "partially_received")
  ) {
    return jsonError(
      "Purchase orders with received goods cannot be cancelled directly.",
      409
    );
  }

  const nextStatus = parsed.data.action === "approve" ? "approved" : "cancelled";
  const { data, error } = await supabase
    .from("purchase_orders")
    .update({ status: nextStatus })
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ purchaseOrder: data });
}
