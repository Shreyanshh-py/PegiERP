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
import { toMinorUnits } from "@/lib/erp/money";

function canReadMenu(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_menu.items.read", "restaurant_menu", "read") ||
    hasContextPermission(ctx, "restaurant_orders.orders.read", "restaurant_orders", "read") ||
    hasContextPermission(ctx, "restaurant_dashboard.overview.read", "restaurant_dashboard", "read") ||
    hasContextPermission(ctx, "restaurant_reports.analytics.read", "restaurant_reports", "read")
  );
}

function canManageMenu(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_menu.items.manage", "restaurant_menu", "write")
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canReadMenu(resolved.context)) {
    return jsonError("Permission denied to view restaurant menu.", 403);
  }

  const { supabase, tenant } = resolved.context;
  const [catRes, itemRes] = await Promise.all([
    supabase
      .from("restaurant_menu_categories")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("restaurant_menu_items")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  ]);

  if (catRes.error) return jsonError(catRes.error.message, 500);
  if (itemRes.error) return jsonError(itemRes.error.message, 500);

  return NextResponse.json({
    categories: catRes.data ?? [],
    items: itemRes.data ?? [],
  });
}

const VariantSchema = z.object({
  name: z.string().trim().min(1).max(40),
  price: z.coerce.number().min(0).max(100_000),
});

const AddonSchema = z.object({
  name: z.string().trim().min(1).max(40),
  price: z.coerce.number().min(0).max(100_000),
  is_veg: z.boolean().optional().default(true),
});

const MenuPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_category"),
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(200).optional().default(""),
    sort_order: z.coerce.number().int().min(0).max(999).optional().default(0),
  }),
  z.object({
    action: z.literal("create_item"),
    category_id: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(300).optional().default(""),
    price: z.coerce.number().min(0).max(100_000),
    image_url: z
      .string()
      .trim()
      .max(1200)
      .refine(
        (v) => !v || v.startsWith("https://") || v.startsWith("http://"),
        "Image URL must start with https://"
      )
      .nullable()
      .optional(),
    is_veg: z.boolean().default(true),
    is_available: z.boolean().default(true),
    in_stock: z.boolean().default(true),
    gst_rate_pct: z.coerce.number().min(0).max(28).default(5),
    hsn_sac_code: z.string().trim().max(20).optional().default("996331"),
    prep_time_mins: z.coerce.number().int().min(0).max(180).default(12),
    variants: z.array(VariantSchema).max(10).optional().default([]),
    addons: z.array(AddonSchema).max(15).optional().default([]),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:menu:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageMenu(resolved.context)) {
    return jsonError("Permission denied to modify menu.", 403);
  }

  const parsed = await parseJsonBody(request, MenuPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant } = resolved.context;

  if (parsed.data.action === "create_category") {
    const { data, error } = await supabase
      .from("restaurant_menu_categories")
      .insert({
        tenant_id: tenant.id,
        name: parsed.data.name,
        description: parsed.data.description,
        sort_order: parsed.data.sort_order,
        is_active: true,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ category: data }, { status: 201 });
  }

  const { data, error } = await supabase
    .from("restaurant_menu_items")
    .insert({
      tenant_id: tenant.id,
      category_id: parsed.data.category_id,
      name: parsed.data.name,
      description: parsed.data.description,
      price_minor: toMinorUnits(parsed.data.price),
      image_url: parsed.data.image_url || null,
      is_veg: parsed.data.is_veg,
      is_available: parsed.data.is_available,
      in_stock: parsed.data.in_stock,
      gst_rate_pct: parsed.data.gst_rate_pct,
      hsn_sac_code: parsed.data.hsn_sac_code,
      prep_time_mins: parsed.data.prep_time_mins,
      variants: parsed.data.variants.map((v) => ({
        name: v.name,
        price_minor: toMinorUnits(v.price),
      })),
      addons: parsed.data.addons.map((a) => ({
        name: a.name,
        price_minor: toMinorUnits(a.price),
        is_veg: a.is_veg,
      })),
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ item: data }, { status: 201 });
}

const MenuPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_category"),
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(200).optional(),
    is_active: z.boolean().optional(),
    sort_order: z.coerce.number().int().min(0).max(999).optional(),
  }),
  z.object({
    action: z.literal("update_item"),
    id: z.string().uuid(),
    category_id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(300).optional(),
    price: z.coerce.number().min(0).max(100_000).optional(),
    image_url: z.string().trim().max(1200).nullable().optional(),
    is_veg: z.boolean().optional(),
    is_available: z.boolean().optional(),
    in_stock: z.boolean().optional(),
    gst_rate_pct: z.coerce.number().min(0).max(28).optional(),
    prep_time_mins: z.coerce.number().int().min(0).max(180).optional(),
    variants: z.array(VariantSchema).max(10).optional(),
    addons: z.array(AddonSchema).max(15).optional(),
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageMenu(resolved.context)) {
    return jsonError("Permission denied to update menu.", 403);
  }

  const parsed = await parseJsonBody(request, MenuPatchSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant } = resolved.context;

  if (parsed.data.action === "update_category") {
    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.is_active !== undefined) patch.is_active = parsed.data.is_active;
    if (parsed.data.sort_order !== undefined) patch.sort_order = parsed.data.sort_order;

    const { data, error } = await supabase
      .from("restaurant_menu_categories")
      .update(patch)
      .eq("id", parsed.data.id)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ category: data });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.category_id !== undefined) patch.category_id = parsed.data.category_id;
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.price !== undefined) patch.price_minor = toMinorUnits(parsed.data.price);
  if (parsed.data.image_url !== undefined) patch.image_url = parsed.data.image_url || null;
  if (parsed.data.is_veg !== undefined) patch.is_veg = parsed.data.is_veg;
  if (parsed.data.is_available !== undefined) patch.is_available = parsed.data.is_available;
  if (parsed.data.in_stock !== undefined) patch.in_stock = parsed.data.in_stock;
  if (parsed.data.gst_rate_pct !== undefined) patch.gst_rate_pct = parsed.data.gst_rate_pct;
  if (parsed.data.prep_time_mins !== undefined) patch.prep_time_mins = parsed.data.prep_time_mins;
  if (parsed.data.variants !== undefined) {
    patch.variants = parsed.data.variants.map((v) => ({
      name: v.name,
      price_minor: toMinorUnits(v.price),
    }));
  }
  if (parsed.data.addons !== undefined) {
    patch.addons = parsed.data.addons.map((a) => ({
      name: a.name,
      price_minor: toMinorUnits(a.price),
      is_veg: a.is_veg,
    }));
  }

  const { data, error } = await supabase
    .from("restaurant_menu_items")
    .update(patch)
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ item: data });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canManageMenu(resolved.context)) {
    return jsonError("Permission denied to delete menu entries.", 403);
  }

  const url = new URL(request.url);
  const type = url.searchParams.get("type") ?? "item";
  const id = url.searchParams.get("id");
  if (!id) return jsonError("Missing id.", 400);

  const table =
    type === "category"
      ? "restaurant_menu_categories"
      : "restaurant_menu_items";

  const { error } = await resolved.context.supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("tenant_id", resolved.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
