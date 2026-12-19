import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";
import {
  hasCustomEntityPermission,
  hasModulePermission,
  validateCustomEntityRecordData,
} from "../tenant/permissions.ts";
import { getClientIpFromHeaders } from "../security/rate-limit.ts";
import { isTrialExpired } from "../billing/plan-limits.ts";
import {
  calculateGstBreakdownMinor,
  fromMinorUnits,
  multiplyQuantityByUnitPriceMinor,
  sumMinorUnits,
  toMinorUnits,
} from "../erp/money.ts";

describe("Phase 1 Minor-Unit Monetary Arithmetic", () => {
  it("prevents IEEE-754 floating-point drift on decimal additions and quantities", () => {
    const sum = sumMinorUnits([toMinorUnits(0.1), toMinorUnits(0.2)]);
    assert.equal(sum, 30);
    assert.equal(fromMinorUnits(sum), 0.3);

    const line = multiplyQuantityByUnitPriceMinor(3, toMinorUnits("199.99"));
    assert.equal(line, 59997);
    assert.equal(fromMinorUnits(line), 599.97);
  });

  it("splits GST cleanly into CGST + SGST without losing odd paise", () => {
    const split = calculateGstBreakdownMinor({
      subtotalMinor: toMinorUnits(100.05),
      discountMinor: 0,
      gstRatePercent: 5,
      supplyType: "intra_state",
    });
    assert.equal(split.totalTaxMinor, 500);
    assert.equal(split.cgstMinor + split.sgstMinor, split.totalTaxMinor);
    assert.equal(split.igstMinor, 0);

    // Odd total tax (e.g. 5% of 100.30 -> 502? let's test 100.10 -> 501 paise)
    const oddSplit = calculateGstBreakdownMinor({
      subtotalMinor: toMinorUnits(100.1),
      discountMinor: 0,
      gstRatePercent: 5,
      supplyType: "intra_state",
    });
    assert.equal(oddSplit.totalTaxMinor, 501);
    assert.equal(oddSplit.cgstMinor, 250);
    assert.equal(oddSplit.sgstMinor, 251);
    assert.equal(
      oddSplit.cgstMinor + oddSplit.sgstMinor,
      oddSplit.totalTaxMinor
    );
    assert.equal(oddSplit.grandTotalMinor, 10010 + 501);
  });

  it("assigns full GST to IGST on inter-state supplies", () => {
    const split = calculateGstBreakdownMinor({
      subtotalMinor: toMinorUnits(1000),
      discountMinor: toMinorUnits(100),
      gstRatePercent: 18,
      supplyType: "inter_state",
    });
    assert.equal(split.taxableMinor, 90000);
    assert.equal(split.totalTaxMinor, 16200);
    assert.equal(split.cgstMinor, 0);
    assert.equal(split.sgstMinor, 0);
    assert.equal(split.igstMinor, 16200);
    assert.equal(fromMinorUnits(split.grandTotalMinor), 1062);
  });
});

describe("Phase 1 Custom Entities RBAC & Schema Validation", () => {
  it("enforces read/write RBAC boundaries on custom entities", () => {
    const cfg = buildDeterministicConfig({
      businessName: "Surat Textiles",
      industry: "Apparel Manufacturing",
      category: "manufacturing",
      description: "Textile manufacturing with batches and QC",
      employeeCount: 40,
      branchCount: 1,
      departments: ["Production", "Sales"],
      currency: "INR",
    });

    cfg.roles.push({
      key: "sales_only",
      label: "Sales Only",
      description: "Restricted sales agent",
      permissions: ["sales:read", "sales:write"],
    });

    assert.equal(
      hasCustomEntityPermission(cfg, "owner", "production_batches", "write"),
      true
    );
    assert.equal(
      hasCustomEntityPermission(cfg, "manager", "production_batches", "write"),
      true
    );
    assert.equal(
      hasCustomEntityPermission(cfg, "sales_only", "production_batches", "write"),
      false
    );
    assert.equal(
      hasCustomEntityPermission(cfg, "sales_only", "production_batches", "read"),
      false
    );
  });

  it("rejects malformed or missing required fields in custom entity records", () => {
    const fields = [
      { key: "batch_code", label: "Batch code", type: "text" as const, required: true },
      { key: "target_qty", label: "Target qty", type: "number" as const, required: true },
      { key: "due_date", label: "Due date", type: "date" as const, required: false },
    ];

    const invalidNumber = validateCustomEntityRecordData(fields, {
      batch_code: "B-101",
      target_qty: "not-a-number",
    });
    assert.equal(invalidNumber.valid, false);

    const invalidDate = validateCustomEntityRecordData(fields, {
      batch_code: "B-101",
      target_qty: 200,
      due_date: "18/12/2026",
    });
    assert.equal(invalidDate.valid, false);

    const validRecord = validateCustomEntityRecordData(fields, {
      batch_code: "  B-101 ",
      target_qty: "250",
      due_date: "2026-12-31",
    });
    assert.equal(validRecord.valid, true);
    assert.deepEqual(validRecord.data, {
      batch_code: "B-101",
      target_qty: 250,
      due_date: "2026-12-31",
    });
  });

  it("separates warehouses permissions from inventory permissions cleanly", () => {
    const cfg = buildDeterministicConfig({
      businessName: "Kiran Home",
      industry: "Retail",
      category: "retail",
      description: "Three showrooms and central warehouse stock management",
      employeeCount: 25,
      branchCount: 3,
      departments: ["Warehouse", "Sales"],
      currency: "INR",
    });

    cfg.roles.push({
      key: "inventory_clerk",
      label: "Inventory Clerk",
      description: "Manages SKUs only, not creating new warehouses",
      permissions: ["inventory:read", "inventory:write"],
    });

    assert.equal(hasModulePermission(cfg, "inventory_clerk", "inventory", "write"), true);
    assert.equal(hasModulePermission(cfg, "inventory_clerk", "warehouses", "write"), false);
  });
});

describe("Phase 1 Security Helpers & Trial Enforcement", () => {
  it("prefers Vercel/Cloudflare edge IP headers over spoofable x-forwarded-for", () => {
    const headers = new Headers({
      "x-forwarded-for": "1.2.3.4",
      "x-vercel-forwarded-for": "103.21.45.88",
    });
    assert.equal(getClientIpFromHeaders(headers), "103.21.45.88");
  });

  it("detects expired trials accurately while exempting paid plans", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();

    assert.equal(isTrialExpired("trial", past), true);
    assert.equal(isTrialExpired("trial", future), false);
    assert.equal(isTrialExpired("professional", past), false);
  });
});
