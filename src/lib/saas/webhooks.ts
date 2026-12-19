import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const WEBHOOK_EVENTS = [
  "sales.order_created",
  "sales.invoice_issued",
  "inventory.low_stock",
  "purchases.po_approved",
  "saas.plan_changed",
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  if (/^192\.168\./.test(host)) {
    return true;
  }
  const match172 = host.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const octet = Number(match172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  if (/^fc00:|^fd00:|^fe80:/i.test(host)) {
    return true;
  }
  return false;
}

/**
 * Validates outbound webhook URLs against SSRF vectors (HTTPS required, no loopback/private IPs).
 */
export function validateWebhookTargetUrl(
  rawUrl: string
): { valid: true; url: string } | { valid: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: "Invalid webhook URL syntax." };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      error: "Webhook target URL must use HTTPS.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: "Webhook URLs must not contain embedded credentials.",
    };
  }

  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      valid: false,
      error: "Webhook URLs cannot target private networks or localhost.",
    };
  }

  return { valid: true, url: parsed.toString() };
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}

export function signWebhookPayload(
  secret: string,
  timestampSeconds: number,
  bodyJson: string
): string {
  const mac = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${bodyJson}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  signatureHeader: string,
  bodyJson: string
): boolean {
  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((kv) => kv.split("=") as [string, string])
      .filter((pair) => pair.length === 2)
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1) return false;

  const expected = createHmac("sha256", secret)
    .update(`${ts}.${bodyJson}`, "utf8")
    .digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}
