import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  buildTableOrderUrl,
  generateQrPngDataUrl,
  generateQrSvgString,
  generateSecureQrToken,
} from "@/lib/restaurant/qr";

function getAppOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const url = new URL(request.url);
  return url.origin;
}

function canReadTables(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_tables.tables.read", "restaurant_tables", "read") ||
    hasContextPermission(ctx, "restaurant_orders.orders.read", "restaurant_orders", "read") ||
    hasContextPermission(ctx, "restaurant_kitchen.kds.read", "restaurant_kitchen", "read") ||
    hasContextPermission(ctx, "restaurant_billing.bills.read", "restaurant_billing", "read") ||
    hasContextPermission(ctx, "restaurant_dashboard.overview.read", "restaurant_dashboard", "read") ||
    hasContextPermission(ctx, "restaurant_qr.settings.read", "restaurant_qr", "read")
  );
}

function canManageTables(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_tables.tables.manage", "restaurant_tables", "write")
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canReadTables(resolved.context)) {
    return jsonError("Permission denied to view restaurant tables.", 403);
  }

  const { supabase, tenant } = resolved.context;
  const url = new URL(request.url);
  const qrTableId = url.searchParams.get("qrTableId");
  const origin = getAppOrigin(request);

  if (qrTableId) {
    const { data: table, error } = await supabase
      .from("restaurant_tables")
      .select("id, table_number, table_name, section, capacity, qr_token, qr_active")
      .eq("tenant_id", tenant.id)
      .eq("id", qrTableId)
      .maybeSingle();

    if (error || !table) return jsonError("Table not found.", 404);

    const orderUrl = buildTableOrderUrl({
      origin,
      tenantSlug: tenant.slug,
      tableToken: table.qr_token,
    });
    const [svg, pngDataUrl] = await Promise.all([
      generateQrSvgString(orderUrl),
      generateQrPngDataUrl(orderUrl),
    ]);

    return NextResponse.json({
      table,
      orderUrl,
      svg,
      pngDataUrl,
      restaurantName: tenant.name,
    });
  }

  const [tablesRes, ordersRes] = await Promise.all([
    supabase
      .from("restaurant_tables")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("section", { ascending: true })
      .order("table_number", { ascending: true }),
    supabase
      .from("restaurant_orders")
      .select("id, table_id, order_status, payment_status, total_minor")
      .eq("tenant_id", tenant.id)
      .not("order_status", "in", "(served,cancelled)"),
  ]);

  if (tablesRes.error) return jsonError(tablesRes.error.message, 500);

  const activeByTable = new Map<string, { activeOrders: number; unpaidAmountMinor: number }>();
  for (const o of ordersRes.data ?? []) {
    if (!o.table_id) continue;
    const cur = activeByTable.get(o.table_id) ?? { activeOrders: 0, unpaidAmountMinor: 0 };
    cur.activeOrders += 1;
    if (o.payment_status !== "paid") cur.unpaidAmountMinor += Number(o.total_minor ?? 0);
    activeByTable.set(o.table_id, cur);
  }

  // Auto-release any idle table stuck as "occupied" with 0 active orders
  const rawTables = tablesRes.data ?? [];
  const idleOccupiedIds = rawTables
    .filter(
      (t) =>
        t.status === "occupied" &&
        (activeByTable.get(t.id)?.activeOrders ?? 0) === 0
    )
    .map((t) => t.id);

  if (idleOccupiedIds.length > 0 && canManageTables(resolved.context)) {
    await supabase
      .from("restaurant_tables")
      .update({ status: "available" })
      .eq("tenant_id", tenant.id)
      .eq("status", "occupied")
      .in("id", idleOccupiedIds);
  }

  const idleSet = new Set(idleOccupiedIds);
  const tables = rawTables.map((t) => {
    const activeOrders = activeByTable.get(t.id)?.activeOrders ?? 0;
    const effectiveStatus = idleSet.has(t.id) ? "available" : t.status;
    return {
      ...t,
      status: effectiveStatus,
      isIdle: activeOrders === 0 && effectiveStatus === "available",
      orderUrl: buildTableOrderUrl({
        origin,
        tenantSlug: tenant.slug,
        tableToken: t.qr_token,
      }),
      activeOrders,
      unpaidAmountMinor: activeByTable.get(t.id)?.unpaidAmountMinor ?? 0,
    };
  });

  return NextResponse.json({ tables });
}

const CreateTableSchema = z.object({
  table_number: z.string().trim().min(1).max(20),
  table_name: z.string().trim().max(60).optional().default(""),
  section: z.string().trim().min(1).max(50).default("Indoor"),
  capacity: z.coerce.number().int().min(1).max(60).default(4),
  status: z.enum(["available", "occupied", "reserved", "cleaning"]).optional().default("available"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:tables:write", limit: 40, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageTables(resolved.context)) {
    return jsonError("Permission denied to create tables.", 403);
  }

  const parsed = await parseJsonBody(request, CreateTableSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = resolved.context;
  const qrToken = generateSecureQrToken();

  const { data, error } = await supabase
    .from("restaurant_tables")
    .insert({
      tenant_id: tenant.id,
      table_number: parsed.data.table_number.toUpperCase(),
      table_name: parsed.data.table_name,
      section: parsed.data.section,
      capacity: parsed.data.capacity,
      status: parsed.data.status,
      qr_token: qrToken,
      qr_active: true,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  await supabase.from("audit_logs").insert({
    tenant_id: tenant.id,
    actor_user_id: user.id,
    action: "restaurant.table_created",
    resource_type: "restaurant_table",
    resource_id: data.table_number,
    metadata: { section: data.section, capacity: data.capacity },
  });

  return NextResponse.json({ table: data }, { status: 201 });
}

const PatchTableSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update"),
    id: z.string().uuid(),
    table_number: z.string().trim().min(1).max(20).optional(),
    table_name: z.string().trim().max(60).optional(),
    section: z.string().trim().min(1).max(50).optional(),
    capacity: z.coerce.number().int().min(1).max(60).optional(),
    status: z.enum(["available", "occupied", "reserved", "cleaning"]).optional(),
    qr_active: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("regenerate_qr"),
    id: z.string().uuid(),
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageTables(resolved.context)) {
    return jsonError("Permission denied to modify tables or QR codes.", 403);
  }

  const parsed = await parseJsonBody(request, PatchTableSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = resolved.context;

  if (parsed.data.action === "regenerate_qr") {
    const newToken = generateSecureQrToken();
    const { data, error } = await supabase
      .from("restaurant_tables")
      .update({
        qr_token: newToken,
        qr_active: true,
        qr_regenerated_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.id)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);

    await supabase.from("audit_logs").insert({
      tenant_id: tenant.id,
      actor_user_id: user.id,
      action: "restaurant.table_qr_regenerated",
      resource_type: "restaurant_table",
      resource_id: data.table_number,
      metadata: { tableId: data.id },
    });

    return NextResponse.json({ table: data });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.table_number !== undefined) patch.table_number = parsed.data.table_number.toUpperCase();
  if (parsed.data.table_name !== undefined) patch.table_name = parsed.data.table_name;
  if (parsed.data.section !== undefined) patch.section = parsed.data.section;
  if (parsed.data.capacity !== undefined) patch.capacity = parsed.data.capacity;
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.qr_active !== undefined) patch.qr_active = parsed.data.qr_active;

  const { data, error } = await supabase
    .from("restaurant_tables")
    .update(patch)
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ table: data });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageTables(resolved.context)) {
    return jsonError("Permission denied to delete tables.", 403);
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Missing table id.", 400);

  const { error } = await resolved.context.supabase
    .from("restaurant_tables")
    .delete()
    .eq("id", id)
    .eq("tenant_id", resolved.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
