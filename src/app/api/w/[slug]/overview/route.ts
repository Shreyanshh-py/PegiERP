import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
} from "@/lib/tenant/context";
import { jsonError, parseJsonBody } from "@/lib/erp/api-helpers";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "dashboard", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;

  const [
    summaryRes,
    lowStockRes,
    recentSalesRes,
    movementsRes,
    notificationsRes,
  ] = await Promise.all([
    supabase.rpc("get_tenant_dashboard_summary", { p_tenant_id: tenant.id }),
    supabase
      .from("products")
      .select("id, sku, name, stock_quantity, reorder_level, cost_price, selling_price")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("stock_quantity", { ascending: true })
      .limit(20),
    supabase
      .from("sales_orders")
      .select("id, order_number, customer_name, status, total_amount, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("stock_movements")
      .select("id, movement_type, quantity, reference_type, notes, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("workflow_notifications")
      .select("id, workflow_name, title, message, severity, is_read, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const summary = (summaryRes.data ?? {}) as Record<string, number>;
  const lowStockProducts = (lowStockRes.data ?? [])
    .filter((p) => Number(p.stock_quantity) <= Number(p.reorder_level))
    .slice(0, 6);

  return NextResponse.json({
    kpis: {
      totalRevenue: Number(summary.totalRevenue ?? 0),
      totalExpenses: Number(summary.totalExpenses ?? 0),
      inventoryValuation: Number(summary.inventoryValuation ?? 0),
      productCount: Number(summary.productCount ?? 0),
      lowStockCount: Number(summary.lowStockCount ?? 0),
      activeEmployees: Number(summary.activeEmployees ?? 0),
      customerCount: Number(summary.customerCount ?? 0),
      salesOrderCount: Number(summary.salesOrderCount ?? 0),
    },
    lowStockProducts,
    recentSales: recentSalesRes.data ?? [],
    recentMovements: movementsRes.data ?? [],
    notifications: notificationsRes.data ?? [],
  });
}

const MarkReadSchema = z.object({
  notificationId: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "dashboard", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (
    !hasContextPermission(
      auth.context,
      "dashboard.alerts.manage",
      "dashboard",
      "write"
    )
  ) {
    return jsonError("You do not have permission to dismiss workspace alerts.", 403);
  }

  const parsed = await parseJsonBody(request, MarkReadSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant } = auth.context;
  let query = supabase
    .from("workflow_notifications")
    .update({ is_read: true })
    .eq("tenant_id", tenant.id);

  if (parsed.data.notificationId) {
    query = query.eq("id", parsed.data.notificationId);
  }

  const { error } = await query;
  if (error) return jsonError(error.message, 500);

  return NextResponse.json({ ok: true });
}
