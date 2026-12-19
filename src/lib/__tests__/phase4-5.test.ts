import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateErpConfig } from "../validation/erp-config.ts";
import {
  getVisibleModules,
  hasModulePermission,
  validateCustomFieldValues,
} from "../tenant/permissions.ts";
import { toCsvString } from "../erp/csv-export.ts";
import { amountToWords, buildClassicInvoicePdf } from "../erp/invoice-pdf.ts";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";

function buildFixtureConfig() {
  const parsed = validateErpConfig({
    schemaVersion: "1.0",
    business: {
      name: "Apex Apparel",
      slug: "apex-apparel",
      category: "manufacturing",
      industry: "Apparel",
      currency: "INR",
      employeeCount: 25,
      branchCount: 2,
      departments: ["Production", "Sales"],
    },
    branding: {
      logoUrl: null,
      primaryColor: "#202124",
      secondaryColor: "#F9AB00",
    },
    modules: ["dashboard", "inventory", "warehouses", "sales", "purchases", "reports"],
    roles: [
      {
        key: "owner",
        label: "Owner",
        description: "Workspace owner",
        permissions: ["all:*"],
      },
      {
        key: "sales_rep",
        label: "Sales Rep",
        description: "Orders & inventory view",
        permissions: ["dashboard:read", "inventory:read", "sales:write"],
      },
      {
        key: "auditor",
        label: "Auditor",
        description: "Reporting & export",
        permissions: ["reports:*"],
      },
    ],
    customFields: [
      {
        entity: "products",
        key: "gsm",
        label: "Fabric GSM",
        type: "number",
        required: true,
      },
      {
        entity: "products",
        key: "grade",
        label: "Quality Grade",
        type: "select",
        options: ["A", "B"],
        required: false,
      },
      {
        entity: "products",
        key: "washable",
        label: "Machine Washable",
        type: "boolean",
        required: false,
      },
    ],
    customEntities: [],
    dashboardWidgets: [
      {
        id: "rev",
        title: "Revenue",
        module: "sales",
        metricType: "kpi",
        span: 1,
      },
    ],
    workflows: [
      {
        id: "low_stock_alert",
        name: "Low stock alert",
        trigger: "inventory.below_threshold",
        action: "notify_manager",
        enabled: true,
      },
    ],
    rationale: "Apparel manufacturing fixture.",
  });

  assert.equal(parsed.valid, true, parsed.errors.join("; "));
  assert.ok(parsed.config);
  return parsed.config;
}

describe("Phase 4 RBAC Permissions", () => {
  it("grants full permissions to owner and wildcard roles", () => {
    const config = buildFixtureConfig();
    assert.equal(hasModulePermission(config, "owner", "purchases", "approve"), true);
    assert.equal(hasModulePermission(config, "auditor", "reports", "export"), true);
    assert.equal(hasModulePermission(config, "auditor", "sales", "write"), false);
  });

  it("implies read visibility when role holds write/approve/export", () => {
    const config = buildFixtureConfig();
    assert.equal(hasModulePermission(config, "sales_rep", "sales", "read"), true);
    assert.equal(hasModulePermission(config, "sales_rep", "sales", "approve"), false);
    assert.equal(hasModulePermission(config, "unknown", "dashboard", "read"), false);
  });

  it("filters sidebar modules accurately via getVisibleModules", () => {
    const config = buildFixtureConfig();
    assert.deepEqual(getVisibleModules(config, "sales_rep"), [
      "dashboard",
      "inventory",
      "sales",
    ]);
    assert.deepEqual(getVisibleModules(config, "auditor"), ["reports"]);
    assert.deepEqual(getVisibleModules(config, "owner"), config.modules);
  });
});

describe("Phase 4 Custom Fields Validation", () => {
  it("enforces required custom fields, types, and select allowlists", () => {
    const config = buildFixtureConfig();

    const missingRequired = validateCustomFieldValues(config, "products", {
      grade: "A",
    });
    assert.equal(missingRequired.valid, false);
    assert.match(missingRequired.errors[0], /Fabric GSM/);

    const badOption = validateCustomFieldValues(config, "products", {
      gsm: "180",
      grade: "Z",
    });
    assert.equal(badOption.valid, false);
    assert.match(badOption.errors[0], /must be one of: A, B/);

    const valid = validateCustomFieldValues(config, "products", {
      gsm: "220",
      grade: "A",
      washable: "true",
      unexpectedKey: "ignored",
    });
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.data, {
      gsm: 220,
      grade: "A",
      washable: true,
    });
  });
});

describe("Phase 5 CSV Export Sanitizer", () => {
  it("escapes quotes, commas, and spreadsheet formula injection", () => {
    const csv = toCsvString(
      ["sku", "name", "notes"],
      [
        {
          sku: "TSH-01",
          name: 'Cotton, "Premium"',
          notes: "=CMD|' /C calc'!A0",
        },
        {
          sku: "TSH-02",
          name: "+100 Bonus",
          notes: null,
        },
      ]
    );

    const lines = csv.split("\n");
    assert.equal(lines.length, 3);
    assert.equal(lines[0], "sku,name,notes");
    assert.equal(
      lines[1],
      'TSH-01,"Cotton, ""Premium""",\'=CMD|\' /C calc\'!A0'
    );
    assert.equal(lines[2], "TSH-02,'+100 Bonus,");
  });
});

describe("Classic PDF Invoice & Indian Business Tailoring", () => {
  it("formats INR totals in Indian Lakh/Crore words and produces a valid PDF", async () => {
    assert.equal(
      amountToWords(124500, "INR"),
      "Rupees One Lakh Twenty Four Thousand Five Hundred Only"
    );

    const pdfBytes = await buildClassicInvoicePdf({
      companyName: "Urban Threads Pvt Ltd",
      companyIndustry: "Apparel Manufacturing",
      workspaceSlug: "urban-threads",
      invoiceNumber: "INV-202612-001",
      orderNumber: "SO-202612-001",
      status: "invoiced",
      issueDate: "2026-12-17",
      dueDate: "2026-12-31",
      currency: "INR",
      customerName: "Shree Ganesh Traders",
      customerEmail: "accounts@ganeshtraders.in",
      customerPhone: "+91 98765 43210",
      gstRate: 18,
      subtotal: 10000,
      discountAmount: 0,
      taxAmount: 1800,
      totalAmount: 11800,
      notes: "UPI / NEFT accepted",
      items: [
        {
          sku: "UT-COT-240",
          name: "Combed Cotton Twill (₹240 GSM)",
          qty: 20,
          unitPrice: 500,
          lineTotal: 10000,
        },
      ],
    });

    const header = Buffer.from(pdfBytes.slice(0, 5)).toString("ascii");
    assert.equal(header, "%PDF-");
    assert.ok(pdfBytes.length > 800);
  });

  it("tailors deterministic blueprints with Indian GST & payment defaults", () => {
    const cfg = buildDeterministicConfig({
      businessName: "Laxmi Kirana & Wholesale",
      industry: "Kirana & FMCG",
      category: "retail",
      description: "Wholesale grocery and kirana store in Surat with godown stock.",
      employeeCount: 15,
      branchCount: 2,
      departments: ["Billing", "Godown"],
      currency: "INR",
    });

    assert.ok(cfg.customFields.some((f) => f.key === "gstin"));
    assert.ok(cfg.customFields.some((f) => f.key === "payment_mode"));
    assert.ok(cfg.modules.includes("warehouses"));
  });
});
