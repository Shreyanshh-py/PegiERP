import { createHmac, timingSafeEqual } from "node:crypto";
import {
  calculateGstBreakdownMinor,
  multiplyQuantityByUnitPriceMinor,
  sumMinorUnits,
} from "../erp/money.ts";

export const RESTAURANT_ORDER_STATUSES = [
  "new",
  "confirmed",
  "preparing",
  "ready",
  "served",
  "cancelled",
] as const;

export type RestaurantOrderStatus = (typeof RESTAURANT_ORDER_STATUSES)[number];

export const RESTAURANT_PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "refunded",
] as const;

export type RestaurantPaymentStatus = (typeof RESTAURANT_PAYMENT_STATUSES)[number];

export const RESTAURANT_PAYMENT_METHODS = [
  "upi_online",
  "pay_at_counter",
  "cash",
  "card",
  "upi_counter",
] as const;

export type RestaurantPaymentMethod = (typeof RESTAURANT_PAYMENT_METHODS)[number];

export const TABLE_SECTIONS = [
  "Indoor",
  "Outdoor",
  "Rooftop",
  "Family Area",
  "AC Hall",
  "Counter / Bar",
] as const;

export const ORDER_STATUS_LABELS: Record<RestaurantOrderStatus, string> = {
  new: "New",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served / Completed",
  cancelled: "Cancelled",
};

export const PAYMENT_STATUS_LABELS: Record<RestaurantPaymentStatus, string> = {
  pending: "Pending",
  paid: "Paid",
  failed: "Failed",
  refunded: "Refunded",
};

export const PAYMENT_METHOD_LABELS: Record<RestaurantPaymentMethod, string> = {
  upi_online: "UPI Online",
  pay_at_counter: "Pay at Counter",
  cash: "Cash (Counter)",
  card: "Card (Counter)",
  upi_counter: "UPI (Counter)",
};

export const ALLOWED_ORDER_TRANSITIONS: Record<
  RestaurantOrderStatus,
  readonly RestaurantOrderStatus[]
> = {
  new: ["confirmed", "preparing", "cancelled"],
  confirmed: ["preparing", "ready", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "cancelled"],
  served: [],
  cancelled: [],
};

export function canTransitionOrderStatus(
  from: RestaurantOrderStatus,
  to: RestaurantOrderStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isValidQrToken(token: string): boolean {
  return /^[a-f0-9]{32,96}$|^[A-Za-z0-9_-]{24,96}$/.test(token.trim());
}

export function normalizeMobileNumber(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 15);
}

export function isValidMobileNumber(raw: string): boolean {
  const digits = normalizeMobileNumber(raw);
  return digits.length >= 10 && digits.length <= 15;
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!params.orderId || !params.paymentId || !params.signature || !params.keySecret) {
    return false;
  }
  const expected = createHmac("sha256", params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`, "utf8")
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signature.trim(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string;
  webhookSecret: string;
}): boolean {
  if (!params.rawBody || !params.signatureHeader || !params.webhookSecret) {
    return false;
  }
  const expected = createHmac("sha256", params.webhookSecret)
    .update(params.rawBody, "utf8")
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signatureHeader.trim(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface MenuVariantOption {
  name: string;
  price_minor: number;
}

export interface MenuAddonOption {
  name: string;
  price_minor: number;
  is_veg?: boolean;
}

export interface ServerCartPriceResult {
  subtotalMinor: number;
  discountMinor: number;
  serviceChargeMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  taxMinor: number;
  totalMinor: number;
}

/**
 * Pure minor-unit calculation matching Postgres create_public_restaurant_order math.
 * Used for staff orders, live previews, and automated unit tests.
 */
export function computeRestaurantOrderTotalsMinor(params: {
  lines: Array<{
    unitPriceMinor: number;
    quantity: number;
    gstRatePct: number;
  }>;
  discountMinor?: number;
  serviceChargePct?: number;
}): ServerCartPriceResult {
  const lineSubtotals: number[] = [];
  const lineTaxes: number[] = [];

  for (const line of params.lines) {
    const sub = multiplyQuantityByUnitPriceMinor(line.quantity, line.unitPriceMinor);
    const gst = calculateGstBreakdownMinor({
      subtotalMinor: sub,
      gstRatePercent: line.gstRatePct,
      supplyType: "intra_state",
    });
    lineSubtotals.push(sub);
    lineTaxes.push(gst.totalTaxMinor);
  }

  const subtotalMinor = sumMinorUnits(lineSubtotals);
  const discountMinor = Math.min(
    Math.max(0, Math.round(params.discountMinor ?? 0)),
    subtotalMinor
  );
  const discountedSubtotal = subtotalMinor - discountMinor;
  const serviceChargePct = Math.max(0, params.serviceChargePct ?? 0);
  const serviceChargeMinor = Math.round(
    (discountedSubtotal * Math.round(serviceChargePct * 100)) / 10_000
  );

  // Proportionally scale tax if discount applied
  const rawTax = sumMinorUnits(lineTaxes);
  const taxMinor =
    subtotalMinor > 0 && discountMinor > 0
      ? Math.round((rawTax * discountedSubtotal) / subtotalMinor)
      : rawTax;

  const cgstMinor = Math.floor(taxMinor / 2);
  const sgstMinor = taxMinor - cgstMinor;
  const totalMinor = discountedSubtotal + serviceChargeMinor + taxMinor;

  return {
    subtotalMinor,
    discountMinor,
    serviceChargeMinor,
    cgstMinor,
    sgstMinor,
    taxMinor,
    totalMinor,
  };
}

export function formatInrFromMinor(minor: number, currency = "INR"): string {
  const major = (Number.isFinite(minor) ? Math.round(minor) : 0) / 100;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

export interface PublicMenuPayload {
  restaurant: {
    name: string;
    slug: string;
    currency: string;
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
    tagline: string;
    defaultGstRatePct: number;
    serviceChargePct: number;
    payAtCounterEnabled: boolean;
    upiOnlineEnabled: boolean;
  };
  table: {
    tableNumber: string;
    tableName: string;
    section: string;
    capacity: number;
  };
  categories: Array<{
    id: string;
    name: string;
    description: string;
    sortOrder: number;
  }>;
  items: Array<{
    id: string;
    categoryId: string;
    name: string;
    description: string;
    priceMinor: number;
    imageUrl: string | null;
    isVeg: boolean;
    isAvailable: boolean;
    inStock: boolean;
    gstRatePct: number;
    prepTimeMins: number;
    variants: MenuVariantOption[];
    addons: MenuAddonOption[];
  }>;
  upiGatewayConfigured: boolean;
  upiSandboxEnabled?: boolean;
  upiActiveMode?: "razorpay" | "sandbox_upi" | "counter_only";
}
