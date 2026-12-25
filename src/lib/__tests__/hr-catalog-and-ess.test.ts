import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  getCleanDepartments,
  STANDARD_DEPARTMENTS,
  STANDARD_JOB_TITLES,
} from "../iam/hr-catalog.ts";
import {
  DEFAULT_IAM_ROLES,
  hasGranularPermission,
  hasLegacyModuleAccessViaGranular,
} from "../iam/permissions.ts";

describe("HR catalog standardization", () => {
  it("strips AI noise words like Determine, General, and Manage while preserving valid custom departments", () => {
    const cleaned = getCleanDepartments([
      "Determine",
      "General",
      "Manage",
      "Textiles",
      "Operations",
      "  Quality   Assurance ",
      "A very long sentence that should not appear as a department name",
    ]);

    assert.equal(cleaned.includes("Determine"), false);
    assert.equal(cleaned.includes("General"), false);
    assert.equal(cleaned.includes("Manage"), false);
    assert.equal(cleaned.includes("A very long sentence that should not appear as a department name"), false);
    assert.equal(cleaned.includes("Textiles"), true);
    assert.equal(cleaned.includes("Operations"), true);
    assert.equal(cleaned.includes("Quality Assurance"), true);

    for (const std of STANDARD_DEPARTMENTS) {
      assert.equal(cleaned.includes(std), true, `Missing standard department: ${std}`);
    }
  });

  it("provides a non-empty, unique curated list of job titles", () => {
    assert.ok(STANDARD_JOB_TITLES.length >= 20);
    const unique = new Set(STANDARD_JOB_TITLES);
    assert.equal(unique.size, STANDARD_JOB_TITLES.length);
  });

  it("exposes all 16 non-owner default IAM roles for employee assignment", () => {
    const assignable = DEFAULT_IAM_ROLES.filter((r) => !r.isProtected);
    assert.equal(assignable.length, 16);
    assert.equal(assignable.some((r) => r.key === "owner"), false);
    assert.equal(assignable.some((r) => r.key === "hr_manager"), true);
    assert.equal(assignable.some((r) => r.key === "restaurant_manager"), true);
    assert.equal(assignable.some((r) => r.key === "kitchen_staff"), true);
    assert.equal(assignable.some((r) => r.key === "employee"), true);
    assert.equal(assignable.some((r) => r.key === "viewer"), true);
  });
});

describe("Sales & Customer granular permission guards", () => {
  it("prevents sales_executive from cancelling orders or deleting customers", () => {
    const salesExec = DEFAULT_IAM_ROLES.find((r) => r.key === "sales_executive");
    assert.ok(salesExec);
    assert.equal(hasGranularPermission(salesExec.permissions, "sales.orders.cancel"), false);
    assert.equal(hasGranularPermission(salesExec.permissions, "customers.records.update"), false);
  });

  it("allows sales_manager to cancel orders and manage customers", () => {
    const salesMgr = DEFAULT_IAM_ROLES.find((r) => r.key === "sales_manager");
    assert.ok(salesMgr);
    assert.equal(hasGranularPermission(salesMgr.permissions, "sales.orders.cancel"), true);
    assert.equal(hasGranularPermission(salesMgr.permissions, "customers.records.update"), true);
  });

  it("prevents employee from gaining directory write or payroll read access", () => {
    const emp = DEFAULT_IAM_ROLES.find((r) => r.key === "employee");
    assert.ok(emp);
    assert.equal(hasGranularPermission(emp.permissions, "employees.records.read"), false);
    assert.equal(hasGranularPermission(emp.permissions, "employees.records.create"), false);
    assert.equal(hasGranularPermission(emp.permissions, "employees.payroll.read"), false);
    assert.equal(hasLegacyModuleAccessViaGranular(emp.permissions, "employees", "write"), false);
  });
});

describe("Audit regression guards (backup, alerts, invoice email HTML)", () => {
  it("backup exports valid employee column names (rbac_role_key, joined_at)", () => {
    const src = readFileSync(
      resolve("src/app/api/w/[slug]/backup/route.ts"),
      "utf8"
    );
    assert.match(src, /rbac_role_key/);
    assert.match(src, /joined_at/);
    assert.doesNotMatch(src, /role_key,\s*designation/);
    assert.doesNotMatch(src, /joined_on/);
  });

  it("overview alert dismissal requires dashboard.alerts.manage permission", () => {
    const src = readFileSync(
      resolve("src/app/api/w/[slug]/overview/route.ts"),
      "utf8"
    );
    assert.match(src, /dashboard\.alerts\.manage/);
  });

  it("invoice email delivery escapes HTML interpolation", () => {
    const src = readFileSync(
      resolve("src/lib/erp/invoice-delivery.ts"),
      "utf8"
    );
    assert.match(src, /function escapeHtml/);
    assert.match(src, /escapeHtml\(params\.companyName\)/);
    assert.match(src, /escapeHtml\(params\.customerName\)/);
  });
});
