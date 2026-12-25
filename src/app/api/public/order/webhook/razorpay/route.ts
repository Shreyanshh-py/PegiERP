import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { jsonError } from "@/lib/erp/api-helpers";
import { verifyRazorpayWebhookSignature } from "@/lib/restaurant/types";
import { logEvent } from "@/lib/observability/logger";

export async function POST(request: Request) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return jsonError("Razorpay webhook secret is not configured.", 503);
  }

  const signature = request.headers.get("x-razorpay-signature") ?? "";
  const rawBody = await request.text();

  const valid = verifyRazorpayWebhookSignature({
    rawBody,
    signatureHeader: signature,
    webhookSecret,
  });

  if (!valid) {
    logEvent({
      level: "warn",
      event: "restaurant.webhook.invalid_signature",
      route: "/api/public/order/webhook/razorpay",
    });
    return jsonError("Invalid webhook signature.", 400);
  }

  let payload: {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          status?: string;
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          currency?: string;
        };
      };
    };
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonError("Invalid JSON payload.", 400);
  }

  const eventName = payload.event ?? "";
  const paymentEntity = payload.payload?.payment?.entity;
  const gatewayOrderId = paymentEntity?.order_id;
  const gatewayPaymentId = paymentEntity?.id ?? null;

  if (!gatewayOrderId) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const mappedStatus =
    eventName === "payment.captured" || eventName === "order.paid"
      ? "paid"
      : eventName === "payment.failed"
        ? "failed"
        : eventName === "refund.processed"
          ? "refunded"
          : null;

  if (!mappedStatus) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError("Service role unavailable.", 503);
  }

  const eventId =
    request.headers.get("x-razorpay-event-id")?.trim() ||
    `${eventName}:${gatewayPaymentId ?? gatewayOrderId}`;

  const { data, error } = await admin.rpc("record_restaurant_payment_webhook", {
    p_provider: "razorpay",
    p_event_id: eventId,
    p_gateway_order_id: gatewayOrderId,
    p_gateway_payment_id: gatewayPaymentId,
    p_event_type: eventName,
    p_status: mappedStatus,
    p_amount_minor: Number(paymentEntity?.amount ?? 0),
    p_currency: paymentEntity?.currency ?? "INR",
    p_raw_payload: payload,
  });

  if (error) {
    logEvent({
      level: "error",
      event: "restaurant.webhook.rpc_error",
      route: "/api/public/order/webhook/razorpay",
      error,
    });
    return jsonError("Webhook processing failed.", 500);
  }

  return NextResponse.json({ ok: true, result: data });
}
