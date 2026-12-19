import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateErpConfig } from "../validation/erp-config.ts";
import { parseCsvSample } from "../validation/csv-parser.ts";
import { slugifyBusinessName } from "../tenant/slug.ts";
import { getSafeRedirectPath } from "../auth/redirect.ts";
import {
  analyzeBusinessRequirements,
  buildDeterministicConfig,
} from "../ai/blueprint-rules.ts";

function buildValidConfig() {
  return {
    schemaVersion: "1.0",
    business: {
      name: "Urban Threads Pvt Ltd",
      slug: "urban-threads",
      category: "manufacturing",
      industry: "Apparel Manufacturing",
      currency: "INR",
      employeeCount: 45,
      branchCount: 2,
      departments: ["Cutting", "Stitching"],
    },
    branding: {
      logoUrl: null,
      primaryColor: "#202124",
      secondaryColor: "#F9AB00",
    },
    modules: ["dashboard", "inventory", "sales", "purchases"],
    roles: [
      {
        key: "owner",
        label: "Owner",
        description: "Full access",
        permissions: ["all:*"],
      },
      {
        key: "manager",
        label: "Manager",
        description: "Ops access",
        permissions: ["inventory:read", "inventory:write"],
      },
    ],
    customFields: [
      {
        entity: "products",
        key: "fabric_type",
        label: "Fabric Type",
        type: "select",
        required: true,
        options: ["Cotton", "Linen"],
      },
    ],
    customEntities: [],
    dashboardWidgets: [
      {
        id: "revenue_kpi",
        title: "Monthly Revenue",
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
    rationale: "Apparel manufacturing defaults.",
  };
}

describe("validateErpConfig", () => {
  it("accepts a valid ERP configuration", () => {
    const res = validateErpConfig(buildValidConfig());
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.ok(res.config);
  });

  it("rejects configurations missing an owner role", () => {
    const bad = buildValidConfig();
    bad.roles = [
      {
        key: "staff",
        label: "Staff",
        description: "Limited",
        permissions: ["inventory:read"],
      },
    ];
    const res = validateErpConfig(bad);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("owner")));
  });

  it("rejects select custom fields without options", () => {
    const bad = buildValidConfig();
    bad.customFields = [
      {
        entity: "products",
        key: "fabric_type",
        label: "Fabric Type",
        type: "select",
        required: true,
        options: [],
      },
    ];
    const res = validateErpConfig(bad);
    assert.equal(res.valid, false);
  });

  it("rejects duplicate custom field keys on the same entity", () => {
    const bad = buildValidConfig();
    bad.customFields.push({
      entity: "products",
      key: "fabric_type",
      label: "Duplicate",
      type: "text",
      required: false,
      options: [],
    });
    const res = validateErpConfig(bad);
    assert.equal(res.valid, false);
  });

  it("rejects workflows tied to disabled modules", () => {
    const bad = buildValidConfig();
    bad.modules = ["dashboard", "sales"];
    const res = validateErpConfig(bad);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("inventory")));
  });

  it("automatically adds dashboard if omitted and prunes disabled widget", () => {
    const candidate = buildValidConfig();
    candidate.modules = ["inventory", "sales"];
    candidate.dashboardWidgets.push({
      id: "purchase_chart",
      title: "Purchases",
      module: "purchases",
      metricType: "chart",
      span: 1,
    });
    const res = validateErpConfig(candidate);
    assert.equal(res.valid, true);
    assert.ok(res.config?.modules.includes("dashboard"));
    assert.equal(res.config?.dashboardWidgets.length, 1);
  });
});

describe("parseCsvSample", () => {
  it("parses headers, quoted values, and row counts", () => {
    const csv = [
      'sku,name,notes,qty',
      'UT-01,"Combed Cotton, 240GSM","Soft ""washed"" finish",120',
      'UT-02,Indigo Denim,Standard roll,45',
    ].join("\n");

    const parsed = parseCsvSample(csv, 1);
    assert.deepEqual(parsed.headers, ["sku", "name", "notes", "qty"]);
    assert.equal(parsed.rowCount, 2);
    assert.equal(parsed.sampleRows.length, 1);
    assert.equal(parsed.sampleRows[0].name, "Combed Cotton, 240GSM");
    assert.equal(parsed.sampleRows[0].notes, 'Soft "washed" finish');
  });
});

describe("slugifyBusinessName", () => {
  it("normalizes punctuation and length", () => {
    assert.equal(
      slugifyBusinessName("Urban Threads Pvt. Ltd.!"),
      "urban-threads-pvt-ltd"
    );
    assert.equal(slugifyBusinessName("A!"), "biz-a");
  });
});

describe("getSafeRedirectPath", () => {
  it("blocks external and protocol-relative redirects", () => {
    assert.equal(getSafeRedirectPath("https://evil.com"), "/dashboard");
    assert.equal(getSafeRedirectPath("//evil.com/phish"), "/dashboard");
    assert.equal(getSafeRedirectPath("/onboarding?plan=trial"), "/onboarding?plan=trial");
  });
});

describe("analyzeBusinessRequirements & buildDeterministicConfig", () => {
  it("flags short descriptions for follow-up clarification", () => {
    const analysis = analyzeBusinessRequirements({
      businessName: "Quick Shop",
      industry: "Retail",
      category: "retail",
      description: "Small store",
      employeeCount: 4,
      branchCount: 2,
      departments: ["Sales"],
      currency: "INR",
    });
    assert.equal(analysis.needsClarification, true);
    assert.equal(analysis.questions.length, 2);
    assert.ok(analysis.recommendedModules.includes("warehouses"));
  });

  it("synthesizes valid configs across manufacturing, retail, and services", () => {
    const scenarios = [
      {
        businessName: "Urban Threads",
        industry: "Apparel Manufacturing",
        category: "manufacturing" as const,
        description:
          "Garment factory managing cotton fabric inventory, stitching units, and wholesale orders.",
        employeeCount: 45,
        branchCount: 2,
        departments: ["Cutting", "Stitching"],
        currency: "INR" as const,
      },
      {
        businessName: "Kiran Living",
        industry: "Furniture Retail",
        category: "retail" as const,
        description:
          "Three furniture showrooms supplied from our central wood warehouse in Surat.",
        employeeCount: 20,
        branchCount: 3,
        departments: ["Showroom", "Warehouse"],
        currency: "INR" as const,
      },
      {
        businessName: "Apex Field Services",
        industry: "HVAC Repair Agency",
        category: "services" as const,
        description:
          "Commercial repair technicians handling client maintenance bookings and spare parts.",
        employeeCount: 18,
        branchCount: 1,
        departments: ["Dispatch", "Billing"],
        currency: "USD" as const,
      },
    ];

    for (const input of scenarios) {
      const cfg = buildDeterministicConfig(input);
      const validated = validateErpConfig(cfg);
      assert.equal(validated.valid, true, `Expected valid config for ${input.businessName}`);
      assert.ok(validated.config?.modules.includes("dashboard"));
    }
  });
});
