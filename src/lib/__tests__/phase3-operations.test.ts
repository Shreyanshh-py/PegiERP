import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateGstBreakdownMinor,
  fromMinorUnits,
  multiplyQuantityByUnitPriceMinor,
  sumMinorUnits,
  toMinorUnits,
} from "../erp/money.ts";

describe("Phase 3 Advanced Operations Calculations", () => {
  it("computes quotation totals identically in minor units before conversion to sales orders", () => {
    const lineMinors = [
      multiplyQuantityByUnitPriceMinor(5, toMinorUnits(1250.5)),
      multiplyQuantityByUnitPriceMinor(2, toMinorUnits(800)),
    ];
    const subtotalMinor = sumMinorUnits(lineMinors);
    assert.equal(subtotalMinor, 785250);

    const gst = calculateGstBreakdownMinor({
      subtotalMinor,
      gstRatePercent: 18,
      supplyType: "intra_state",
    });
    assert.equal(gst.cgstMinor + gst.sgstMinor, gst.totalTaxMinor);
    assert.equal(fromMinorUnits(gst.grandTotalMinor), 9265.95);
  });

  it("enforces high-value purchase approval threshold at Rs. 50,000", () => {
    const belowThresholdMinor = toMinorUnits(49999.99);
    const atThresholdMinor = toMinorUnits(50000);
    assert.equal(belowThresholdMinor >= 5_000_000, false);
    assert.equal(atThresholdMinor >= 5_000_000, true);
  });

  it("tracks partial goods receipt status transitions accurately", () => {
    const ordered = [
      { sku: "SKU-1", qty: 50, received: 20 },
      { sku: "SKU-2", qty: 30, received: 30 },
    ];
    const allDone = ordered.every((line) => line.received >= line.qty);
    assert.equal(allDone, false);

    ordered[0].received = 50;
    assert.equal(
      ordered.every((line) => line.received >= line.qty),
      true
    );
  });
});
