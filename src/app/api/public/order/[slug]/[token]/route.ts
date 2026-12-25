import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  isValidMobileNumber,
  isValidQrToken,
  normalizeMobileNumber,
} from "@/lib/restaurant/types";
import {
  createRazorpayPaymentOrder,
  getRazorpayConfigStatus,
} from "@/lib/restaurant/razorpay";
import { logEvent } from "@/lib/observability/logger";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; token: string }> }
) {
  const { slug, token } = await params;

  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:public:order:menu", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  if (!isValidQrToken(token)) {
    return jsonError("Invalid table QR code.", 404);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError(
      "Public ordering gateway requires server service-role configuration.",
      503
    );
  }

  const { data, error } = await admin.rpc("get_public_restaurant_menu", {
    p_tenant_slug: slug,
    p_table_token: token,
  });

  if (error || !data || typeof data !== "object") {
    return jsonError("Unable to load restaurant menu.", 500);
  }

  const res = data as { ok?: boolean; status?: number; error?: string };
  if (!res.ok) {
    return jsonError(res.error ?? "Menu unavailable.", res.status ?? 404);
  }

  const gatewayStatus = getRazorpayConfigStatus();
  return NextResponse.json({
    ...data,
    upiGatewayConfigured: gatewayStatus.configured,
    upiSandboxEnabled: gatewayStatus.sandboxEnabled,
    upiActiveMode: gatewayStatus.activeMode,
  });
}

const PublicOrderSchema = z.object({
  customerName: z.string().trim().min(2, "Please enter your name.").max(100),
  customerPhone: z
    .string()
    .trim()
    .refine(isValidMobileNumber, "Please enter a valid 10-digit mobile number."),
  paymentMethod: z.enum(["upi_online", "pay_at_counter"]),
  specialInstructions: z.string().trim().max(300).optional().default(""),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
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
    .min(1, "Add at least one item to your cart.")
    .max(40),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string; token: string }> }
) {
  const { slug, token } = await params;

  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:public:order:place", limit: 15, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  if (!isValidQrToken(token)) {
    return jsonError("Invalid table QR code.", 404);
  }

  const parsed = await parseJsonBody(request, PublicOrderSchema);
  if (!parsed.ok) return parsed.response;

  const gatewayStatus = getRazorpayConfigStatus();

  // Reject UPI online ONLY if neither live Razorpay nor Sandbox UPI is active
  if (
    parsed.data.paymentMethod === "upi_online" &&
    gatewayStatus.activeMode === "counter_only"
  ) {
    return jsonError(
      "UPI online payment gateway is disabled on this server. Please choose Pay at Counter.",
      503
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError(
      "Public ordering gateway requires server service-role configuration.",
      503
    );
  }

  const cleanPhone = normalizeMobileNumber(parsed.data.customerPhone);
  const { data, error } = await admin.rpc("create_public_restaurant_order", {
    p_tenant_slug: slug,
    p_table_token: token,
    p_customer_name: parsed.data.customerName,
    p_customer_phone: cleanPhone,
    p_payment_method: parsed.data.paymentMethod,
    p_special_instructions: parsed.data.specialInstructions,
    p_items: parsed.data.items,
    p_idempotency_key: parsed.data.idempotencyKey ?? null,
  });

  if (error || !data || typeof data !== "object") {
    logEvent({
      level: "error",
      event: "restaurant.public_order.rpc_failed",
      route: "/api/public/order",
      error,
    });
    return jsonError("Unable to place order right now. Please try again.", 500);
  }

  const rpcRes = data as {
    ok?: boolean;
    status?: number;
    error?: string;
    duplicate?: boolean;
    internalOrderId?: string;
    internalTenantId?: string;
    order?: {
      orderNumber: string;
      tokenNumber: string;
      tableNumber: string;
      totalMinor: number;
      currency?: string;
      paymentMethod: string;
      paymentStatus: string;
      [key: string]: unknown;
    };
  };

  if (!rpcRes.ok || !rpcRes.order) {
    return jsonError(rpcRes.error ?? "Order could not be placed.", rpcRes.status ?? 400);
  }

  let gatewayCheckout:
    | {
        provider: "razorpay";
        keyId: string;
        gatewayOrderId: string;
        amountMinor: number;
        currency: string;
      }
    | {
        provider: "sandbox_upi";
        gatewayOrderId: string;
        amountMinor: number;
        currency: string;
        sandboxNotice: string;
      }
    | null = null;

  if (
    parsed.data.paymentMethod === "upi_online" &&
    rpcRes.order.paymentStatus !== "paid" &&
    rpcRes.internalOrderId &&
    rpcRes.internalTenantId
  ) {
    if (gatewayStatus.configured) {
      const rzp = await createRazorpayPaymentOrder({
        amountMinor: rpcRes.order.totalMinor,
        currency: rpcRes.order.currency ?? "INR",
        receipt: rpcRes.order.orderNumber,
        notes: {
          tenant_slug: slug,
          order_number: rpcRes.order.orderNumber,
          table_number: rpcRes.order.tableNumber,
        },
      });

      if (!rzp.ok) {
        await admin
          .from("restaurant_orders")
          .update({ payment_status: "failed" })
          .eq("id", rpcRes.internalOrderId)
          .eq("tenant_id", rpcRes.internalTenantId);
        return jsonError(rzp.reason, rzp.status);
      }

      await admin
        .from("restaurant_orders")
        .update({
          gateway_provider: "razorpay",
          gateway_order_id: rzp.gatewayOrderId,
        })
        .eq("id", rpcRes.internalOrderId)
        .eq("tenant_id", rpcRes.internalTenantId);

      gatewayCheckout = {
        provider: "razorpay",
        keyId: rzp.keyId,
        gatewayOrderId: rzp.gatewayOrderId,
        amountMinor: rzp.amountMinor,
        currency: rzp.currency,
      };
    } else if (gatewayStatus.sandboxEnabled) {
      const sandboxOrderId = `order_sbx_${randomBytes(10).toString("hex")}`;
      await admin
        .from("restaurant_orders")
        .update({
          gateway_provider: "sandbox_upi",
          gateway_order_id: sandboxOrderId,
        })
        .eq("id", rpcRes.internalOrderId)
        .eq("tenant_id", rpcRes.internalTenantId);

      gatewayCheckout = {
        provider: "sandbox_upi",
        gatewayOrderId: sandboxOrderId,
        amountMinor: rpcRes.order.totalMinor,
        currency: rpcRes.order.currency ?? "INR",
        sandboxNotice: "SANDBOX MODE: Simulated UPI payment — no real money is charged.",
      };
    }
  }

  // Strip internalOrderId & internalTenantId before returning to customer browser
  return NextResponse.json(
    {
      ok: true,
      duplicate: Boolean(rpcRes.duplicate),
      order: rpcRes.order,
      gatewayCheckout,
    },
    { status: rpcRes.duplicate ? 200 : 201 }
  );
}
