import { NextResponse } from "next/server";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";
import { jsonError } from "@/lib/erp/api-helpers";
import { toCsvString } from "@/lib/erp/csv-export";
import { fromMinorUnits } from "@/lib/erp/money";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const ctx = resolved.context;
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const fromDate = url.searchParams.get("from");
  const toDate = url.searchParams.get("to");

  if (format === "csv") {
    if (
      ctx.roleKey !== "owner" &&
      !hasContextPermission(
        ctx,
        "restaurant_reports.analytics.export",
        "restaurant_reports",
        "export"
      )
    ) {
      return jsonError("Permission denied to export restaurant reports.", 403);
    }
  } else if (
    ctx.roleKey !== "owner" &&
    !hasContextPermission(ctx, "restaurant_dashboard.overview.read", "restaurant_dashboard", "read") &&
    !hasContextPermission(ctx, "restaurant_reports.analytics.read", "restaurant_reports", "read")
  ) {
    return jsonError("Permission denied to view restaurant analytics.", 403);
  }

  const { supabase, tenant } = ctx;
  const today = new Date().toISOString().slice(0, 10);

  let ordersQuery = supabase
    .from("restaurant_orders")
    .select("*")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false })
    .limit(500);

  if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    ordersQuery = ordersQuery.gte("token_date", fromDate);
  }
  if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    ordersQuery = ordersQuery.lte("token_date", toDate);
  }

  const [ordersRes, tablesRes] = await Promise.all([
    ordersQuery,
    supabase
      .from("restaurant_tables")
      .select("id, status, section")
      .eq("tenant_id", tenant.id),
  ]);

  if (ordersRes.error) return jsonError(ordersRes.error.message, 500);

  const orders = ordersRes.data ?? [];
  const validOrders = orders.filter((o) => o.order_status !== "cancelled");

  if (format === "csv") {
    const csv = toCsvString(
      [
        "order_number",
        "token_number",
        "token_date",
        "table_number",
        "customer_name",
        "customer_phone",
        "order_status",
        "payment_method",
        "payment_status",
        "subtotal_inr",
        "tax_inr",
        "total_inr",
        "invoice_number",
      ],
      orders.map((o) => ({
        order_number: o.order_number,
        token_number: o.token_number,
        token_date: o.token_date,
        table_number: o.table_number,
        customer_name: o.customer_name,
        customer_phone: o.customer_phone,
        order_status: o.order_status,
        payment_method: o.payment_method,
        payment_status: o.payment_status,
        subtotal_inr: fromMinorUnits(Number(o.subtotal_minor ?? 0)),
        tax_inr: fromMinorUnits(Number(o.tax_minor ?? 0)),
        total_inr: fromMinorUnits(Number(o.total_minor ?? 0)),
        invoice_number: o.invoice_number ?? "",
      }))
    );

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${tenant.slug}-restaurant-orders.csv"`,
      },
    });
  }

  const validOrderIds = validOrders.map((o) => o.id);
  const { data: orderItems } =
    validOrderIds.length > 0
      ? await supabase
          .from("restaurant_order_items")
          .select("item_name, category_name, quantity, line_total_minor, line_subtotal_minor")
          .eq("tenant_id", tenant.id)
          .in("order_id", validOrderIds)
      : { data: [] };

  let totalSalesMinor = 0;
  let todaySalesMinor = 0;
  let taxCollectedMinor = 0;
  let pendingOrders = 0;
  let preparingOrders = 0;
  let completedOrders = 0;
  let pendingCounterPaymentsMinor = 0;
  let pendingCounterCount = 0;
  let onlinePaymentsMinor = 0;
  let counterCollectedMinor = 0;

  const paymentSplitMap = new Map<string, { method: string; count: number; totalMinor: number }>();

  for (const o of validOrders) {
    const total = Number(o.total_minor ?? 0);
    totalSalesMinor += total;
    taxCollectedMinor += Number(o.tax_minor ?? 0);
    if (o.token_date === today) todaySalesMinor += total;

    if (o.order_status === "new" || o.order_status === "confirmed") pendingOrders += 1;
    if (o.order_status === "preparing" || o.order_status === "ready") preparingOrders += 1;
    if (o.order_status === "served") completedOrders += 1;

    if (o.payment_status === "pending") {
      pendingCounterPaymentsMinor += total;
      pendingCounterCount += 1;
    } else if (o.payment_status === "paid") {
      if (o.payment_method === "upi_online") onlinePaymentsMinor += total;
      else counterCollectedMinor += total;
    }

    const cur = paymentSplitMap.get(o.payment_method) ?? {
      method: o.payment_method,
      count: 0,
      totalMinor: 0,
    };
    cur.count += 1;
    cur.totalMinor += total;
    paymentSplitMap.set(o.payment_method, cur);
  }

  const itemMap = new Map<string, { name: string; qty: number; revenueMinor: number }>();
  const categoryMap = new Map<string, { category: string; qty: number; revenueMinor: number }>();

  for (const line of orderItems ?? []) {
    const rev = Number(line.line_subtotal_minor ?? 0);
    const qty = Number(line.quantity ?? 0);

    const it = itemMap.get(line.item_name) ?? { name: line.item_name, qty: 0, revenueMinor: 0 };
    it.qty += qty;
    it.revenueMinor += rev;
    itemMap.set(line.item_name, it);

    const cat = categoryMap.get(line.category_name) ?? {
      category: line.category_name,
      qty: 0,
      revenueMinor: 0,
    };
    cat.qty += qty;
    cat.revenueMinor += rev;
    categoryMap.set(line.category_name, cat);
  }

  const tables = tablesRes.data ?? [];
  const totalTables = tables.length;
  const occupiedTables = tables.filter((t) => t.status === "occupied").length;

  return NextResponse.json({
    kpis: {
      totalSalesMinor,
      todaySalesMinor,
      taxCollectedMinor,
      totalOrders: validOrders.length,
      pendingOrders,
      preparingOrders,
      completedOrders,
      cancelledOrders: orders.length - validOrders.length,
      pendingCounterPaymentsMinor,
      pendingCounterCount,
      onlinePaymentsMinor,
      counterCollectedMinor,
      averageOrderValueMinor:
        validOrders.length > 0 ? Math.round(totalSalesMinor / validOrders.length) : 0,
      totalTables,
      occupiedTables,
      occupancyPct:
        totalTables > 0 ? Math.round((occupiedTables / totalTables) * 100) : 0,
    },
    bestSellingItems: Array.from(itemMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 8),
    salesByCategory: Array.from(categoryMap.values()).sort(
      (a, b) => b.revenueMinor - a.revenueMinor
    ),
    paymentSplit: Array.from(paymentSplitMap.values()),
    recentOrders: orders.slice(0, 8).map((o) => ({
      id: o.id,
      order_number: o.order_number,
      token_number: o.token_number,
      table_number: o.table_number,
      customer_name: o.customer_name,
      order_status: o.order_status,
      payment_status: o.payment_status,
      payment_method: o.payment_method,
      total_minor: o.total_minor,
      created_at: o.created_at,
    })),
  });
}
