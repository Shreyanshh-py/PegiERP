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
import {
  canTransitionOrderStatus,
  computeRestaurantOrderTotalsMinor,
  isValidMobileNumber,
  normalizeMobileNumber,
  RESTAURANT_ORDER_STATUSES,
  type RestaurantOrderStatus,
} from "@/lib/restaurant/types";
import { toMinorUnits } from "@/lib/erp/money";

function canReadOrders(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_orders.orders.read", "restaurant_orders", "read") ||
    hasContextPermission(ctx, "restaurant_kitchen.kds.read", "restaurant_kitchen", "read") ||
    hasContextPermission(ctx, "restaurant_billing.bills.read", "restaurant_billing", "read") ||
    hasContextPermission(ctx, "restaurant_dashboard.overview.read", "restaurant_dashboard", "read") ||
    hasContextPermission(ctx, "restaurant_reports.analytics.read", "restaurant_reports", "read")
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canReadOrders(resolved.context)) {
    return jsonError("Permission denied to view restaurant orders.", 403);
  }

  const { supabase, tenant } = resolved.context;
  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status");
  const paymentMethod = url.searchParams.get("paymentMethod");
  const paymentStatus = url.searchParams.get("paymentStatus");
  const tableNumber = url.searchParams.get("table");
  const token = url.searchParams.get("token");
  const dateFilter = url.searchParams.get("date");

  let query = supabase
    .from("restaurant_orders")
    .select("*")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false })
    .limit(120);

  if (statusFilter && (RESTAURANT_ORDER_STATUSES as readonly string[]).includes(statusFilter)) {
    query = query.eq("order_status", statusFilter);
  }
  if (paymentMethod) {
    query = query.eq("payment_method", paymentMethod);
  }
  if (paymentStatus) {
    query = query.eq("payment_status", paymentStatus);
  }
  if (tableNumber) {
    query = query.ilike("table_number", `%${tableNumber.trim()}%`);
  }
  if (token) {
    query = query.ilike("token_number", `%${token.trim()}%`);
  }
  if (dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
    query = query.eq("token_date", dateFilter);
  }

  const { data: orders, error } = await query;
  if (error) return jsonError(error.message, 500);

  const orderIds = (orders ?? []).map((o) => o.id);
  let itemsByOrder = new Map<string, Record<string, unknown>[]>();
  if (orderIds.length > 0) {
    const { data: items } = await supabase
      .from("restaurant_order_items")
      .select("*")
      .eq("tenant_id", tenant.id)
      .in("order_id", orderIds)
      .order("created_at", { ascending: true });

    itemsByOrder = new Map();
    for (const item of items ?? []) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push(item as Record<string, unknown>);
      itemsByOrder.set(item.order_id, list);
    }
  }

  return NextResponse.json({
    orders: (orders ?? []).map((o) => ({
      ...o,
      items: itemsByOrder.get(o.id) ?? [],
    })),
  });
}

const StaffOrderSchema = z.object({
  tableId: z.string().uuid().optional().nullable(),
  customerName: z.string().trim().max(100).optional().default(""),
  customerPhone: z
    .string()
    .trim()
    .max(20)
    .optional()
    .default("")
    .refine(
      (val) => val.length === 0 || isValidMobileNumber(val),
      "Enter a valid 10-digit mobile number (or leave blank for walk-in)."
    ),
  paymentMethod: z.enum(["pay_at_counter", "cash", "card", "upi_counter"]).default("pay_at_counter"),
  markPaidNow: z.boolean().optional().default(false),
  discountAmount: z.coerce.number().min(0).max(100_000).optional().default(0),
  specialInstructions: z.string().trim().max(300).optional().default(""),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(50),
        variantName: z.string().trim().max(60).optional().default(""),
        addonNames: z.array(z.string().trim().max(60)).max(12).optional().default([]),
        notes: z.string().trim().max(200).optional().default(""),
      })
    )
    .min(1)
    .max(40),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:orders:create", limit: 40, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (
    resolved.context.roleKey !== "owner" &&
    !hasContextPermission(
      resolved.context,
      "restaurant_orders.orders.create",
      "restaurant_orders",
      "write"
    )
  ) {
    return jsonError("Permission denied to create restaurant orders.", 403);
  }

  const parsed = await parseJsonBody(request, StaffOrderSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = resolved.context;

  let tableNumber = "COUNTER";
  if (parsed.data.tableId) {
    const { data: table } = await supabase
      .from("restaurant_tables")
      .select("id, table_number")
      .eq("tenant_id", tenant.id)
      .eq("id", parsed.data.tableId)
      .maybeSingle();
    if (!table) return jsonError("Selected table not found.", 404);
    tableNumber = table.table_number;
  }

  const [{ data: settings }, { data: menuItems }, { data: cats }] =
    await Promise.all([
      supabase
        .from("restaurant_settings")
        .select("service_charge_pct")
        .eq("tenant_id", tenant.id)
        .maybeSingle(),
      supabase
        .from("restaurant_menu_items")
        .select("*")
        .eq("tenant_id", tenant.id)
        .in(
          "id",
          parsed.data.items.map((i) => i.menuItemId)
        ),
      supabase
        .from("restaurant_menu_categories")
        .select("id, name")
        .eq("tenant_id", tenant.id),
    ]);

  const catNameById = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const menuById = new Map((menuItems ?? []).map((m) => [m.id, m]));

  const resolvedLines: Array<{
    menu_item_id: string;
    category_name: string;
    item_name: string;
    is_veg: boolean;
    variant_name: string | null;
    variant_price_minor: number;
    addons: Array<{ name: string; price_minor: number }>;
    unit_price_minor: number;
    gst_rate_pct: number;
    quantity: number;
    line_subtotal_minor: number;
    line_tax_minor: number;
    line_total_minor: number;
    notes: string;
  }> = [];

  for (const reqItem of parsed.data.items) {
    const menu = menuById.get(reqItem.menuItemId);
    if (!menu) return jsonError("One or more menu items were not found.", 404);
    if (!menu.is_available || !menu.in_stock) {
      return jsonError(`${menu.name} is currently unavailable/out of stock.`, 409);
    }

    let unitBase = Number(menu.price_minor ?? 0);
    let variantName: string | null = null;
    if (reqItem.variantName) {
      const variants = Array.isArray(menu.variants)
        ? (menu.variants as Array<{ name: string; price_minor: number }>)
        : [];
      const found = variants.find(
        (v) => v.name.toLowerCase() === reqItem.variantName.toLowerCase()
      );
      if (!found) return jsonError(`Invalid variant for ${menu.name}.`, 400);
      variantName = found.name;
      unitBase = Math.max(0, Number(found.price_minor ?? 0));
    }

    const addonsList = Array.isArray(menu.addons)
      ? (menu.addons as Array<{ name: string; price_minor: number }>)
      : [];
    const resolvedAddons: Array<{ name: string; price_minor: number }> = [];
    let addonsTotal = 0;
    for (const reqAddon of reqItem.addonNames) {
      const found = addonsList.find(
        (a) => a.name.toLowerCase() === reqAddon.toLowerCase()
      );
      if (!found) return jsonError(`Invalid add-on "${reqAddon}" for ${menu.name}.`, 400);
      const priceMinor = Math.max(0, Number(found.price_minor ?? 0));
      addonsTotal += priceMinor;
      resolvedAddons.push({ name: found.name, price_minor: priceMinor });
    }

    const unitTotal = unitBase + addonsTotal;
    const lineSub = unitTotal * reqItem.quantity;
    const gstPct = Number(menu.gst_rate_pct ?? 5);
    const lineTax = Math.round((lineSub * Math.round(gstPct * 100)) / 10_000);

    resolvedLines.push({
      menu_item_id: menu.id,
      category_name: catNameById.get(menu.category_id) ?? "Menu",
      item_name: menu.name,
      is_veg: Boolean(menu.is_veg),
      variant_name: variantName,
      variant_price_minor: unitBase,
      addons: resolvedAddons,
      unit_price_minor: unitTotal,
      gst_rate_pct: gstPct,
      quantity: reqItem.quantity,
      line_subtotal_minor: lineSub,
      line_tax_minor: lineTax,
      line_total_minor: lineSub + lineTax,
      notes: reqItem.notes,
    });
  }

  const totals = computeRestaurantOrderTotalsMinor({
    lines: resolvedLines.map((l) => ({
      unitPriceMinor: l.unit_price_minor,
      quantity: l.quantity,
      gstRatePct: l.gst_rate_pct,
    })),
    discountMinor: toMinorUnits(parsed.data.discountAmount),
    serviceChargePct: Number(settings?.service_charge_pct ?? 0),
  });

  const { data: tokenRows, error: tokErr } = await supabase.rpc(
    "allocate_restaurant_token",
    { p_tenant_id: tenant.id }
  );
  if (tokErr) return jsonError(tokErr.message, 500);
  const tok = Array.isArray(tokenRows) ? tokenRows[0] : tokenRows;
  const tokenNumber = tok?.token_number ?? "T-001";
  const tokenDate = tok?.token_date ?? new Date().toISOString().slice(0, 10);
  const prefix = tok?.order_prefix ?? "ORD";

  const safeCustomerName = parsed.data.customerName.trim() || "Walk-in Guest";
  const safeCustomerPhone = parsed.data.customerPhone.trim()
    ? normalizeMobileNumber(parsed.data.customerPhone)
    : "0000000000";

  const { data: order, error: ordErr } = await supabase
    .from("restaurant_orders")
    .insert({
      tenant_id: tenant.id,
      table_id: parsed.data.tableId ?? null,
      table_number: tableNumber,
      order_number: generateDocNumber(prefix),
      token_number: tokenNumber,
      token_date: tokenDate,
      customer_name: safeCustomerName,
      customer_phone: safeCustomerPhone,
      source: parsed.data.tableId ? "staff" : "counter",
      order_status: "new",
      payment_method: parsed.data.paymentMethod,
      payment_status: "pending",
      subtotal_minor: totals.subtotalMinor,
      discount_minor: totals.discountMinor,
      service_charge_minor: totals.serviceChargeMinor,
      cgst_minor: totals.cgstMinor,
      sgst_minor: totals.sgstMinor,
      igst_minor: 0,
      tax_minor: totals.taxMinor,
      total_minor: totals.totalMinor,
      special_instructions: parsed.data.specialInstructions,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (ordErr || !order) return jsonError(ordErr?.message ?? "Failed to create order.", 400);

  const { data: insertedItems } = await supabase
    .from("restaurant_order_items")
    .insert(
      resolvedLines.map((l) => ({
        tenant_id: tenant.id,
        order_id: order.id,
        ...l,
      }))
    )
    .select("*");

  if (parsed.data.tableId) {
    await supabase
      .from("restaurant_tables")
      .update({ status: "occupied" })
      .eq("id", parsed.data.tableId)
      .eq("tenant_id", tenant.id)
      .eq("status", "available");
  }

  let finalOrder = order;
  let paidImmediately = false;
  const canCollect =
    resolved.context.roleKey === "owner" ||
    hasContextPermission(
      resolved.context,
      "restaurant_billing.payments.collect",
      "restaurant_billing",
      "approve"
    );

  if (
    parsed.data.markPaidNow &&
    canCollect &&
    parsed.data.paymentMethod !== "pay_at_counter"
  ) {
    const { error: payErr } = await supabase.rpc("mark_restaurant_order_paid", {
      p_tenant_id: tenant.id,
      p_order_id: order.id,
      p_payment_method: parsed.data.paymentMethod,
      p_reference: "POS Counter Instant Settlement",
    });
    if (!payErr) {
      paidImmediately = true;
      finalOrder = {
        ...order,
        payment_status: "paid",
      };
    }
  }

  return NextResponse.json(
    {
      order: {
        ...finalOrder,
        items: insertedItems ?? [],
      },
      paidImmediately,
    },
    { status: 201 }
  );
}

const PatchOrderSchema = z.object({
  id: z.string().uuid(),
  orderStatus: z.enum(RESTAURANT_ORDER_STATUSES),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const parsed = await parseJsonBody(request, PatchOrderSchema);
  if (!parsed.ok) return parsed.response;

  const ctx = resolved.context;
  const nextStatus = parsed.data.orderStatus;
  const isOwner = ctx.roleKey === "owner";

  const canCancel =
    isOwner ||
    hasContextPermission(ctx, "restaurant_orders.orders.cancel", "restaurant_orders", "write");
  const canUpdateOrder =
    isOwner ||
    hasContextPermission(ctx, "restaurant_orders.orders.update", "restaurant_orders", "write");
  const canUpdateKds =
    isOwner ||
    hasContextPermission(ctx, "restaurant_kitchen.kds.update", "restaurant_kitchen", "write");

  if (nextStatus === "cancelled" && !canCancel) {
    return jsonError("You do not have permission to cancel orders.", 403);
  }
  if (nextStatus !== "cancelled" && !canUpdateOrder && !canUpdateKds) {
    return jsonError("You do not have permission to update order status.", 403);
  }

  const { supabase, tenant, user } = ctx;
  const { data: current } = await supabase
    .from("restaurant_orders")
    .select("id, order_number, table_id, order_status")
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!current) return jsonError("Order not found.", 404);

  if (
    !canTransitionOrderStatus(
      current.order_status as RestaurantOrderStatus,
      nextStatus
    )
  ) {
    return jsonError(
      `Invalid status transition from "${current.order_status}" to "${nextStatus}".`,
      409
    );
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { order_status: nextStatus };
  if (nextStatus === "confirmed") patch.confirmed_at = nowIso;
  if (nextStatus === "preparing") patch.preparing_at = nowIso;
  if (nextStatus === "ready") patch.ready_at = nowIso;
  if (nextStatus === "served") patch.served_at = nowIso;
  if (nextStatus === "cancelled") patch.cancelled_at = nowIso;

  const { data: updated, error } = await supabase
    .from("restaurant_orders")
    .update(patch)
    .eq("id", current.id)
    .eq("tenant_id", tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  // If no remaining active orders on the table after served/cancelled, mark table available
  if (
    current.table_id &&
    (nextStatus === "served" || nextStatus === "cancelled")
  ) {
    const { count } = await supabase
      .from("restaurant_orders")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("table_id", current.table_id)
      .not("order_status", "in", "(served,cancelled)");
    if ((count ?? 0) === 0) {
      await supabase
        .from("restaurant_tables")
        .update({ status: "available" })
        .eq("id", current.table_id)
        .eq("tenant_id", tenant.id)
        .eq("status", "occupied");
    }
  }

  await supabase.from("audit_logs").insert({
    tenant_id: tenant.id,
    actor_user_id: user.id,
    action: `restaurant.order_${nextStatus}`,
    resource_type: "restaurant_order",
    resource_id: current.order_number,
    metadata: { from: current.order_status, to: nextStatus },
  });

  return NextResponse.json({ order: updated });
}
