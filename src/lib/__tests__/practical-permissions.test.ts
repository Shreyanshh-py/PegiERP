import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_IAM_ROLES,
  hasGranularPermission,
  hasLegacyModuleAccessViaGranular,
} from "../iam/permissions.ts";

function permsOf(roleKey: string): string[] {
  const role = DEFAULT_IAM_ROLES.find((r) => r.key === roleKey);
  assert.ok(role, `Missing role ${roleKey}`);
  return role.permissions;
}

test("Practical RBAC: employee CANNOT add/edit/delete employees, export reports, or run payroll", () => {
  const emp = permsOf("employee");

  assert.equal(hasLegacyModuleAccessViaGranular(emp, "employees", "write"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(emp, "employees", "approve"), false);
  assert.equal(hasGranularPermission(emp, "employees.records.create"), false);
  assert.equal(hasGranularPermission(emp, "employees.records.update"), false);
  assert.equal(hasGranularPermission(emp, "employees.records.read"), false);
  assert.equal(hasGranularPermission(emp, "employees.payroll.read"), false);
  assert.equal(hasGranularPermission(emp, "employees.payroll.process"), false);
  assert.equal(hasGranularPermission(emp, "settings.users.invite"), false);
  assert.equal(hasGranularPermission(emp, "accounting.journals.read"), false);
  assert.equal(hasGranularPermission(emp, "sales.orders.read"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(emp, "reports", "export"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(emp, "dashboard", "read"), true);
});

test("Practical RBAC: warehouse_staff CAN transfer stock, CANNOT create/delete products or adjust stock", () => {
  const wh = permsOf("warehouse_staff");

  assert.equal(hasGranularPermission(wh, "inventory.stock.transfer"), true);
  assert.equal(hasLegacyModuleAccessViaGranular(wh, "inventory", "write"), false);
  assert.equal(hasGranularPermission(wh, "inventory.products.create"), false);
  assert.equal(hasGranularPermission(wh, "inventory.products.update"), false);
  assert.equal(hasGranularPermission(wh, "inventory.products.delete"), false);
  assert.equal(hasGranularPermission(wh, "inventory.stock.adjust"), false);
  assert.equal(hasGranularPermission(wh, "warehouses.locations.manage"), false);
});

test("Practical RBAC: viewer is strictly read-only and CANNOT export CSV reports", () => {
  const viewer = permsOf("viewer");

  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "reports", "read"), true);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "reports", "export"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "inventory", "write"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "sales", "write"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "customers", "write"), false);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer, "employees", "read"), false);
});

test("Practical RBAC: hr_manager CAN manage HR & invite employee, CANNOT touch accounting/sales/inventory", () => {
  const hr = permsOf("hr_manager");

  assert.equal(hasLegacyModuleAccessViaGranular(hr, "employees", "write"), true);
  assert.equal(hasLegacyModuleAccessViaGranular(hr, "employees", "approve"), true);
  assert.equal(hasGranularPermission(hr, "employees.records.create"), true);
  assert.equal(hasGranularPermission(hr, "employees.payroll.process"), true);
  assert.equal(hasGranularPermission(hr, "settings.users.invite"), true);
  assert.equal(hasGranularPermission(hr, "accounting.journals.read"), false);
  assert.equal(hasGranularPermission(hr, "sales.orders.read"), false);
  assert.equal(hasGranularPermission(hr, "inventory.products.read"), false);
});

test("SQL migration mirrors strict non-escalation rules for employees, inventory, and export", () => {
  const sql = readFileSync(
    join(
      process.cwd(),
      "supabase/migrations/20261219122659_fix_granular_permission_leaks.sql"
    ),
    "utf8"
  );
  assert.match(sql, /p_module = 'employees'[\s\S]*?'employees\.records\.create'/);
  assert.match(sql, /p_module = 'inventory'[\s\S]*?'inventory\.products\.create'/);
  assert.match(sql, /p_action = 'export'[\s\S]*?= 'export'/);
  assert.match(sql, /set search_path = ''/);
});
