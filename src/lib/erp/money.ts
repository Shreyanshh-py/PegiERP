/**
 * Fixed-point minor-unit (paise / cents) monetary helpers.
 * Avoids IEEE-754 floating-point drift across invoices, orders, taxes, and ledger entries.
 */

export function toMinorUnits(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined || amount === "") return 0;
  if (typeof amount === "number") {
    if (!Number.isFinite(amount)) {
      throw new Error("Invalid non-finite monetary amount.");
    }
    // Round half away from zero to integer minor units (1 INR = 100 paise)
    return Math.round((amount + Number.EPSILON * Math.sign(amount)) * 100);
  }

  const trimmed = String(amount).trim().replace(/,/g, "");
  if (!trimmed) return 0;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid monetary string: ${trimmed}`);
  }

  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart, fracPart = ""] = unsigned.split(".");
  const whole = Number.parseInt(wholePart || "0", 10);
  const padded = `${fracPart}000`.slice(0, 3);
  let cents = Number.parseInt(padded.slice(0, 2), 10);
  const thirdDigit = Number.parseInt(padded.slice(2, 3), 10);
  if (thirdDigit >= 5) cents += 1;

  const totalMinor = whole * 100 + cents;
  return negative ? -totalMinor : totalMinor;
}

export function fromMinorUnits(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  const rounded = Math.round(minor);
  return Number((rounded / 100).toFixed(2));
}

export function roundMoney(amount: number): number {
  return fromMinorUnits(toMinorUnits(amount));
}

export function sumMinorUnits(amounts: readonly number[]): number {
  let total = 0;
  for (const val of amounts) {
    total += Math.round(val);
  }
  return total;
}

export function multiplyQuantityByUnitPriceMinor(
  qty: number,
  unitPriceMinor: number
): number {
  if (!Number.isFinite(qty) || qty < 0) {
    throw new Error("Quantity must be non-negative.");
  }
  return Math.round(qty * unitPriceMinor);
}

export function calculatePercentageMinor(
  baseMinor: number,
  ratePercent: number
): number {
  if (!Number.isFinite(ratePercent) || ratePercent < 0) {
    throw new Error("Percentage rate must be non-negative.");
  }
  // Convert rate to basis points (e.g. 18% -> 1800 bps) for deterministic rounding
  const bps = Math.round(ratePercent * 100);
  return Math.round((baseMinor * bps) / 10_000);
}

export interface GstTaxSplit {
  taxableMinor: number;
  gstRatePercent: number;
  totalTaxMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  supplyType: "intra_state" | "inter_state";
  grandTotalMinor: number;
}

/**
 * Computes exact minor-unit GST split for Indian intra-state (CGST + SGST)
 * or inter-state (IGST) supply without losing paisa on odd totals.
 */
export function calculateGstBreakdownMinor(params: {
  subtotalMinor: number;
  discountMinor?: number;
  gstRatePercent: number;
  supplyType?: "intra_state" | "inter_state";
}): GstTaxSplit {
  const discount = Math.min(
    Math.max(0, Math.round(params.discountMinor ?? 0)),
    Math.max(0, Math.round(params.subtotalMinor))
  );
  const taxableMinor = Math.max(0, Math.round(params.subtotalMinor) - discount);
  const totalTaxMinor = calculatePercentageMinor(
    taxableMinor,
    params.gstRatePercent
  );
  const supplyType = params.supplyType ?? "intra_state";

  if (supplyType === "inter_state") {
    return {
      taxableMinor,
      gstRatePercent: params.gstRatePercent,
      totalTaxMinor,
      cgstMinor: 0,
      sgstMinor: 0,
      igstMinor: totalTaxMinor,
      supplyType,
      grandTotalMinor: taxableMinor + totalTaxMinor,
    };
  }

  // Split evenly into CGST + SGST while ensuring cgst + sgst === totalTaxMinor
  const cgstMinor = Math.floor(totalTaxMinor / 2);
  const sgstMinor = totalTaxMinor - cgstMinor;

  return {
    taxableMinor,
    gstRatePercent: params.gstRatePercent,
    totalTaxMinor,
    cgstMinor,
    sgstMinor,
    igstMinor: 0,
    supplyType,
    grandTotalMinor: taxableMinor + totalTaxMinor,
  };
}
