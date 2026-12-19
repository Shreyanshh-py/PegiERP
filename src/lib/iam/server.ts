import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  DEFAULT_IAM_ROLES,
  hasGranularPermission,
} from "@/lib/iam/permissions";

/**
 * Ensures the 13 default system IAM roles and their permissions exist for a tenant.
 * Safe and idempotent — preserves any customized permissions already stored.
 */
export async function ensureDefaultIamRolesSeeded(
  supabase: SupabaseClient,
  tenantId: string
): Promise<void> {
  const { data: existingRoles } = await supabase
    .from("iam_roles")
    .select("id, role_key")
    .eq("tenant_id", tenantId);

  const existingKeys = new Set((existingRoles ?? []).map((r) => r.role_key));
  const missing = DEFAULT_IAM_ROLES.filter((r) => !existingKeys.has(r.key));
  if (missing.length === 0) return;

  for (const role of missing) {
    const { data: insertedRole, error: roleErr } = await supabase
      .from("iam_roles")
      .insert({
        tenant_id: tenantId,
        role_key: role.key,
        name: role.name,
        description: role.description,
        is_system: role.isSystem,
        is_protected: role.isProtected,
      })
      .select("id")
      .single();

    if (roleErr || !insertedRole) continue;

    if (role.permissions.length > 0) {
      await supabase.from("iam_role_permissions").insert(
        role.permissions.map((permissionKey) => ({
          tenant_id: tenantId,
          role_id: insertedRole.id,
          permission_key: permissionKey,
        }))
      );
    }
  }
}

export async function getMemberGranularPermissions(
  supabase: SupabaseClient,
  tenantId: string,
  roleKey: string,
  isOwner: boolean
): Promise<string[]> {
  if (isOwner || roleKey === "owner") return ["*"];

  const { data: role } = await supabase
    .from("iam_roles")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("role_key", roleKey)
    .maybeSingle();

  if (!role) return [];

  const { data: perms } = await supabase
    .from("iam_role_permissions")
    .select("permission_key")
    .eq("role_id", role.id);

  return (perms ?? []).map((p) => p.permission_key);
}

export function canAccessIamSection(
  isOwner: boolean,
  grantedPermissions: readonly string[],
  requiredKey: "settings.users.read" | "settings.users.invite" | "settings.roles.manage" | "settings.audit.read"
): boolean {
  if (isOwner) return true;
  if (hasGranularPermission(grantedPermissions, requiredKey)) return true;
  if (
    requiredKey === "settings.users.read" &&
    (hasGranularPermission(grantedPermissions, "settings.users.invite") ||
      hasGranularPermission(grantedPermissions, "settings.roles.manage"))
  ) {
    return true;
  }
  return false;
}

export async function logIamEvent(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    actorUserId: string;
    targetUserId?: string | null;
    eventType: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  // Prefer trusted server-side admin client for tamper-resistant audit inserts
  const writer = createSupabaseAdminClient() ?? supabase;
  await writer.from("iam_access_logs").insert({
    tenant_id: params.tenantId,
    actor_user_id: params.actorUserId,
    target_user_id: params.targetUserId ?? null,
    event_type: params.eventType,
    summary: params.summary,
    metadata: params.metadata ?? {},
  });
}
