import test from "node:test";
import assert from "node:assert/strict";
import { extractPeopleAndRolesFromPrompt } from "../iam/prompt-staff.ts";
import {
  DEFAULT_IAM_ROLES,
  hasLegacyModuleAccessViaGranular,
} from "../iam/permissions.ts";

test("extractPeopleAndRolesFromPrompt: parses names, emails, and IAM roles safely", () => {
  const prompt =
    "Our company has 12 people. Ramesh (ramesh@acme.com) manages HR and Suresh is an employee, Priya handles accounting, Amit looks after inventory manager";
  const parsed = extractPeopleAndRolesFromPrompt(prompt);

  assert.equal(parsed.length, 4);
  assert.equal(parsed[0]?.fullName, "Ramesh");
  assert.equal(parsed[0]?.email, "ramesh@acme.com");
  assert.equal(parsed[0]?.roleKey, "hr_manager");

  assert.equal(parsed[1]?.fullName, "Suresh");
  assert.equal(parsed[1]?.roleKey, "employee");

  assert.equal(parsed[2]?.fullName, "Priya");
  assert.equal(parsed[2]?.roleKey, "accountant");

  assert.equal(parsed[3]?.fullName, "Amit");
  assert.equal(parsed[3]?.roleKey, "inventory_manager");

  // Never assigns protected owner role
  assert.ok(parsed.every((p) => p.roleKey !== "owner"));
});

test("Employee role visibility: sees dashboard, projects, documents, employees — never accounting/sales", () => {
  const employee = DEFAULT_IAM_ROLES.find((r) => r.key === "employee")!;
  const allMods = [
    "dashboard",
    "accounting",
    "sales",
    "purchases",
    "inventory",
    "documents",
    "projects",
    "employees",
    "pos",
  ];
  const visible = allMods.filter((mod) =>
    hasLegacyModuleAccessViaGranular(employee.permissions, mod, "read")
  );
  assert.deepEqual(visible, ["dashboard", "documents", "projects", "employees"]);
});
