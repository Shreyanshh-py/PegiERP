import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";
import {
  applyDeterministicCustomization,
  computeErpConfigDiff,
} from "../erp/config-diff.ts";

describe("Phase 6 AI Customization Diff & Patch Engine", () => {
  it("translates natural-language warehouse & sales field requests into validated configs", () => {
    const base = buildDeterministicConfig({
      businessName: "Kiran Home & Living",
      industry: "Retail Furniture",
      category: "retail",
      description: "Furniture showroom selling sofas and tables in Pune.",
      employeeCount: 18,
      branchCount: 1,
      departments: ["Sales", "Accounts"],
      currency: "INR",
    });

    const whPatch = applyDeterministicCustomization(
      base,
      "Add a warehouse in Surat"
    );
    assert.ok(whPatch.config.modules.includes("warehouses"));
    assert.equal(whPatch.warehouseAdditions.length, 1);
    assert.equal(whPatch.warehouseAdditions[0].code, "WH-SURAT");
    assert.equal(whPatch.warehouseAdditions[0].location, "Surat");
    assert.equal(whPatch.config.business.branchCount, 2);

    const diff = computeErpConfigDiff(
      base,
      whPatch.config,
      whPatch.warehouseAdditions
    );
    assert.ok(diff.some((d) => d.category === "warehouse" && d.kind === "added"));
    assert.ok(diff.some((d) => d.category === "module" && d.kind === "added"));

    const salesPatch = applyDeterministicCustomization(
      whPatch.config,
      "Add a discount reason field on sales orders"
    );
    assert.ok(
      salesPatch.config.customFields.some(
        (f) => f.entity === "orders" && f.key === "extra_discount_reason"
      )
    );
  });

  it("computes diffs accurately when adding custom objects or updating brand colors", () => {
    const base = buildDeterministicConfig({
      businessName: "Urban Threads Pvt Ltd",
      industry: "Apparel Manufacturing",
      category: "manufacturing",
      description: "Cotton and denim apparel factory in Tiruppur.",
      employeeCount: 40,
      branchCount: 2,
      departments: ["Cutting", "Stitching"],
      currency: "INR",
    });

    const colorPatch = applyDeterministicCustomization(
      base,
      "Update primary brand color to #0F766E"
    );
    assert.equal(colorPatch.config.branding.primaryColor, "#0F766E");
    const diff = computeErpConfigDiff(base, colorPatch.config);
    assert.ok(diff.some((d) => d.category === "branding" && d.kind === "updated"));

    // Simulate adding a select option to an existing custom field (e.g. Fabric type -> Polyester)
    const updated = JSON.parse(JSON.stringify(base)) as typeof base;
    const fabricField = updated.customFields.find(
      (f) => f.entity === "products" && f.key === "fabric_type"
    );
    assert.ok(fabricField && fabricField.options);
    fabricField.options = [...fabricField.options, "Polyester"];

    const fieldDiff = computeErpConfigDiff(base, updated);
    const updatedItem = fieldDiff.find(
      (d) => d.category === "custom_field" && d.kind === "updated"
    );
    assert.ok(updatedItem, "Expected updated custom_field diff entry");
    assert.match(updatedItem.detail, /\+Options: Polyester/);
  });
});
