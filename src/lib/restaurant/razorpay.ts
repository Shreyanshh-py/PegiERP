import "server-only";

export interface RazorpayConfigStatus {
  configured: boolean;
  webhookConfigured: boolean;
  sandboxEnabled: boolean;
  activeMode: "razorpay" | "sandbox_upi" | "counter_only";
  keyId: string | null;
}

export function getRazorpayConfigStatus(): RazorpayConfigStatus {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;
  const configured = Boolean(keyId && keySecret);
  const sandboxEnabled =
    !configured && process.env.UPI_SANDBOX_MODE?.trim().toLowerCase() !== "false";

  return {
    configured,
    webhookConfigured: Boolean(webhookSecret),
    sandboxEnabled,
    activeMode: configured
      ? "razorpay"
      : sandboxEnabled
        ? "sandbox_upi"
        : "counter_only",
    keyId: configured ? keyId : null,
  };
}

export interface CreateRazorpayOrderResult {
  ok: true;
  gatewayOrderId: string;
  keyId: string;
  amountMinor: number;
  currency: string;
}

export async function createRazorpayPaymentOrder(params: {
  amountMinor: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<
  CreateRazorpayOrderResult | { ok: false; reason: string; status: number }
> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    return {
      ok: false,
      status: 503,
      reason:
        "UPI online payment gateway credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server. Please select Pay at Counter.",
    };
  }

  if (params.amountMinor <= 0) {
    return {
      ok: false,
      status: 400,
      reason: "Order total must be greater than zero for online payment.",
    };
  }

  try {
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: Math.round(params.amountMinor),
        currency: params.currency || "INR",
        receipt: params.receipt.slice(0, 40),
        notes: params.notes ?? {},
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json()) as {
      id?: string;
      amount?: number;
      currency?: string;
      error?: { description?: string };
    };

    if (!response.ok || !data.id) {
      return {
        ok: false,
        status: 502,
        reason:
          data.error?.description ??
          `Razorpay order creation failed (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      gatewayOrderId: data.id,
      keyId,
      amountMinor: data.amount ?? params.amountMinor,
      currency: data.currency ?? params.currency,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      reason:
        err instanceof Error
          ? `Payment gateway unavailable: ${err.message}`
          : "Payment gateway unavailable.",
    };
  }
}
