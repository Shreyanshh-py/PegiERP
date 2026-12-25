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
import { getRazorpayConfigStatus } from "@/lib/restaurant/razorpay";

function canReadRestaurantSettings(ctx: Parameters<typeof hasContextPermission>[0]) {
  return (
    ctx.roleKey === "owner" ||
    hasContextPermission(ctx, "restaurant_qr.settings.read", "restaurant_qr", "read") ||
    hasContextPermission(ctx, "restaurant_dashboard.overview.read", "restaurant_dashboard", "read") ||
    hasContextPermission(ctx, "restaurant_tables.tables.read", "restaurant_tables", "read") ||
    hasContextPermission(ctx, "restaurant_billing.bills.read", "restaurant_billing", "read")
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (!canReadRestaurantSettings(resolved.context)) {
    return jsonError("Permission denied to view restaurant settings.", 403);
  }

  const { supabase, tenant } = resolved.context;

  const { data: existing } = await supabase
    .from("restaurant_settings")
    .select("*")
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  let settings = existing;
  if (!settings) {
    const canInit =
      resolved.context.roleKey === "owner" ||
      hasContextPermission(resolved.context, "restaurant_qr.settings.manage", "restaurant_qr", "write");
    if (canInit) {
      const { data: created } = await supabase
        .from("restaurant_settings")
        .upsert({ tenant_id: tenant.id }, { onConflict: "tenant_id" })
        .select("*")
        .maybeSingle();
      settings = created ?? null;
    }
  }

  return NextResponse.json({
    settings: settings ?? {
      tenant_id: tenant.id,
      tagline: "Freshly crafted. Served at your table.",
      gstin: "",
      fssai_number: "",
      default_gst_rate_pct: 5,
      service_charge_pct: 0,
      qr_ordering_enabled: true,
      pay_at_counter_enabled: true,
      upi_online_enabled: true,
      order_prefix: "ORD",
    },
    tenant: {
      slug: tenant.slug,
      name: tenant.name,
      currency: tenant.currency,
      logoUrl: tenant.logo_url,
      brandPrimary: tenant.brand_primary,
      brandSecondary: tenant.brand_secondary,
    },
    gatewayStatus: getRazorpayConfigStatus(),
  });
}

const UpdateSettingsSchema = z.object({
  tagline: z.string().trim().max(160).optional(),
  gstin: z.string().trim().max(20).optional(),
  fssai_number: z.string().trim().max(30).optional(),
  default_gst_rate_pct: z.coerce.number().min(0).max(28).optional(),
  service_charge_pct: z.coerce.number().min(0).max(20).optional(),
  qr_ordering_enabled: z.boolean().optional(),
  pay_at_counter_enabled: z.boolean().optional(),
  upi_online_enabled: z.boolean().optional(),
  order_prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, "Prefix must be 2–8 uppercase letters/digits.")
    .optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:settings", limit: 30, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (
    resolved.context.roleKey !== "owner" &&
    !hasContextPermission(
      resolved.context,
      "restaurant_qr.settings.manage",
      "restaurant_qr",
      "write"
    )
  ) {
    return jsonError("You do not have permission to update QR ordering settings.", 403);
  }

  const parsed = await parseJsonBody(request, UpdateSettingsSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = resolved.context;

  const { data, error } = await supabase
    .from("restaurant_settings")
    .upsert(
      {
        tenant_id: tenant.id,
        ...parsed.data,
      },
      { onConflict: "tenant_id" }
    )
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  await supabase.from("audit_logs").insert({
    tenant_id: tenant.id,
    actor_user_id: user.id,
    action: "restaurant.settings_updated",
    resource_type: "restaurant_settings",
    resource_id: tenant.slug,
    metadata: parsed.data,
  });

  return NextResponse.json({ settings: data });
}
