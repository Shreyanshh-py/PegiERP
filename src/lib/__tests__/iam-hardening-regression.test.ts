import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_IAM_ROLES,
  canActorAssignRole,
  canActorGrantPermissions,
  canManageTargetRole,
  isWildcardPermission,
} from "../iam/permissions.ts";

const migrationSql = readFileSync(
  join(process.cwd(), "supabase/migrations/20261219092430_harden_iam_rls_policies.sql"),
  "utf8"
);

test("P1-1: blocks wildcard grants and out-of-authority permission escalation", () => {
  const admin = DEFAULT_IAM_ROLES.find((r) => r.key === "admin")!;
  const hr = DEFAULT_IAM_ROLES.find((r) => r.key === "hr_manager")!;

  assert.equal(isWildcardPermission("*"), true);
  assert.equal(isWildcardPermission("all:*"), true);
  assert.equal(isWildcardPermission("accounting.*"), true);
  assert.equal(isWildcardPermission("inventory:*"), true);
  assert.equal(isWildcardPermission("inventory.products.read"), false);

  // Admin cannot grant wildcard '*' or payroll.process (which admin does not hold)
  const wildcardTry = canActorGrantPermissions({
    actorIsOwner: false,
    actorPermissions: admin.permissions,
    requestedPermissions: ["*"],
  });
  assert.equal(wildcardTry.allowed, false);
  assert.deepEqual(wildcardTry.denied, ["*"]);

  const payrollEscalate = canActorGrantPermissions({
    actorIsOwner: false,
    actorPermissions: admin.permissions,
    requestedPermissions: ["employees.payroll.process"],
  });
  assert.equal(payrollEscalate.allowed, false);
  assert.deepEqual(payrollEscalate.denied, ["employees.payroll.process"]);

  // HR Manager cannot grant accounting permissions they do not possess
  const hrCrossModule = canActorGrantPermissions({
    actorIsOwner: false,
    actorPermissions: hr.permissions,
    requestedPermissions: ["accounting.journals.post"],
  });
  assert.equal(hrCrossModule.allowed, false);

  // Owner retains unrestricted authority
  assert.equal(
    canActorGrantPermissions({
      actorIsOwner: true,
      actorPermissions: ["*"],
      requestedPermissions: ["employees.payroll.process"],
    }).allowed,
    true
  );

  // Migration enforces protected/system role immutability & wildcard block in RLS
  assert.match(migrationSql, /is_iam_role_editable_by_admin/);
  assert.match(migrationSql, /actor_can_grant_permission/);
  assert.match(migrationSql, /not r\.is_protected/);
  assert.match(migrationSql, /not r\.is_system/);
  assert.match(migrationSql, /p_permission_key in \('\*', 'all:\*'\)/);
});

test("P1-2: forbids inviting or assigning 'owner' and higher-authority roles", () => {
  const hr = DEFAULT_IAM_ROLES.find((r) => r.key === "hr_manager")!;
  const admin = DEFAULT_IAM_ROLES.find((r) => r.key === "admin")!;
  const employee = DEFAULT_IAM_ROLES.find((r) => r.key === "employee")!;

  // Neither non-owner nor owner can invite 'owner' (must use transfer_tenant_ownership)
  assert.equal(
    canActorAssignRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetRoleKey: "owner",
      targetRolePermissions: ["*"],
    }).allowed,
    false
  );
  assert.equal(
    canActorAssignRole({
      actorIsOwner: true,
      actorPermissions: ["*"],
      targetRoleKey: "owner",
      targetRolePermissions: ["*"],
    }).allowed,
    false
  );

  // HR Manager cannot invite someone as Admin (exceeds HR authority)
  assert.equal(
    canActorAssignRole({
      actorIsOwner: false,
      actorPermissions: hr.permissions,
      targetRoleKey: "admin",
      targetRolePermissions: admin.permissions,
    }).allowed,
    false
  );

  // HR Manager CAN now invite Employee (projects.records.read added to hr_manager)
  assert.equal(
    canActorAssignRole({
      actorIsOwner: false,
      actorPermissions: hr.permissions,
      targetRoleKey: "employee",
      targetRolePermissions: employee.permissions,
    }).allowed,
    true
  );

  // Admin holds every permission of Employee, so Admin CAN invite Employee
  assert.equal(
    canActorAssignRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetRoleKey: "employee",
      targetRolePermissions: employee.permissions,
    }).allowed,
    true
  );

  assert.match(
    migrationSql,
    /create policy "tenant_invitations_insert"[\s\S]*?role_key <> 'owner'/
  );
  assert.match(
    migrationSql,
    /create policy "tenant_invitations_update"[\s\S]*?role_key <> 'owner'/
  );
});

test("P1-3: delegated admin updates non-owner members only and cannot touch owner", () => {
  const admin = DEFAULT_IAM_ROLES.find((r) => r.key === "admin")!;
  const viewer = DEFAULT_IAM_ROLES.find((r) => r.key === "viewer")!;

  assert.equal(
    canManageTargetRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetCurrentRoleKey: "owner",
    }).allowed,
    false
  );
  assert.equal(
    canManageTargetRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetCurrentRoleKey: "viewer",
      targetNewRoleKey: "employee",
    }).allowed,
    true
  );
  assert.equal(
    canManageTargetRole({
      actorIsOwner: false,
      actorPermissions: viewer.permissions,
      targetCurrentRoleKey: "employee",
    }).allowed,
    false
  );
  // Even Owner must use transfer_tenant_ownership instead of downgrading 'owner' directly
  assert.equal(
    canManageTargetRole({
      actorIsOwner: true,
      actorPermissions: ["*"],
      targetCurrentRoleKey: "owner",
      targetNewRoleKey: "admin",
    }).allowed,
    false
  );

  assert.match(migrationSql, /create policy "tenant_members_update_owner_or_admin"/);
  assert.match(migrationSql, /is_tenant_owner_user\(tenant_id, user_id\)/);
  assert.match(migrationSql, /role_within_actor_authority\(tenant_id, role_key\)/);
});

test("P1-4 & P2-1: enforces tamper-proof audit logs and module enablement before IAM lookup", () => {
  // P1-4: immutable audit logs + actor_user_id pinned to auth.uid()
  assert.match(migrationSql, /revoke update, delete on public\.iam_access_logs from anon, authenticated;/);
  assert.match(migrationSql, /actor_user_id = \(select auth\.uid\(\)\)/);

  // P2-1: inside has_tenant_permission, v_has_module check executes BEFORE relational iam_roles check
  const fnStartIdx = migrationSql.indexOf("create or replace function private.has_tenant_permission");
  assert.ok(fnStartIdx > -1);
  const fnBody = migrationSql.slice(fnStartIdx);
  const modCheckIdx = fnBody.indexOf("v_has_module := exists");
  const iamRolesCheckIdx = fnBody.indexOf("from public.iam_roles r\n  where r.tenant_id = p_tenant_id");
  assert.ok(modCheckIdx > -1 && iamRolesCheckIdx > -1);
  assert.ok(
    modCheckIdx < iamRolesCheckIdx,
    "Module enablement check must precede relational iam_roles lookup"
  );

  // All SECURITY DEFINER helpers in migration pin search_path = ''
  const definerCount = (migrationSql.match(/security definer/gi) ?? []).length;
  const searchPathCount = (migrationSql.match(/set search_path = ''/gi) ?? []).length;
  assert.equal(definerCount, searchPathCount);
});

test("P2-2 & P2-3: session revocation RPC & warehouse/department scoping migration invariants", () => {
  const p2Sql = readFileSync(
    join(
      process.cwd(),
      "supabase/migrations/20261219093107_iam_session_revocation_scoping_and_hr_fix.sql"
    ),
    "utf8"
  );

  // P2-2: session_revoked_before + service_role-only revoke_user_auth_sessions RPC
  assert.match(p2Sql, /session_revoked_before timestamptz/);
  assert.match(p2Sql, /create or replace function public\.revoke_user_auth_sessions/);
  assert.match(p2Sql, /revoke all on function public\.revoke_user_auth_sessions\(uuid\) from public, anon, authenticated;/);
  assert.match(p2Sql, /grant execute on function public\.revoke_user_auth_sessions\(uuid\) to service_role;/);

  // P2-3: scoping helpers + RLS enforcement on warehouses & warehouse_stock
  assert.match(p2Sql, /private\.member_department_scope/);
  assert.match(p2Sql, /private\.member_warehouse_scope/);
  assert.match(p2Sql, /create policy "warehouses_select_rbac"[\s\S]*?member_warehouse_scope/);
  assert.match(p2Sql, /create policy "warehouse_stock_select_rbac"[\s\S]*?member_warehouse_scope/);

  // HR Manager fix included idempotently
  assert.match(p2Sql, /'projects\.records\.read'/);

  // Every SECURITY DEFINER pins search_path = ''
  const definerCount = (p2Sql.match(/security definer/gi) ?? []).length;
  const searchPathCount = (p2Sql.match(/set search_path = ''/gi) ?? []).length;
  assert.equal(definerCount, searchPathCount);
});
