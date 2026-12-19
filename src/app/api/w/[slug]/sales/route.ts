import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
} from "@/lib/tenant/context";
import {
  hasModulePermission,
  validateCustomFieldValues,
} from "@/lib/tenant/permissions";
import { emitWorkflowEvent } from "@/lib/erp/workflow-engine";
import {
  buildClassicInvoicePdf,
  orderRecordToInvoiceInput,
} from "@/lib/erp/invoice-pdf";
import { deliverInvoiceToCustomer } from "@/lib/erp/invoice-delivery";
import { postJournalForSalesInvoice } from "@/lib/accounting/accounting-service";
import { logEvent } from "@/lib/observability/logger";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  calculateGstBreakdownMinor,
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
  const auth = await requireTenantModuleAccess(slug, "sales", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [ordersRes, customersRes, productsRes, quotesRes, returnsRes] = await Promise.all([
    supabase
      .from("sales_orders")
      .select(
        "id, order_number, customer_id, customer_name, status, subtotal, discount_amount, total_amount, items, invoice_number, due_date, delivery_challan_number, dispatch_status, tracking_number, notes, custom_fields, created_at"
      )
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("customers")
      .select("id, name, category, email, phone, city")
      .eq("tenant_id", tenant.id)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("id, sku, name, selling_price, stock_quantity")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("sales_quotations")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("sales_returns")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  if (ordersRes.error) return jsonError(ordersRes.error.message, 500);

  return NextResponse.json({
    orders: ordersRes.data ?? [],
    customers: customersRes.data ?? [],
    products: productsRes.data ?? [],
    quotations: quotesRes.data ?? [],
    returns: returnsRes.data ?? [],
  });
}

const OrderLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  sku: z.string().trim().max(60).default(""),
  name: z.string().trim().min(1).max(140),
  qty: z.coerce.number().int().min(1).max(1_000_000),
  unitPrice: z.coerce.number().min(0).max(100_000_000),
});

const CreateSalesOrderSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  customerId: z.string().uuid().optional().nullable(),
  customerName: z.string().trim().min(1).max(120),
  customerEmail: z.string().trim().max(140).optional().default(""),
  customerPhone: z.string().trim().max(40).optional().default(""),
  gstRate: z.coerce.number().min(0).max(28).optional().default(0),
  supplyType: z.enum(["intra_state", "inter_state"]).optional().default("intra_state"),
  discountAmount: z.coerce.number().min(0).default(0),
  dueDate: z.string().optional().nullable(),
  notes: z.string().trim().max(500).default(""),
  issueImmediately: z.boolean().optional().default(false),
  items: z.array(OrderLineSchema).min(1).max(100),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

type ApprovalRpcResult = {
  order_number: string;
  invoice_number: string;
  already_invoiced?: boolean;
  low_stock_alerts: {
    product_id: string;
    name: string;
    stock_quantity: number;
    reorder_level: number;
  }[];
};

async function issueAndDeliverInvoice(params: {
  requestUrl: string;
  slug: string;
  supabase: Parameters<typeof emitWorkflowEvent>[0]["supabase"];
  tenant: {
    id: string;
    name: string;
    slug: string;
    industry: string;
    currency: string;
  };
  config: Parameters<typeof emitWorkflowEvent>[0]["config"];
  userId: string;
  orderId: string;
  skipApprovalRpc?: boolean;
}) {
  const { supabase, tenant, config, userId, orderId } = params;
  const deductStock = config.modules.includes("inventory");
  let approvalRes: ApprovalRpcResult | null = null;

  if (!params.skipApprovalRpc) {
    const { data, error } = await supabase.rpc("approve_sales_invoice", {
      p_tenant_id: tenant.id,
      p_order_id: orderId,
      p_deduct_stock: deductStock,
    });
    if (error) {
      return { ok: false as const, error: error.message };
    }
    approvalRes = data as ApprovalRpcResult;
  }

  const { data: order, error: orderErr } = await supabase
    .from("sales_orders")
    .select("*")
    .eq("id", orderId)
    .eq("tenant_id", tenant.id)
    .single();

  if (orderErr || !order) {
    return { ok: false as const, error: orderErr?.message ?? "Order not found." };
  }

  let customer: {
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    custom_fields?: Record<string, unknown> | null;
  } | null = null;

  if (order.customer_id) {
    const custRes = await supabase
      .from("customers")
      .select("email, phone, city, custom_fields")
      .eq("id", order.customer_id)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    customer = custRes.data;
  }

  let taxSettings: { gstin?: string | null } | null = null;
  const taxRes = await supabase
    .from("tenant_tax_settings")
    .select("gstin")
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  taxSettings = taxRes.data;

  const invoiceInput = orderRecordToInvoiceInput({
    companyName: config.business.name || tenant.name,
    companyIndustry: config.business.industry || tenant.industry,
    workspaceSlug: tenant.slug,
    currency: config.business.currency || tenant.currency,
    order,
    customer,
    sellerGstin: taxSettings?.gstin || null,
  });

  if (!params.skipApprovalRpc && approvalRes && !approvalRes.already_invoiced) {
    const cfOrder = (order.custom_fields ?? {}) as Record<string, unknown>;
    try {
      await postJournalForSalesInvoice({
        supabase,
        tenantId: tenant.id,
        orderId: order.id,
        orderNumber: order.order_number,
        invoiceNumber: invoiceInput.invoiceNumber,
        customerId: order.customer_id ?? null,
        customerName: order.customer_name,
        entryDate: invoiceInput.issueDate,
        totalAmount: invoiceInput.totalAmount,
        taxAmount: invoiceInput.taxAmount,
        cgstAmount: Number(cfOrder._cgst_amount ?? 0) || 0,
        sgstAmount: Number(cfOrder._sgst_amount ?? 0) || 0,
        igstAmount: Number(cfOrder._igst_amount ?? 0) || 0,
      });
    } catch (accErr) {
      logEvent({
        level: "warn",
        event: "accounting.sales_invoice_post_failed",
        route: "/api/w/[slug]/sales",
        tenantId: tenant.id,
        error: accErr,
      });
    }
  }

  const pdfBytes = await buildClassicInvoicePdf(invoiceInput);
  const origin = new URL(params.requestUrl).origin;
  const invoicePdfPath = `/api/w/${params.slug}/sales/${order.id}/invoice`;
  const invoiceUrl = `${origin}${invoicePdfPath}`;

  const delivery = await deliverInvoiceToCustomer({
    companyName: invoiceInput.companyName,
    slug: tenant.slug,
    currency: invoiceInput.currency,
    invoiceNumber: invoiceInput.invoiceNumber,
    orderNumber: invoiceInput.orderNumber,
    customerName: invoiceInput.customerName,
    customerEmail: invoiceInput.customerEmail,
    customerPhone: invoiceInput.customerPhone,
    totalAmount: invoiceInput.totalAmount,
    dueDate: invoiceInput.dueDate,
    pdfBytes,
    invoiceUrl,
  });

  if (
    !params.skipApprovalRpc &&
    approvalRes &&
    !approvalRes.already_invoiced
  ) {
    await emitWorkflowEvent({
      supabase,
      tenantId: tenant.id,
      config,
      trigger: "sales.invoice_approved",
      actorUserId: userId,
      title: `Invoice ${approvalRes.invoice_number} issued`,
      message: `Sales order ${approvalRes.order_number} invoiced${deductStock ? " and stock updated" : ""}. Email: ${delivery.email.status}.`,
      severity: "success",
      metadata: {
        order_id: orderId,
        invoice_number: approvalRes.invoice_number,
        email_status: delivery.email.status,
        whatsapp_status: delivery.whatsapp.status,
      },
    });

    for (const alert of approvalRes.low_stock_alerts ?? []) {
      await emitWorkflowEvent({
        supabase,
        tenantId: tenant.id,
        config,
        trigger: "inventory.below_threshold",
        actorUserId: userId,
        title: `Low stock: ${alert.name}`,
        message: `Stock dropped to ${alert.stock_quantity} (reorder level ${alert.reorder_level}) after ${approvalRes.order_number}.`,
        severity: "warning",
        metadata: alert,
      });
    }
  }

  return {
    ok: true as const,
    order,
    result: approvalRes,
    delivery,
    invoicePdfUrl: invoicePdfPath,
    whatsappShareUrl: delivery.whatsappShareUrl,
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:sales:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "sales", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, CreateSalesOrderSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, config, user, roleKey } = auth.context;
  const headerIdempotencyKey =
    request.headers.get("Idempotency-Key")?.trim().slice(0, 120) ||
    parsed.data.idempotencyKey ||
    null;

  if (headerIdempotencyKey) {
    const { data: existingOrder } = await supabase
      .from("sales_orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("idempotency_key", headerIdempotencyKey)
      .maybeSingle();

    if (existingOrder) {
      return NextResponse.json({
        order: existingOrder,
        idempotentReplay: true,
        invoicePdfUrl:
          existingOrder.status === "invoiced" || existingOrder.status === "paid"
            ? `/api/w/${slug}/sales/${existingOrder.id}/invoice`
            : undefined,
      });
    }
  }

  const canOverridePrices = hasModulePermission(
    config,
    roleKey,
    "sales",
    "approve"
  );

  if (parsed.data.issueImmediately && !canOverridePrices) {
    return jsonError(
      `Role '${roleKey}' requires 'sales:approve' permission to issue invoices immediately.`,
      403
    );
  }

  const cf = validateCustomFieldValues(
    config,
    "orders",
    parsed.data.customFields
  );
  if (!cf.valid) return jsonError(cf.errors[0], 400);

  // Verify product catalog ownership & enforce authoritative catalog pricing
  const productIds = Array.from(
    new Set(
      parsed.data.items
        .map((i) => i.productId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const catalogMap = new Map<
    string,
    { id: string; sku: string; name: string; selling_price: number }
  >();

  if (productIds.length > 0) {
    const { data: catalogProducts, error: catalogErr } = await supabase
      .from("products")
      .select("id, sku, name, selling_price")
      .eq("tenant_id", tenant.id)
      .in("id", productIds);

    if (catalogErr) return jsonError(catalogErr.message, 500);
    for (const prod of catalogProducts ?? []) {
      catalogMap.set(prod.id, {
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        selling_price: Number(prod.selling_price ?? 0),
      });
    }
  }

  const lineMinorTotals: number[] = [];
  const normalizedItems = [];

  for (const item of parsed.data.items) {
    let resolvedUnitMinor = toMinorUnits(item.unitPrice);
    let resolvedSku = item.sku;
    let resolvedName = item.name;

    if (item.productId) {
      const catalogItem = catalogMap.get(item.productId);
      if (!catalogItem) {
        return jsonError(
          `Product '${item.name}' does not exist in this workspace catalog.`,
          400
        );
      }

      const catalogMinor = toMinorUnits(catalogItem.selling_price);
      if (!canOverridePrices && resolvedUnitMinor < catalogMinor) {
        return jsonError(
          `Role '${roleKey}' cannot discount '${catalogItem.name}' below catalog price.`,
          403
        );
      }
      if (!canOverridePrices) {
        resolvedUnitMinor = catalogMinor;
      }
      resolvedSku = catalogItem.sku;
      resolvedName = catalogItem.name;
    }

    const lineTotalMinor = multiplyQuantityByUnitPriceMinor(
      item.qty,
      resolvedUnitMinor
    );
    lineMinorTotals.push(lineTotalMinor);

    normalizedItems.push({
      product_id: item.productId ?? null,
      sku: resolvedSku,
      name: resolvedName,
      qty: item.qty,
      unit_price: fromMinorUnits(resolvedUnitMinor),
      line_total: fromMinorUnits(lineTotalMinor),
    });
  }

  const subtotalMinor = sumMinorUnits(lineMinorTotals);
  const requestedDiscountMinor = toMinorUnits(parsed.data.discountAmount);
  if (!canOverridePrices && requestedDiscountMinor > 0) {
    return jsonError(
      `Role '${roleKey}' requires 'sales:approve' permission to apply order discounts.`,
      403
    );
  }

  const gstBreakdown = calculateGstBreakdownMinor({
    subtotalMinor,
    discountMinor: requestedDiscountMinor,
    gstRatePercent: parsed.data.gstRate ?? 0,
    supplyType: parsed.data.supplyType,
  });

  const subtotal = fromMinorUnits(subtotalMinor);
  const discount = fromMinorUnits(
    Math.min(requestedDiscountMinor, subtotalMinor)
  );
  const taxAmount = fromMinorUnits(gstBreakdown.totalTaxMinor);
  const totalAmount = fromMinorUnits(gstBreakdown.grandTotalMinor);

  const enrichedCustomFields: Record<string, unknown> = {
    ...cf.data,
    ...(parsed.data.customerEmail
      ? { _billing_email: parsed.data.customerEmail }
      : {}),
    ...(parsed.data.customerPhone
      ? { _billing_phone: parsed.data.customerPhone }
      : {}),
    ...(gstBreakdown.gstRatePercent > 0
      ? {
          _gst_rate: gstBreakdown.gstRatePercent,
          _tax_amount: taxAmount,
          _cgst_amount: fromMinorUnits(gstBreakdown.cgstMinor),
          _sgst_amount: fromMinorUnits(gstBreakdown.sgstMinor),
          _igst_amount: fromMinorUnits(gstBreakdown.igstMinor),
          _supply_type: gstBreakdown.supplyType,
        }
      : {}),
  };

  const { data: order, error } = await supabase
    .from("sales_orders")
    .insert({
      tenant_id: tenant.id,
      order_number: generateDocNumber("SO"),
      idempotency_key: headerIdempotencyKey,
      customer_id: parsed.data.customerId ?? null,
      customer_name: parsed.data.customerName,
      status: "confirmed",
      subtotal,
      discount_amount: discount,
      total_amount: totalAmount,
      items: normalizedItems,
      due_date: parsed.data.dueDate || null,
      notes: parsed.data.notes,
      custom_fields: enrichedCustomFields,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  await emitWorkflowEvent({
    supabase,
    tenantId: tenant.id,
    config,
    trigger: "sales.order_created",
    actorUserId: user.id,
    title: `Sales order ${order.order_number}`,
    message: `Order for ${order.customer_name} (${tenant.currency} ${totalAmount.toFixed(2)}) created.`,
    severity: "info",
    metadata: { order_id: order.id, order_number: order.order_number },
  });

  if (parsed.data.issueImmediately) {
    const issued = await issueAndDeliverInvoice({
      requestUrl: request.url,
      slug,
      supabase,
      tenant,
      config,
      userId: user.id,
      orderId: order.id,
    });
    if (!issued.ok) return jsonError(issued.error, 400);
    return NextResponse.json(issued, { status: 201 });
  }

  return NextResponse.json({ order }, { status: 201 });
}

const SalesPatchSchema = z.discriminatedUnion("action", [
  z.object({
    id: z.string().uuid(),
    action: z.enum(["approve_invoice", "send_invoice", "mark_paid", "cancel"]),
  }),
  z.object({
    action: z.literal("create_quotation"),
    customerId: z.string().uuid().optional().nullable(),
    customerName: z.string().trim().min(1).max(120),
    customerEmail: z.string().trim().max(140).default(""),
    customerPhone: z.string().trim().max(40).default(""),
    gstRate: z.coerce.number().min(0).max(28).default(18),
    supplyType: z.enum(["intra_state", "inter_state"]).default("intra_state"),
    validUntil: z.string().nullable().optional(),
    notes: z.string().trim().max(500).default(""),
    items: z.array(OrderLineSchema).min(1).max(100),
  }),
  z.object({
    action: z.literal("convert_quotation"),
    quotationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("update_dispatch"),
    id: z.string().uuid(),
    dispatchStatus: z.enum(["pending", "packed", "dispatched", "delivered"]),
    trackingNumber: z.string().trim().max(100).default(""),
  }),
  z.object({
    action: z.literal("process_return"),
    id: z.string().uuid(),
    reason: z.string().trim().min(2).max(240),
    restock: z.boolean().default(true),
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:sales:patch", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, SalesPatchSchema);
  if (!parsed.ok) return parsed.response;

  const requiredAction =
    parsed.data.action === "approve_invoice" ||
    parsed.data.action === "mark_paid" ||
    parsed.data.action === "process_return"
      ? "approve"
      : "write";
  const auth = await requireTenantModuleAccess(slug, "sales", requiredAction);
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, config, user } = auth.context;

  if (parsed.data.action === "create_quotation") {
    const lineMinors = parsed.data.items.map((i) =>
      multiplyQuantityByUnitPriceMinor(i.qty, toMinorUnits(i.unitPrice))
    );
    const subtotalMinor = sumMinorUnits(lineMinors);
    const gst = calculateGstBreakdownMinor({
      subtotalMinor,
      gstRatePercent: parsed.data.gstRate,
      supplyType: parsed.data.supplyType,
    });
    const normItems = parsed.data.items.map((i, idx) => ({
      product_id: i.productId ?? null,
      sku: i.sku,
      name: i.name,
      qty: i.qty,
      unit_price: i.unitPrice,
      line_total: fromMinorUnits(lineMinors[idx]),
    }));

    const { data, error } = await supabase
      .from("sales_quotations")
      .insert({
        tenant_id: tenant.id,
        quote_number: generateDocNumber("QTN"),
        customer_id: parsed.data.customerId ?? null,
        customer_name: parsed.data.customerName,
        customer_email: parsed.data.customerEmail,
        customer_phone: parsed.data.customerPhone,
        status: "sent",
        valid_until: parsed.data.validUntil || null,
        gst_rate: parsed.data.gstRate,
        supply_type: parsed.data.supplyType,
        subtotal_minor: subtotalMinor,
        discount_minor: 0,
        tax_minor: gst.totalTaxMinor,
        total_minor: gst.grandTotalMinor,
        items: normItems,
        notes: parsed.data.notes,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ quotation: data }, { status: 201 });
  }

  if (parsed.data.action === "convert_quotation") {
    const { data: quote, error: qErr } = await supabase
      .from("sales_quotations")
      .select("*")
      .eq("id", parsed.data.quotationId)
      .eq("tenant_id", tenant.id)
      .single();

    if (qErr || !quote) return jsonError("Quotation not found.", 404);
    if (quote.status === "converted") {
      return jsonError("Quotation is already converted to a sales order.", 409);
    }

    const { data: order, error: oErr } = await supabase
      .from("sales_orders")
      .insert({
        tenant_id: tenant.id,
        order_number: generateDocNumber("SO"),
        customer_id: quote.customer_id,
        customer_name: quote.customer_name,
        status: "confirmed",
        subtotal: fromMinorUnits(quote.subtotal_minor),
        discount_amount: fromMinorUnits(quote.discount_minor),
        total_amount: fromMinorUnits(quote.total_minor),
        items: quote.items,
        notes: `Converted from ${quote.quote_number}. ${quote.notes}`,
        custom_fields: {
          ...(quote.customer_email ? { _billing_email: quote.customer_email } : {}),
          ...(quote.customer_phone ? { _billing_phone: quote.customer_phone } : {}),
          _gst_rate: Number(quote.gst_rate ?? 0),
          _tax_amount: fromMinorUnits(quote.tax_minor),
        },
        created_by: user.id,
      })
      .select("*")
      .single();

    if (oErr) return jsonError(oErr.message, 400);

    await supabase
      .from("sales_quotations")
      .update({ status: "converted", converted_order_id: order.id })
      .eq("id", quote.id)
      .eq("tenant_id", tenant.id);

    return NextResponse.json({ order }, { status: 201 });
  }

  if (parsed.data.action === "update_dispatch") {
    const challan = generateDocNumber("DC");
    const { data, error } = await supabase
      .from("sales_orders")
      .update({
        dispatch_status: parsed.data.dispatchStatus,
        tracking_number: parsed.data.trackingNumber,
        delivery_challan_number: challan,
      })
      .eq("id", parsed.data.id)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ order: data });
  }

  if (parsed.data.action === "process_return") {
    const { data, error } = await supabase.rpc("process_sales_return", {
      p_tenant_id: tenant.id,
      p_order_id: parsed.data.id,
      p_reason: parsed.data.reason,
      p_restock: parsed.data.restock,
    });
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ salesReturn: data }, { status: 201 });
  }

  if (parsed.data.action === "approve_invoice") {
    const issued = await issueAndDeliverInvoice({
      requestUrl: request.url,
      slug,
      supabase,
      tenant,
      config,
      userId: user.id,
      orderId: parsed.data.id,
    });
    if (!issued.ok) return jsonError(issued.error, 400);
    return NextResponse.json(issued);
  }

  if (parsed.data.action === "send_invoice") {
    const resent = await issueAndDeliverInvoice({
      requestUrl: request.url,
      slug,
      supabase,
      tenant,
      config,
      userId: user.id,
      orderId: parsed.data.id,
      skipApprovalRpc: true,
    });
    if (!resent.ok) return jsonError(resent.error, 400);
    return NextResponse.json(resent);
  }

  if (parsed.data.action === "cancel") {
    if (!hasContextPermission(auth.context, "sales.orders.cancel", "sales", "approve")) {
      return jsonError("You do not have permission to cancel sales orders.", 403);
    }
    const { data: cancelled, error: cancelErr } = await supabase.rpc(
      "cancel_sales_order",
      {
        p_tenant_id: tenant.id,
        p_order_id: parsed.data.id,
        p_restore_stock: config.modules.includes("inventory"),
      }
    );
    if (cancelErr) return jsonError(cancelErr.message, 400);
    return NextResponse.json({ result: cancelled });
  }

  // mark_paid: only invoiced orders may transition to paid
  const { data: existing, error: fetchErr } = await supabase
    .from("sales_orders")
    .select("id, status")
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return jsonError("Sales order not found.", 404);
  }
  if (existing.status !== "invoiced") {
    return jsonError(
      `Only invoiced orders can be marked paid (current status: ${existing.status}).`,
      409
    );
  }

  const { data, error } = await supabase
    .from("sales_orders")
    .update({ status: "paid" })
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .eq("status", "invoiced")
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ order: data });
}
