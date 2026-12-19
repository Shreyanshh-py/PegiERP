import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Determines whether an authenticated user may create a new ERP workspace.
 * - Fresh signup (0 owned, 0 memberships): allowed to create their first ERP.
 * - Existing business Owner (>= 1 owned tenant): allowed to create additional ERPs.
 * - Invited Employee / non-owner member (0 owned, >= 1 active membership): blocked.
 */
export async function canUserCreateErpWorkspace(
  supabase: SupabaseClient,
  userId: string
): Promise<{ allowed: boolean; ownedCount: number; memberCount: number }> {
  const [{ count: ownedCount }, { count: memberCount }] = await Promise.all([
    supabase
      .from("tenants")
      .select("id", { count: "exact", head: true })
      .eq("owner_user_id", userId),
    supabase
      .from("tenant_members")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "active"),
  ]);

  const owned = ownedCount ?? 0;
  const member = memberCount ?? 0;
  const allowed = owned > 0 || member === 0;
  return { allowed, ownedCount: owned, memberCount: member };
}
