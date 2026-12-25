import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { verifyRazorpayPaymentSignature } from "@/lib/restaurant/types";

const VerifySchema = z.object({
  razorpay_order_id: z.string().trim().min(6).max(100),
  razorpay_payment_id: z.string().trim().min(6).max(100),
  razorpay_signature: z.string().trim().min(16).max(200),
});

export async function POST(request: Request) {
  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:public:order:verify-rzp",
    limit: 20,
    windowMs: 60_000,
  });
  if (rl) return rl;

  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  if (!keySecret || !keyId) {
    return jsonError("Razorpay gateway credentials are not configured.", 503);
  }

  const parsed = await parseJsonBody(request, VerifySchema);
  if (!parsed.ok) return parsed.response;

  const valid = verifyRazorpayPaymentSignature({
    orderId: parsed.data.razorpay_order_id,
    paymentId: parsed.data.razorpay_payment_id,
    signature: parsed.data.razorpay_signature,
    keySecret,
  });

  if (!valid) {
    return jsonError("Invalid payment signature verification failed.", 400);
  }

  // Re-fetch authoritative payment state from Razorpay server API — never trust client amount/status
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const rzpRes = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(parsed.data.razorpay_payment_id)}`,
    {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!rzpRes.ok) {
    return jsonError("Could not confirm payment with Razorpay.", 502);
  }

  const payment = (await rzpRes.json()) as {
    id?: string;
    order_id?: string;
    status?: string;
    amount?: number;
    currency?: string;
  };

  if (payment.order_id !== parsed.data.razorpay_order_id) {
    return jsonError("Payment does not match the referenced order.", 400);
  }

  const mappedStatus =
    payment.status === "captured"
      ? "paid"
      : payment.status === "failed"
        ? "failed"
        : "pending";

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError("Payment verification service unavailable.", 503);
  }

  const { data, error } = await admin.rpc("record_restaurant_payment_webhook", {
    p_provider: "razorpay",
    p_event_id: `verify:${payment.id ?? parsed.data.razorpay_payment_id}:${mappedStatus}`,
    p_gateway_order_id: parsed.data.razorpay_order_id,
    p_gateway_payment_id: parsed.data.razorpay_payment_id,
    p_event_type: `client_verify.${payment.status ?? "unknown"}`,
    p_status: mappedStatus,
    p_amount_minor: Number(payment.amount ?? 0),
    p_currency: payment.currency ?? "INR",
    p_raw_payload: payment,
  });

  if (error || !data || typeof data !== "object") {
    return jsonError("Failed to record verified payment.", 500);
  }

  const res = data as { ok?: boolean; error?: string };
  if (!res.ok) {
    return jsonError(res.error ?? "Payment reconciliation failed.", 400);
  }

  return NextResponse.json({
    ok: true,
    paymentStatus: mappedStatus,
  });
}
