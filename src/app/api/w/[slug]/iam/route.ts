import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveTenantContext } from "@/lib/tenant/context";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { extractPeopleAndRolesFromPrompt } from "@/lib/iam/prompt-staff";
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_REGISTRY,
  canActorAssignRole,
  canActorGrantPermissions,
  canManageTargetRole,
  hasGranularPermission,
  isWildcardPermission,
} from "@/lib/iam/permissions";
import {
  generateInvitationToken,
  normalizeInviteEmail,
} from "@/lib/iam/invitations";
import {
  canAccessIamSection,
  ensureDefaultIamRolesSeeded,
  getMemberGranularPermissions,
  logIamEvent,
} from "@/lib/iam/server";
import { sendEmployeeInvitationEmail } from "@/lib/iam/invite-email";
import { checkSeatQuota } from "@/lib/billing/plan-limits";

const ALLOWED_PERM_SET = new Set(ALL_PERMISSION_KEYS);

const IamPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("invite_user"),
    email: z.string().trim().email().max(160),
    roleKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{1,39}$/),
    department: z.string().trim().max(80).optional().default(""),
    warehouseId: z.string().uuid().nullable().optional(),
    employeeId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("resend_invitation"),
    invitationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("revoke_invitation"),
    invitationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("update_member"),
    memberId: z.string().uuid(),
    roleKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{1,39}$/).optional(),
    status: z.enum(["active", "suspended", "revoked"]).optional(),
    department: z.string().trim().max(80).optional(),
    warehouseId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("create_role"),
    roleKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{1,39}$/),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(240).optional().default(""),
    permissions: z.array(z.string().trim().min(3).max(80)).max(100),
  }),
  z.object({
    action: z.literal("update_role"),
    roleId: z.string().uuid(),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(240).optional().default(""),
    permissions: z.array(z.string().trim().min(3).max(80)).max(100),
  }),
  z.object({
    action: z.literal("duplicate_role"),
    sourceRoleId: z.string().uuid(),
    newRoleKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{1,39}$/),
    newName: z.string().trim().min(2).max(60),
  }),
  z.object({
    action: z.literal("delete_role"),
    roleId: z.string().uuid(),
    reassignRoleKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{1,39}$/).optional(),
  }),
  z.object({
    action: z.literal("transfer_ownership"),
    newOwnerUserId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("bulk_setup_from_prompt"),
    prompt: z.string().trim().min(5).max(2000),
  }),
]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const { supabase, tenant, user, roleKey } = resolved.context;
  const isOwner = tenant.owner_user_id === user.id;

  const granted = await getMemberGranularPermissions(
    supabase,
    tenant.id,
    roleKey,
    isOwner
  );

  if (!canAccessIamSection(isOwner, granted, "settings.users.read")) {
    return jsonError(
      "You do not have permission to view Users & Access settings.",
      403
    );
  }

  // Ensure default 13 roles exist on first IAM visit (owner-writable)
  if (isOwner || hasGranularPermission(granted, "settings.roles.manage")) {
    await ensureDefaultIamRolesSeeded(supabase, tenant.id);
  }

  const canViewAudit = canAccessIamSection(isOwner, granted, "settings.audit.read");

  const [
    membersRes,
    rolesRes,
    rolePermsRes,
    invitesRes,
    warehousesRes,
    employeesRes,
    logsRes,
  ] = await Promise.all([
    supabase
      .from("tenant_members")
      .select("id, user_id, role_key, status, department, warehouse_id, last_login_at, created_at, updated_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("iam_roles")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("is_protected", { ascending: false })
      .order("is_system", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("iam_role_permissions")
      .select("role_id, permission_key")
      .eq("tenant_id", tenant.id),
    supabase
      .from("tenant_invitations")
      .select("id, email, role_key, department, warehouse_id, employee_id, status, expires_at, accepted_at, created_at")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("warehouses")
      .select("id, name, code")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("employees")
      .select("id, full_name, email, department, user_id")
      .eq("tenant_id", tenant.id)
      .order("full_name", { ascending: true }),
    canViewAudit
      ? supabase
          .from("iam_access_logs")
          .select("*")
          .eq("tenant_id", tenant.id)
          .order("created_at", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [] }),
  ]);

  const userIds = Array.from(
    new Set(
      [tenant.owner_user_id, ...(membersRes.data ?? []).map((m) => m.user_id)].filter(Boolean)
    )
  );
  const admin = createSupabaseAdminClient();
  const profileMap = new Map<string, { full_name: string; email: string }>();

  if (admin && userIds.length > 0) {
    const { data: profs } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);
    for (const p of profs ?? []) {
      profileMap.set(p.id, {
        full_name: p.full_name ?? "",
        email: p.email ?? "",
      });
    }
  } else {
    profileMap.set(user.id, {
      full_name: String(user.user_metadata?.full_name ?? ""),
      email: user.email ?? "",
    });
  }

  const permsByRole = new Map<string, string[]>();
  for (const rp of rolePermsRes.data ?? []) {
    const list = permsByRole.get(rp.role_id) ?? [];
    list.push(rp.permission_key);
    permsByRole.set(rp.role_id, list);
  }

  const memberCountByRole = new Map<string, number>();
  for (const m of membersRes.data ?? []) {
    if (m.status === "active" || m.status === "invited") {
      memberCountByRole.set(m.role_key, (memberCountByRole.get(m.role_key) ?? 0) + 1);
    }
  }

  const roles = (rolesRes.data ?? []).map((r) => ({
    ...r,
    permissions: permsByRole.get(r.id) ?? [],
    assignedUserCount: memberCountByRole.get(r.role_key) ?? 0,
  }));

  const members = (membersRes.data ?? []).map((m) => {
    const profile = profileMap.get(m.user_id);
    const linkedEmp = (employeesRes.data ?? []).find((e) => e.user_id === m.user_id);
    return {
      ...m,
      isOwner: m.user_id === tenant.owner_user_id,
      fullName: linkedEmp?.full_name || profile?.full_name || "Workspace Member",
      email: profile?.email || linkedEmp?.email || "",
    };
  });

  // Always show owner row even if legacy workspace missed a tenant_members row
  if (!members.some((m) => m.user_id === tenant.owner_user_id)) {
    const ownerProfile = profileMap.get(tenant.owner_user_id);
    members.unshift({
      id: `owner:${tenant.owner_user_id}`,
      user_id: tenant.owner_user_id,
      role_key: "owner",
      status: "active",
      department: "Executive",
      warehouse_id: null,
      last_login_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      isOwner: true,
      fullName: ownerProfile?.full_name || "Workspace Owner",
      email: ownerProfile?.email || user.email || "",
    });
  }

  return NextResponse.json({
    actor: {
      userId: user.id,
      isOwner,
      roleKey,
      canInvite: isOwner || hasGranularPermission(granted, "settings.users.invite"),
      canManageRoles: isOwner || hasGranularPermission(granted, "settings.roles.manage"),
      canViewAudit,
    },
    members,
    roles,
    permissionRegistry: PERMISSION_REGISTRY,
    invitations: invitesRes.data ?? [],
    warehouses: warehousesRes.data ?? [],
    employees: employeesRes.data ?? [],
    accessLogs: logsRes.data ?? [],
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:iam:write", limit: 40, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const bodyRes = await parseJsonBody(request, IamPostSchema);
  if (!bodyRes.ok) return bodyRes.response;
  const input = bodyRes.data;

  const { supabase, tenant, user, roleKey } = resolved.context;
  const isOwner = tenant.owner_user_id === user.id;
  const granted = await getMemberGranularPermissions(
    supabase,
    tenant.id,
    roleKey,
    isOwner
  );

  const appOrigin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    new URL(request.url).origin;

  if (input.action === "invite_user") {
    const authCheck = canManageTargetRole({
      actorIsOwner: isOwner,
      actorPermissions: granted,
      targetNewRoleKey: input.roleKey,
    });
    if (!authCheck.allowed) return jsonError(authCheck.reason ?? "Forbidden.", 403);

    if (input.roleKey === "owner") {
      return jsonError(
        "Use Ownership Transfer to assign Workspace Owner privileges.",
        400
      );
    }

    // Verify target role exists and is within actor's permission authority (mirrors RLS P1-2)
    const { data: targetRole } = await supabase
      .from("iam_roles")
      .select("id, is_protected")
      .eq("tenant_id", tenant.id)
      .eq("role_key", input.roleKey)
      .maybeSingle();

    if (targetRole?.is_protected) {
      return jsonError("Protected roles cannot be assigned via invitation.", 403);
    }
    if (!isOwner && targetRole) {
      const { data: targetRolePerms } = await supabase
        .from("iam_role_permissions")
        .select("permission_key")
        .eq("role_id", targetRole.id);
      const authorityCheck = canActorAssignRole({
        actorIsOwner: false,
        actorPermissions: granted,
        targetRoleKey: input.roleKey,
        targetRolePermissions: (targetRolePerms ?? []).map((p) => p.permission_key),
      });
      if (!authorityCheck.allowed) {
        return jsonError(authorityCheck.reason ?? "Forbidden.", 403);
      }
    }

    // Seat quota check (active members + pending invitations)
    const [{ count: activeCount }, { count: pendingInvCount }] = await Promise.all([
      supabase
        .from("tenant_members")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenant.id)
        .eq("status", "active"),
      supabase
        .from("tenant_invitations")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenant.id)
        .eq("status", "pending"),
    ]);

    const seatCheck = checkSeatQuota(
      tenant.plan_tier,
      (activeCount ?? 0) + (pendingInvCount ?? 0)
    );
    if (!seatCheck.allowed) {
      return jsonError(seatCheck.message ?? "Plan seat limit reached.", 402);
    }

    const email = normalizeInviteEmail(input.email);
    const { rawToken, tokenHash, expiresAtIso } = generateInvitationToken(7);

    const { data: invite, error: invErr } = await supabase
      .from("tenant_invitations")
      .insert({
        tenant_id: tenant.id,
        email,
        role_key: input.roleKey,
        department: input.department,
        warehouse_id: input.warehouseId ?? null,
        employee_id: input.employeeId ?? null,
        token_hash: tokenHash,
        status: "pending",
        invited_by: user.id,
        expires_at: expiresAtIso,
      })
      .select("id, email, role_key, department, status, expires_at, created_at")
      .single();

    if (invErr) {
      if (invErr.code === "23505") {
        return jsonError(
          `A pending invitation already exists for ${email}. Resend or revoke it first.`,
          409
        );
      }
      return jsonError(invErr.message, 500);
    }

    const inviteUrl = `${appOrigin}/invite/${encodeURIComponent(rawToken)}`;
    const emailResult = await sendEmployeeInvitationEmail({
      toEmail: email,
      companyName: tenant.name,
      roleName: input.roleKey.replaceAll("_", " "),
      inviterName: String(user.user_metadata?.full_name || user.email || "An administrator"),
      inviteUrl,
      expiresAtIso,
    });

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "invitation.created",
      summary: `Invited ${email} as ${input.roleKey}`,
      metadata: {
        invitationId: invite.id,
        email,
        roleKey: input.roleKey,
        emailSent: emailResult.sent,
      },
    });

    return NextResponse.json({
      invitation: invite,
      inviteUrlOnce: inviteUrl,
      emailSent: emailResult.sent,
      emailNote: emailResult.reason ?? null,
    });
  }

  if (input.action === "resend_invitation") {
    if (!canAccessIamSection(isOwner, granted, "settings.users.invite")) {
      return jsonError("Missing `settings.users.invite` permission.", 403);
    }

    const { data: existing } = await supabase
      .from("tenant_invitations")
      .select("*")
      .eq("id", input.invitationId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!existing) return jsonError("Invitation not found.", 404);
    if (existing.status === "accepted") {
      return jsonError("Cannot resend an accepted invitation.", 409);
    }
    if (existing.role_key === "owner") {
      return jsonError("Owner invitations are prohibited; use Ownership Transfer.", 403);
    }

    const { rawToken, tokenHash, expiresAtIso } = generateInvitationToken(7);
    await supabase
      .from("tenant_invitations")
      .update({
        token_hash: tokenHash,
        status: "pending",
        expires_at: expiresAtIso,
      })
      .eq("id", existing.id);

    const inviteUrl = `${appOrigin}/invite/${encodeURIComponent(rawToken)}`;
    const emailResult = await sendEmployeeInvitationEmail({
      toEmail: existing.email,
      companyName: tenant.name,
      roleName: existing.role_key.replaceAll("_", " "),
      inviterName: String(user.user_metadata?.full_name || user.email || "An administrator"),
      inviteUrl,
      expiresAtIso,
    });

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "invitation.resent",
      summary: `Rotated & resent invitation to ${existing.email}`,
      metadata: { invitationId: existing.id, emailSent: emailResult.sent },
    });

    return NextResponse.json({
      inviteUrlOnce: inviteUrl,
      emailSent: emailResult.sent,
      emailNote: emailResult.reason ?? null,
    });
  }

  if (input.action === "revoke_invitation") {
    if (!canAccessIamSection(isOwner, granted, "settings.users.invite")) {
      return jsonError("Missing `settings.users.invite` permission.", 403);
    }

    const { data: updated, error: revErr } = await supabase
      .from("tenant_invitations")
      .update({ status: "revoked" })
      .eq("id", input.invitationId)
      .eq("tenant_id", tenant.id)
      .eq("status", "pending")
      .select("id, email")
      .maybeSingle();

    if (revErr || !updated) {
      return jsonError("Pending invitation not found.", 404);
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "invitation.revoked",
      summary: `Revoked invitation for ${updated.email}`,
      metadata: { invitationId: updated.id },
    });

    return NextResponse.json({ revoked: true });
  }

  if (input.action === "update_member") {
    const { data: target } = await supabase
      .from("tenant_members")
      .select("*")
      .eq("id", input.memberId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!target) return jsonError("Member not found.", 404);

    if (target.user_id === tenant.owner_user_id) {
      return jsonError(
        "The workspace Owner cannot be suspended, revoked, or downgraded directly. Use Ownership Transfer first.",
        403
      );
    }

    const authCheck = canManageTargetRole({
      actorIsOwner: isOwner,
      actorPermissions: granted,
      targetCurrentRoleKey: target.role_key,
      targetNewRoleKey: input.roleKey,
    });
    if (!authCheck.allowed) return jsonError(authCheck.reason ?? "Forbidden.", 403);

    // Ensure delegated non-owner admins cannot modify users holding or receiving higher roles (mirrors RLS P1-3)
    if (!isOwner) {
      const keysToCheck = [target.role_key, ...(input.roleKey ? [input.roleKey] : [])];
      for (const checkKey of keysToCheck) {
        const { data: checkRole } = await supabase
          .from("iam_roles")
          .select("id")
          .eq("tenant_id", tenant.id)
          .eq("role_key", checkKey)
          .maybeSingle();
        if (!checkRole) {
          return jsonError(`Role '${checkKey}' is not managed within your authority.`, 403);
        }
        const { data: rolePerms } = await supabase
          .from("iam_role_permissions")
          .select("permission_key")
          .eq("role_id", checkRole.id);
        const roleAuth = canActorAssignRole({
          actorIsOwner: false,
          actorPermissions: granted,
          targetRoleKey: checkKey,
          targetRolePermissions: (rolePerms ?? []).map((p) => p.permission_key),
        });
        if (!roleAuth.allowed) {
          return jsonError(roleAuth.reason ?? "Forbidden.", 403);
        }
      }
    }

    const patch: Record<string, unknown> = {};
    if (input.roleKey) patch.role_key = input.roleKey;
    if (input.status) patch.status = input.status;
    if (input.department !== undefined) patch.department = input.department;
    if (input.warehouseId !== undefined) patch.warehouse_id = input.warehouseId;

    const isRevokingAccess =
      input.status === "suspended" || input.status === "revoked";
    if (isRevokingAccess) {
      patch.session_revoked_before = new Date().toISOString();
    }

    const { error: updErr } = await supabase
      .from("tenant_members")
      .update(patch)
      .eq("id", target.id)
      .eq("tenant_id", tenant.id);

    if (updErr) return jsonError(updErr.message, 500);

    // P2-2: Terminate global Supabase Auth sessions only if user has no other active/owned tenant
    let sessionRevocation: Record<string, unknown> | null = null;
    if (isRevokingAccess) {
      const admin = createSupabaseAdminClient();
      if (admin) {
        const [{ count: otherActive }, { count: otherOwned }] = await Promise.all([
          admin
            .from("tenant_members")
            .select("id", { count: "exact", head: true })
            .eq("user_id", target.user_id)
            .neq("tenant_id", tenant.id)
            .eq("status", "active"),
          admin
            .from("tenants")
            .select("id", { count: "exact", head: true })
            .eq("owner_user_id", target.user_id)
            .neq("id", tenant.id),
        ]);

        if ((otherActive ?? 0) === 0 && (otherOwned ?? 0) === 0) {
          const { data: revData, error: revErr } = await admin.rpc(
            "revoke_user_auth_sessions",
            { p_user_id: target.user_id }
          );
          sessionRevocation = revErr
            ? { globalRevoked: false, reason: revErr.message }
            : { globalRevoked: Boolean((revData as { ok?: boolean } | null)?.ok), detail: revData };
        } else {
          sessionRevocation = {
            globalRevoked: false,
            reason: "tenant_watermark_only_user_has_other_active_workspaces",
          };
        }
      } else {
        sessionRevocation = {
          globalRevoked: false,
          reason: "service_role_unavailable",
        };
      }
    }

    // Keep linked employee record's rbac_role_key synchronized
    if (input.roleKey) {
      await supabase
        .from("employees")
        .update({ rbac_role_key: input.roleKey })
        .eq("tenant_id", tenant.id)
        .eq("user_id", target.user_id);
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      targetUserId: target.user_id,
      eventType: input.status ? `member.${input.status}` : "member.updated",
      summary: `Updated member ${target.user_id} (${Object.keys(patch).join(", ")})`,
      metadata: {
        memberId: target.id,
        previousRole: target.role_key,
        previousStatus: target.status,
        patch,
        ...(sessionRevocation ? { sessionRevocation } : {}),
      },
    });

    return NextResponse.json({ updated: true, sessionRevocation });
  }

  if (input.action === "create_role") {
    if (!canAccessIamSection(isOwner, granted, "settings.roles.manage")) {
      return jsonError("Missing `settings.roles.manage` permission.", 403);
    }
    if (input.roleKey === "owner") {
      return jsonError("Cannot create another 'owner' role key.", 400);
    }

    if (input.permissions.some((p) => isWildcardPermission(p))) {
      return jsonError(
        "Wildcard permissions ('*', 'all:*', 'mod.*') cannot be assigned to custom roles.",
        403
      );
    }

    const sanitizedPerms = input.permissions.filter((p) => ALLOWED_PERM_SET.has(p));
    const grantCheck = canActorGrantPermissions({
      actorIsOwner: isOwner,
      actorPermissions: granted,
      requestedPermissions: sanitizedPerms,
    });
    if (!grantCheck.allowed) {
      return jsonError(grantCheck.reason ?? "Permission escalation blocked.", 403);
    }

    const { data: role, error: roleErr } = await supabase
      .from("iam_roles")
      .insert({
        tenant_id: tenant.id,
        role_key: input.roleKey,
        name: input.name,
        description: input.description,
        is_system: false,
        is_protected: false,
      })
      .select("*")
      .single();

    if (roleErr || !role) {
      return jsonError(
        roleErr?.code === "23505"
          ? `Role key '${input.roleKey}' already exists.`
          : roleErr?.message ?? "Could not create custom role.",
        roleErr?.code === "23505" ? 409 : 500
      );
    }

    if (sanitizedPerms.length > 0) {
      await supabase.from("iam_role_permissions").insert(
        sanitizedPerms.map((permissionKey) => ({
          tenant_id: tenant.id,
          role_id: role.id,
          permission_key: permissionKey,
        }))
      );
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "role.created",
      summary: `Created custom role "${input.name}" (${input.roleKey})`,
      metadata: { roleId: role.id, permissionsCount: sanitizedPerms.length },
    });

    return NextResponse.json({ role });
  }

  if (input.action === "update_role") {
    if (!canAccessIamSection(isOwner, granted, "settings.roles.manage")) {
      return jsonError("Missing `settings.roles.manage` permission.", 403);
    }

    const { data: role } = await supabase
      .from("iam_roles")
      .select("*")
      .eq("id", input.roleId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    if (!role) return jsonError("Role not found.", 404);
    if (role.is_protected) {
      return jsonError("The Owner role is protected and cannot be modified.", 403);
    }
    if (!isOwner && role.is_system) {
      return jsonError("Only the workspace Owner can modify default system roles.", 403);
    }

    if (input.permissions.some((p) => isWildcardPermission(p))) {
      return jsonError(
        "Wildcard permissions ('*', 'all:*', 'mod.*') cannot be assigned via role editor.",
        403
      );
    }

    const sanitizedPerms = input.permissions.filter((p) => ALLOWED_PERM_SET.has(p));
    const grantCheck = canActorGrantPermissions({
      actorIsOwner: isOwner,
      actorPermissions: granted,
      requestedPermissions: sanitizedPerms,
    });
    if (!grantCheck.allowed) {
      return jsonError(grantCheck.reason ?? "Permission escalation blocked.", 403);
    }

    await supabase
      .from("iam_roles")
      .update({ name: input.name, description: input.description })
      .eq("id", role.id);

    await supabase
      .from("iam_role_permissions")
      .delete()
      .eq("role_id", role.id);

    if (sanitizedPerms.length > 0) {
      await supabase.from("iam_role_permissions").insert(
        sanitizedPerms.map((permissionKey) => ({
          tenant_id: tenant.id,
          role_id: role.id,
          permission_key: permissionKey,
        }))
      );
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "role.updated",
      summary: `Updated role "${input.name}" (${sanitizedPerms.length} permissions)`,
      metadata: { roleId: role.id, roleKey: role.role_key },
    });

    return NextResponse.json({ updated: true });
  }

  if (input.action === "duplicate_role") {
    if (!canAccessIamSection(isOwner, granted, "settings.roles.manage")) {
      return jsonError("Missing `settings.roles.manage` permission.", 403);
    }

    const { data: source } = await supabase
      .from("iam_roles")
      .select("*")
      .eq("id", input.sourceRoleId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!source) return jsonError("Source role not found.", 404);

    const { data: sourcePerms } = await supabase
      .from("iam_role_permissions")
      .select("permission_key")
      .eq("role_id", source.id);

    const { data: newRole, error: dupErr } = await supabase
      .from("iam_roles")
      .insert({
        tenant_id: tenant.id,
        role_key: input.newRoleKey,
        name: input.newName,
        description: `Copied from ${source.name}`,
        is_system: false,
        is_protected: false,
      })
      .select("*")
      .single();

    if (dupErr || !newRole) return jsonError("Could not duplicate role.", 409);

    const validPerms = (sourcePerms ?? [])
      .map((p) => p.permission_key)
      .filter((p) => !isWildcardPermission(p) && ALLOWED_PERM_SET.has(p));

    const grantCheck = canActorGrantPermissions({
      actorIsOwner: isOwner,
      actorPermissions: granted,
      requestedPermissions: validPerms,
    });
    if (!grantCheck.allowed) {
      return jsonError(
        grantCheck.reason ?? "Cannot duplicate a role exceeding your authority.",
        403
      );
    }

    if (validPerms.length > 0) {
      await supabase.from("iam_role_permissions").insert(
        validPerms.map((permissionKey) => ({
          tenant_id: tenant.id,
          role_id: newRole.id,
          permission_key: permissionKey,
        }))
      );
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "role.duplicated",
      summary: `Duplicated ${source.name} as ${input.newName}`,
    });

    return NextResponse.json({ role: newRole });
  }

  if (input.action === "delete_role") {
    if (!canAccessIamSection(isOwner, granted, "settings.roles.manage")) {
      return jsonError("Missing `settings.roles.manage` permission.", 403);
    }

    const { data: role } = await supabase
      .from("iam_roles")
      .select("*")
      .eq("id", input.roleId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!role) return jsonError("Role not found.", 404);
    if (role.is_protected || role.is_system) {
      return jsonError("System roles cannot be deleted.", 403);
    }

    const { count: assignedCount } = await supabase
      .from("tenant_members")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("role_key", role.role_key);

    if ((assignedCount ?? 0) > 0) {
      if (!input.reassignRoleKey || input.reassignRoleKey === "owner") {
        return jsonError(
          `Role has ${assignedCount} assigned user(s). Provide a non-owner reassignRoleKey before deleting.`,
          409
        );
      }
      if (!isOwner) {
        const { data: reassignRole } = await supabase
          .from("iam_roles")
          .select("id")
          .eq("tenant_id", tenant.id)
          .eq("role_key", input.reassignRoleKey)
          .maybeSingle();
        if (!reassignRole) {
          return jsonError("Target reassignment role not found.", 404);
        }
        const { data: reassignPerms } = await supabase
          .from("iam_role_permissions")
          .select("permission_key")
          .eq("role_id", reassignRole.id);
        const reassignAuth = canActorAssignRole({
          actorIsOwner: false,
          actorPermissions: granted,
          targetRoleKey: input.reassignRoleKey,
          targetRolePermissions: (reassignPerms ?? []).map((p) => p.permission_key),
        });
        if (!reassignAuth.allowed) {
          return jsonError(reassignAuth.reason ?? "Forbidden.", 403);
        }
      }
      await supabase
        .from("tenant_members")
        .update({ role_key: input.reassignRoleKey })
        .eq("tenant_id", tenant.id)
        .eq("role_key", role.role_key);
    }

    await supabase.from("iam_roles").delete().eq("id", role.id);

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "role.deleted",
      summary: `Deleted custom role "${role.name}" (${role.role_key})`,
      metadata: { reassignedTo: input.reassignRoleKey ?? null },
    });

    return NextResponse.json({ deleted: true });
  }

  if (input.action === "transfer_ownership") {
    if (!isOwner) {
      return jsonError("Only the current Workspace Owner can transfer ownership.", 403);
    }
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return jsonError(
        "Ownership transfer requires SUPABASE_SERVICE_ROLE_KEY configuration.",
        503
      );
    }
    const { data, error } = await admin.rpc("transfer_tenant_ownership", {
      p_tenant_id: tenant.id,
      p_actor_user_id: user.id,
      p_new_owner_user_id: input.newOwnerUserId,
    });
    if (error || !data?.ok) {
      return jsonError(
        (data as { error?: string } | null)?.error ?? error?.message ?? "Ownership transfer failed.",
        (data as { status?: number } | null)?.status ?? 400
      );
    }
    return NextResponse.json({ transferred: true });
  }

  if (input.action === "bulk_setup_from_prompt") {
    if (!canAccessIamSection(isOwner, granted, "settings.users.invite")) {
      return jsonError("Missing `settings.users.invite` permission.", 403);
    }

    const extracted = extractPeopleAndRolesFromPrompt(input.prompt);
    if (extracted.length === 0) {
      return jsonError(
        "No people and roles detected. Try: 'Ramesh manages HR and Suresh is an employee'",
        400
      );
    }

    await ensureDefaultIamRolesSeeded(supabase, tenant.id);
    const created: Array<{
      fullName: string;
      roleKey: string;
      department: string;
      email: string;
      inviteUrl?: string;
    }> = [];

    for (const member of extracted) {
      const empCode = generateDocNumber("EMP");
      const { data: empRow } = await supabase
        .from("employees")
        .insert({
          tenant_id: tenant.id,
          employee_code: empCode,
          full_name: member.fullName,
          email: member.email,
          department: member.department,
          job_role: member.jobRole,
          rbac_role_key: member.roleKey,
          status: "active",
        })
        .select("id")
        .single();

      let inviteUrl: string | undefined;
      if (member.email && empRow?.id) {
        const { rawToken, tokenHash, expiresAtIso } = generateInvitationToken(7);
        const { error: invErr } = await supabase.from("tenant_invitations").insert({
          tenant_id: tenant.id,
          email: member.email,
          role_key: member.roleKey,
          department: member.department,
          employee_id: empRow.id,
          token_hash: tokenHash,
          status: "pending",
          invited_by: user.id,
          expires_at: expiresAtIso,
        });
        if (!invErr) {
          inviteUrl = `${appOrigin}/invite/${encodeURIComponent(rawToken)}`;
          await sendEmployeeInvitationEmail({
            toEmail: member.email,
            companyName: tenant.name,
            roleName: member.jobRole,
            inviterName: String(user.user_metadata?.full_name || user.email || "An administrator"),
            inviteUrl,
            expiresAtIso,
          });
        }
      }

      created.push({
        fullName: member.fullName,
        roleKey: member.roleKey,
        department: member.department,
        email: member.email,
        inviteUrl,
      });
    }

    await logIamEvent(supabase, {
      tenantId: tenant.id,
      actorUserId: user.id,
      eventType: "staff.bulk_prompt_created",
      summary: `Auto-created ${created.length} staff record(s) from plain-text prompt`,
      metadata: { count: created.length, roles: created.map((c) => c.roleKey) },
    });

    return NextResponse.json({ created });
  }

  return jsonError("Unsupported IAM action.", 400);
}
