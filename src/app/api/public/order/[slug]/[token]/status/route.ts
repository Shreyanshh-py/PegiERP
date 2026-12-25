import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { enforceDistributedRateLimit, jsonError } from "@/lib/erp/api-helpers";
import { isValidMobileNumber, isValidQrToken } from "@/lib/restaurant/types";
import { isTableVisitOrderClosed } from "@/lib/restaurant/client-orders";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; token: string }> }
) {
  const { slug, token } = await params;

  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:public:order:status", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  if (!isValidQrToken(token)) {
    return jsonError("Invalid table QR code.", 404);
  }

  const url = new URL(request.url);
  const orderNumber = (url.searchParams.get("order") ?? "").trim();
  const phone = (url.searchParams.get("phone") ?? "").trim();

  if (!orderNumber || !isValidMobileNumber(phone)) {
    return jsonError("Order number and matching mobile number are required.", 400);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError("Order status lookup unavailable.", 503);
  }

  const { data, error } = await admin.rpc("get_public_restaurant_order_status", {
    p_tenant_slug: slug,
    p_table_token: token,
    p_order_number: orderNumber,
    p_customer_phone: phone,
  });

  if (error || !data || typeof data !== "object") {
    return jsonError("Unable to retrieve order status.", 500);
  }

  const res = data as {
    ok?: boolean;
    status?: number;
    error?: string;
    order?: {
      orderNumber: string;
      orderStatus: string;
      paymentStatus: string;
      [key: string]: unknown;
    };
  };
  if (!res.ok || !res.order) {
    return jsonError(res.error ?? "Order not found.", res.status ?? 404);
  }

  // Ownership (slug + table token + order_number + phone) is already verified
  // by get_public_restaurant_order_status above. Fetch safe public line items
  // strictly scoped to this tenant + order number without exposing any internal UUIDs.
  let safeItems: Array<{
    itemName: string;
    isVeg: boolean;
    variantName: string | null;
    addons: Array<{ name: string; price_minor: number }>;
    quantity: number;
    lineTotalMinor: number;
    notes: string;
  }> = [];

  const { data: tenantRow } = await admin
    .from("tenants")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (tenantRow?.id) {
    const { data: orderRow } = await admin
      .from("restaurant_orders")
      .select("id")
      .eq("tenant_id", tenantRow.id)
      .eq("order_number", res.order.orderNumber)
      .maybeSingle();

    if (orderRow?.id) {
      const { data: itemRows } = await admin
        .from("restaurant_order_items")
        .select("item_name, is_veg, variant_name, addons, quantity, line_total_minor, notes")
        .eq("tenant_id", tenantRow.id)
        .eq("order_id", orderRow.id)
        .order("created_at", { ascending: true });

      safeItems = (itemRows ?? []).map((row) => ({
        itemName: String(row.item_name ?? ""),
        isVeg: Boolean(row.is_veg),
        variantName: row.variant_name ? String(row.variant_name) : null,
        addons: Array.isArray(row.addons)
          ? (row.addons as Array<{ name: string; price_minor: number }>)
          : [],
        quantity: Number(row.quantity ?? 1),
        lineTotalMinor: Number(row.line_total_minor ?? 0),
        notes: String(row.notes ?? ""),
      }));
    }
  }

  const visitClosed = isTableVisitOrderClosed(
    res.order.orderStatus,
    res.order.paymentStatus
  );

  return NextResponse.json({
    ...res,
    order: {
      ...res.order,
      items: safeItems,
      visitClosed,
    },
  });
}