import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { getRazorpayConfigStatus } from "@/lib/restaurant/razorpay";
import { isValidQrToken } from "@/lib/restaurant/types";

const SandboxPaySchema = z.object({
  slug: z.string().trim().min(2).max(60),
  token: z.string().trim().min(20).max(100),
  gatewayOrderId: z
    .string()
    .trim()
    .regex(/^order_sbx_[a-f0-9]{20}$/, "Invalid sandbox order reference."),
  outcome: z.enum(["paid", "failed", "pending"]),
  appName: z.enum(["gpay", "phonepe", "paytm", "bhim"]).default("gpay"),
  simulateEventId: z.string().trim().max(80).optional(),
});

/**
 * Simulated UPI Sandbox endpoint for end-to-end testing before live Razorpay onboarding.
 * Automatically returns 403 once live RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are configured
 * or when UPI_SANDBOX_MODE=false.
 */
export async function POST(request: Request) {
  const gatewayStatus = getRazorpayConfigStatus();
  if (gatewayStatus.configured || !gatewayStatus.sandboxEnabled) {
    return jsonError(
      "Sandbox UPI emulator is disabled when live payment gateway mode is active.",
      403
    );
  }

  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:public:order:sandbox-pay",
    limit: 25,
    windowMs: 60_000,
  });
  if (rl) return rl;

  const parsed = await parseJsonBody(request, SandboxPaySchema);
  if (!parsed.ok) return parsed.response;

  if (!isValidQrToken(parsed.data.token)) {
    return jsonError("Invalid table QR token.", 404);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError("Sandbox payment service requires service-role configuration.", 503);
  }

  // Strictly scope lookup to matching tenant slug + active table QR token + sandbox_upi provider
  const { data: orderRow } = await admin
    .from("restaurant_orders")
    .select(
      "id, tenant_id, table_id, order_number, total_minor, payment_status, gateway_provider, gateway_order_id, tenants!inner(slug, currency), restaurant_tables!inner(qr_token, qr_active)"
    )
    .eq("gateway_provider", "sandbox_upi")
    .eq("gateway_order_id", parsed.data.gatewayOrderId)
    .maybeSingle();

  if (!orderRow) {
    return jsonError("Sandbox payment order not found.", 404);
  }

  const tenantMeta = orderRow.tenants as unknown as { slug?: string; currency?: string };
  const tableMeta = orderRow.restaurant_tables as unknown as { qr_token?: string; qr_active?: boolean };

  if (
    tenantMeta?.slug !== parsed.data.slug.toLowerCase() ||
    tableMeta?.qr_token !== parsed.data.token ||
    !tableMeta?.qr_active
  ) {
    return jsonError("Order does not match this restaurant table QR code.", 403);
  }

  const fakePaymentId = `pay_sbx_${randomBytes(8).toString("hex")}`;
  const eventId =
    parsed.data.simulateEventId ||
    `evt_sbx_${parsed.data.gatewayOrderId}_${parsed.data.outcome}_${Date.now()}`;

  const { data, error } = await admin.rpc("record_restaurant_payment_webhook", {
    p_provider: "sandbox_upi",
    p_event_id: eventId,
    p_gateway_order_id: parsed.data.gatewayOrderId,
    p_gateway_payment_id: fakePaymentId,
    p_event_type: `sandbox.payment.${parsed.data.outcome}`,
    p_status: parsed.data.outcome,
    p_amount_minor: Number(orderRow.total_minor ?? 0),
    p_currency: tenantMeta?.currency ?? "INR",
    p_raw_payload: {
      sandbox: true,
      appName: parsed.data.appName,
      simulatedAt: new Date().toISOString(),
      outcome: parsed.data.outcome,
      note: "No real money charged — simulated sandbox UPI event.",
    },
  });

  if (error || !data || typeof data !== "object") {
    return jsonError("Sandbox payment webhook reconciliation failed.", 500);
  }

  const res = data as { ok?: boolean; duplicate?: boolean; error?: string };
  if (!res.ok) {
    return jsonError(res.error ?? "Sandbox payment failed.", 400);
  }

  return NextResponse.json({
    ok: true,
    sandbox: true,
    duplicate: Boolean(res.duplicate),
    paymentStatus: parsed.data.outcome,
    gatewayPaymentId: fakePaymentId,
    orderNumber: orderRow.order_number,
  });
}
