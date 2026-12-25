import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_PERMISSION_KEYS,
  DEFAULT_IAM_ROLES,
  canManageTargetRole,
  hasGranularPermission,
  hasLegacyModuleAccessViaGranular,
} from "../iam/permissions.ts";
import {
  generateInvitationToken,
  hashInvitationToken,
  isInvitationEmailMatch,
  validateInvitationState,
} from "../iam/invitations.ts";
import {
  V1_ENDPOINTS,
  buildCurlExample,
  buildJsFetchExample,
} from "../docs/api-reference-data.ts";

test("IAM Permission Registry: defines 17 valid default roles with protected Owner", () => {
  assert.equal(DEFAULT_IAM_ROLES.length, 17);
  const keys = new Set(DEFAULT_IAM_ROLES.map((r) => r.key));
  assert.equal(keys.size, 17);

  const owner = DEFAULT_IAM_ROLES.find((r) => r.key === "owner");
  assert.equal(owner?.isProtected, true);
  assert.deepEqual(owner?.permissions, ["*"]);

  const allSet = new Set(ALL_PERMISSION_KEYS);
  for (const role of DEFAULT_IAM_ROLES) {
    for (const perm of role.permissions) {
      if (perm !== "*") {
        assert.ok(allSet.has(perm), `Unknown permission '${perm}' on role '${role.key}'`);
      }
    }
  }
});

test("IAM Authorization: enforces granular permissions, payroll privacy, and privilege escalation guards", () => {
  const viewer = DEFAULT_IAM_ROLES.find((r) => r.key === "viewer")!;
  const salesExec = DEFAULT_IAM_ROLES.find((r) => r.key === "sales_executive")!;
  const admin = DEFAULT_IAM_ROLES.find((r) => r.key === "admin")!;
  const hr = DEFAULT_IAM_ROLES.find((r) => r.key === "hr_manager")!;

  assert.equal(hasLegacyModuleAccessViaGranular(viewer.permissions, "inventory", "read"), true);
  assert.equal(hasLegacyModuleAccessViaGranular(viewer.permissions, "inventory", "write"), false);

  assert.equal(hasLegacyModuleAccessViaGranular(salesExec.permissions, "sales", "write"), true);
  assert.equal(hasLegacyModuleAccessViaGranular(salesExec.permissions, "sales", "approve"), false);

  // Admin cannot process payroll; HR Manager can
  assert.equal(hasGranularPermission(admin.permissions, "employees.payroll.process"), false);
  assert.equal(hasGranularPermission(hr.permissions, "employees.payroll.process"), true);

  // Non-owner admin cannot grant or alter Owner privileges
  assert.equal(
    canManageTargetRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetNewRoleKey: "owner",
    }).allowed,
    false
  );
  assert.equal(
    canManageTargetRole({
      actorIsOwner: false,
      actorPermissions: admin.permissions,
      targetCurrentRoleKey: "owner",
    }).allowed,
    false
  );
  // Owner can manage any role
  assert.equal(
    canManageTargetRole({
      actorIsOwner: true,
      actorPermissions: ["*"],
      targetNewRoleKey: "admin",
    }).allowed,
    true
  );
});

test("IAM Invitations: single-use SHA-256 token hashing, email check, and lifecycle state checks", () => {
  const tok = generateInvitationToken(7);
  assert.ok(tok.rawToken.startsWith("inv_"));
  assert.equal(tok.tokenHash.length, 64);
  assert.equal(hashInvitationToken(tok.rawToken), tok.tokenHash);

  assert.equal(isInvitationEmailMatch("Alice@Company.com", "alice@company.com"), true);
  assert.equal(isInvitationEmailMatch("alice@company.com", "mallory@evil.com"), false);

  const future = new Date(Date.now() + 86_400_000).toISOString();
  const past = new Date(Date.now() - 86_400_000).toISOString();

  assert.equal(validateInvitationState({ status: "pending", expires_at: future }).ok, true);
  assert.equal(validateInvitationState({ status: "accepted", expires_at: future }).ok, false);
  assert.equal(validateInvitationState({ status: "revoked", expires_at: future }).ok, false);
  assert.equal(validateInvitationState({ status: "pending", expires_at: past }).ok, false);
});

test("API Docs Reference Metadata: matches implemented v1 resources without exposing real secrets", () => {
  const resources = V1_ENDPOINTS.map((ep) => ep.resource);
  assert.deepEqual(resources, ["summary", "inventory", "sales", "customers"]);

  const curl = buildCurlExample("https://pegierp.vercel.app", "inventory");
  const js = buildJsFetchExample("https://pegierp.vercel.app", "summary");
  assert.ok(curl.includes("pgk_live_YOUR_API_KEY"));
  assert.ok(js.includes("pgk_live_YOUR_API_KEY"));
  assert.ok(!curl.includes("SUPABASE_SERVICE_ROLE_KEY"));
});
