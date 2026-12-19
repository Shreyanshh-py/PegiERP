import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateGstBreakdownMinor,
  calculatePercentageMinor,
  fromMinorUnits,
  multiplyQuantityByUnitPriceMinor,
  toMinorUnits,
} from "../erp/money.ts";
import { CORE_MODULE_IDS, MODULE_METADATA } from "../validation/erp-config.ts";

describe("Phase 4 Manufacturing, Payroll & POS Logic", () => {
  it("registers production, projects, pos, and documents in CORE_MODULE_IDS & metadata", () => {
    for (const mod of ["production", "projects", "pos", "documents"] as const) {
      assert.ok(CORE_MODULE_IDS.includes(mod));
      assert.ok(MODULE_METADATA[mod]?.label);
    }
  });

  it("computes BOM material requirement with batch scaling and scrap percentage", () => {
    const producedQty = 25;
    const bomOutputQty = 10;
    const qtyPerBatch = 4;
    const scrapPct = 5;
    const batches = Math.max(1, producedQty) / Math.max(1, bomOutputQty);
    const required = Math.max(
      1,
      Math.ceil(qtyPerBatch * batches * (1 + scrapPct / 100))
    );
    // 4 * 2.5 * 1.05 = 10.5 => ceil = 11
    assert.equal(required, 11);
  });

  it("computes configurable payroll deduction & net salary accurately in minor units", () => {
    const basicMinor = toMinorUnits(45000);
    const dedMinor = calculatePercentageMinor(basicMinor, 12);
    const netMinor = basicMinor - dedMinor;
    assert.equal(dedMinor, 540000);
    assert.equal(fromMinorUnits(netMinor), 39600);
  });

  it("computes POS cart total safely with discount cap and GST", () => {
    const item1 = multiplyQuantityByUnitPriceMinor(2, toMinorUnits(499));
    const item2 = multiplyQuantityByUnitPriceMinor(1, toMinorUnits(1002));
    const subtotalMinor = item1 + item2;
    assert.equal(subtotalMinor, 200000);

    const breakdown = calculateGstBreakdownMinor({
      subtotalMinor,
      discountMinor: toMinorUnits(200),
      gstRatePercent: 5,
      supplyType: "intra_state",
    });
    assert.equal(breakdown.taxableMinor, 180000);
    assert.equal(breakdown.totalTaxMinor, 9000);
    assert.equal(fromMinorUnits(breakdown.grandTotalMinor), 1890);
  });
});
