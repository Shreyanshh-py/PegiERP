import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { fromMinorUnits } from "@/lib/erp/money";
import { postJournalForSalesInvoice } from "@/lib/accounting/accounting-service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (
    resolved.context.roleKey !== "owner" &&
    !hasContextPermission(
      resolved.context,
      "restaurant_billing.bills.read",
      "restaurant_billing",
      "read"
    )
  ) {
    return jsonError("Permission denied to view restaurant billing.", 403);
  }

  const { supabase, tenant } = resolved.context;
  const [ordersRes, eventsRes] = await Promise.all([
    supabase
      .from("restaurant_orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("restaurant_payment_events")
      .select("id, order_id, provider, event_type, status, amount_minor, currency, gateway_payment_id, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  if (ordersRes.error) return jsonError(ordersRes.error.message, 500);

  const orders = ordersRes.data ?? [];
  const orderIds = orders.map((o) => o.id);
  const itemsByOrder = new Map<string, Record<string, unknown>[]>();

  if (orderIds.length > 0) {
    const { data: items } = await supabase
      .from("restaurant_order_items")
      .select(
        "id, order_id, item_name, is_veg, variant_name, addons, quantity, unit_price_minor, line_subtotal_minor, line_tax_minor, line_total_minor, notes"
      )
      .eq("tenant_id", tenant.id)
      .in("order_id", orderIds)
      .order("created_at", { ascending: true });

    for (const item of items ?? []) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push(item as Record<string, unknown>);
      itemsByOrder.set(item.order_id, list);
    }
  }

  return NextResponse.json({
    orders: orders.map((o) => ({
      ...o,
      items: itemsByOrder.get(o.id) ?? [],
    })),
    paymentEvents: eventsRes.data ?? [],
  });
}

const BillingActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("collect_payment"),
    orderId: z.string().uuid(),
    paymentMethod: z.enum(["cash", "card", "upi_counter"]),
    reference: z.string().trim().max(120).optional().default(""),
  }),
  z.object({
    action: z.literal("generate_invoice"),
    orderId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("refund"),
    orderId: z.string().uuid(),
    reason: z.string().trim().min(2).max(200),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:billing", limit: 30, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const parsed = await parseJsonBody(request, BillingActionSchema);
  if (!parsed.ok) return parsed.response;

  const ctx = resolved.context;
  const { supabase, tenant, user } = ctx;
  const isOwner = ctx.roleKey === "owner";

  if (parsed.data.action === "collect_payment") {
    if (
      !isOwner &&
      !hasContextPermission(
        ctx,
        "restaurant_billing.payments.collect",
        "restaurant_billing",
        "approve"
      )
    ) {
      return jsonError("Permission denied to collect payments.", 403);
    }

    const { data, error } = await supabase.rpc("mark_restaurant_order_paid", {
      p_tenant_id: tenant.id,
      p_order_id: parsed.data.orderId,
      p_payment_method: parsed.data.paymentMethod,
      p_reference: parsed.data.reference,
    });

    if (error) return jsonError(error.message, 400);

    // If order already linked to a sales_orders invoice, reflect paid status there too
    const { data: ord } = await supabase
      .from("restaurant_orders")
      .select("sales_order_id")
      .eq("id", parsed.data.orderId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (ord?.sales_order_id) {
      await supabase
        .from("sales_orders")
        .update({ status: "paid" })
        .eq("id", ord.sales_order_id)
        .eq("tenant_id", tenant.id)
        .eq("status", "invoiced");
    }

    return NextResponse.json({ ok: true, result: data });
  }

  if (parsed.data.action === "refund") {
    if (
      !isOwner &&
      !hasContextPermission(
        ctx,
        "restaurant_billing.payments.refund",
        "restaurant_billing",
        "approve"
      )
    ) {
      return jsonError("Permission denied to process refunds.", 403);
    }

    const { data: order } = await supabase
      .from("restaurant_orders")
      .select("id, order_number, payment_status, total_minor")
      .eq("id", parsed.data.orderId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!order) return jsonError("Order not found.", 404);
    if (order.payment_status !== "paid") {
      return jsonError("Only paid orders can be refunded.", 409);
    }

    const { data: updated, error } = await supabase
      .from("restaurant_orders")
      .update({ payment_status: "refunded" })
      .eq("id", order.id)
      .eq("tenant_id", tenant.id)
      .eq("payment_status", "paid")
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);

    await supabase.from("audit_logs").insert({
      tenant_id: tenant.id,
      actor_user_id: user.id,
      action: "restaurant.payment_refunded",
      resource_type: "restaurant_order",
      resource_id: order.order_number,
      metadata: { reason: parsed.data.reason, totalMinor: order.total_minor },
    });

    return NextResponse.json({ ok: true, order: updated });
  }

  // generate_invoice: bridges restaurant_orders into existing sales_orders + double-entry ledger
  if (
    !isOwner &&
    !hasContextPermission(
      ctx,
      "restaurant_billing.bills.create",
      "restaurant_billing",
      "write"
    )
  ) {
    return jsonError("Permission denied to generate GST invoices.", 403);
  }

  const { data: order } = await supabase
    .from("restaurant_orders")
    .select("*")
    .eq("id", parsed.data.orderId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!order) return jsonError("Order not found.", 404);
  if (order.order_status === "cancelled") {
    return jsonError("Cannot generate an invoice for a cancelled order.", 409);
  }

  // Idempotent: never create duplicate invoice for the same restaurant order
  if (order.sales_order_id && order.invoice_number) {
    return NextResponse.json({
      ok: true,
      alreadyInvoiced: true,
      salesOrderId: order.sales_order_id,
      invoiceNumber: order.invoice_number,
      invoicePdfUrl: `/api/w/${slug}/sales/${order.sales_order_id}/invoice`,
    });
  }

  const { data: orderItems } = await supabase
    .from("restaurant_order_items")
    .select("*")
    .eq("tenant_id", tenant.id)
    .eq("order_id", order.id);

  const invoiceNumber = generateDocNumber("INV-RST");
  const mappedItems = (orderItems ?? []).map((i) => ({
    sku: `MENU-${String(i.menu_item_id ?? "").slice(0, 6).toUpperCase()}`,
    name: i.variant_name ? `${i.item_name} (${i.variant_name})` : i.item_name,
    qty: i.quantity,
    unit_price: fromMinorUnits(Number(i.unit_price_minor ?? 0)),
    line_total: fromMinorUnits(Number(i.line_subtotal_minor ?? 0)),
  }));

  const { data: salesOrder, error: soErr } = await supabase
    .from("sales_orders")
    .insert({
      tenant_id: tenant.id,
      order_number: order.order_number,
      customer_name: order.customer_name,
      status: order.payment_status === "paid" ? "paid" : "invoiced",
      subtotal: fromMinorUnits(Number(order.subtotal_minor ?? 0)),
      discount_amount: fromMinorUnits(Number(order.discount_minor ?? 0)),
      total_amount: fromMinorUnits(Number(order.total_minor ?? 0)),
      invoice_number: invoiceNumber,
      items: mappedItems,
      notes: `Table ${order.table_number} · Token ${order.token_number} · ${order.customer_phone}`,
      custom_fields: {
        source: "restaurant",
        token_number: order.token_number,
        table_number: order.table_number,
        payment_method: order.payment_method,
        cgst_amount: fromMinorUnits(Number(order.cgst_minor ?? 0)),
        sgst_amount: fromMinorUnits(Number(order.sgst_minor ?? 0)),
      },
      created_by: user.id,
    })
    .select("id, invoice_number")
    .single();

  if (soErr || !salesOrder) {
    return jsonError(soErr?.message ?? "Failed to create linked sales invoice.", 400);
  }

  await supabase
    .from("restaurant_orders")
    .update({
      sales_order_id: salesOrder.id,
      invoice_number: invoiceNumber,
    })
    .eq("id", order.id)
    .eq("tenant_id", tenant.id);

  // Best-effort auto-post balanced double-entry journal to existing Accounting ledger
  let journalPosted = false;
  let journalNote: string | null = null;
  try {
    await postJournalForSalesInvoice({
      supabase,
      tenantId: tenant.id,
      orderId: salesOrder.id,
      orderNumber: order.order_number,
      invoiceNumber,
      customerId: null,
      customerName: order.customer_name,
      entryDate: order.token_date ?? new Date().toISOString().slice(0, 10),
      totalAmount: fromMinorUnits(Number(order.total_minor ?? 0)),
      cgstAmount: fromMinorUnits(Number(order.cgst_minor ?? 0)),
      sgstAmount: fromMinorUnits(Number(order.sgst_minor ?? 0)),
      taxAmount: fromMinorUnits(Number(order.tax_minor ?? 0)),
    });
    journalPosted = true;
  } catch (jeErr) {
    journalNote =
      jeErr instanceof Error
        ? jeErr.message
        : "Invoice created; enable Accounting permissions to post GL journal.";
  }

  await supabase.from("audit_logs").insert({
    tenant_id: tenant.id,
    actor_user_id: user.id,
    action: "restaurant.invoice_generated",
    resource_type: "restaurant_order",
    resource_id: order.order_number,
    metadata: { invoiceNumber, salesOrderId: salesOrder.id, journalPosted },
  });

  return NextResponse.json({
    ok: true,
    alreadyInvoiced: false,
    salesOrderId: salesOrder.id,
    invoiceNumber,
    journalPosted,
    journalNote,
    invoicePdfUrl: `/api/w/${slug}/sales/${salesOrder.id}/invoice`,
  });
}
