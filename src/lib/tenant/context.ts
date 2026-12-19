import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { hasSupabaseConfig } from "@/lib/env";
import { isTrialExpired } from "@/lib/billing/plan-limits";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  hasModulePermission,
  type ModuleAction,
} from "@/lib/tenant/permissions";
import {
  hasGranularPermission,
  hasLegacyModuleAccessViaGranular,
} from "@/lib/iam/permissions";
import { getMemberGranularPermissions } from "@/lib/iam/server";
import {
  validateErpConfig,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";

export interface TenantRow {
  id: string;
  owner_user_id: string;
  name: string;
  slug: string;
  industry: string;
  currency: string;
  logo_url: string | null;
  brand_primary: string;
  brand_secondary: string;
  plan_tier: string;
  trial_ends_at: string;
  status: string;
  departments: string[];
  employee_count: number;
  branch_count: number;
}

export interface ResolvedTenantContext {
  supabase: SupabaseClient;
  user: User;
  tenant: TenantRow;
  config: ErpConfig;
  roleKey: string;
  iamPermissions: string[];
  hasIamRoleRow: boolean;
  departmentScope: string;
  warehouseScope: string | null;
  trialDaysLeft: number | null;
  trialExpired: boolean;
}

export type TenantResolutionResult =
  | { ok: true; context: ResolvedTenantContext }
  | { ok: false; status: number; error: string };

export async function resolveTenantContext(
  slug: string
): Promise<TenantResolutionResult> {
  if (!hasSupabaseConfig()) {
    return {
      ok: false,
      status: 503,
      error: "Supabase credentials are not configured.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      status: 500,
      error: "Supabase client unavailable.",
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required.",
    };
  }

  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .select(
      "id, owner_user_id, name, slug, industry, currency, logo_url, brand_primary, brand_secondary, plan_tier, trial_ends_at, status, departments, employee_count, branch_count"
    )
    .eq("slug", slug)
    .maybeSingle();

  if (tenantError) {
    return {
      ok: false,
      status: 500,
      error: tenantError.message,
    };
  }

  if (!tenant) {
    return {
      ok: false,
      status: 404,
      error: "Workspace not found or access denied.",
    };
  }

  const { data: configRows, error: configError } = await supabase
    .from("erp_configs")
    .select("config, status, version")
    .eq("tenant_id", tenant.id)
    .order("version", { ascending: false })
    .limit(5);

  if (configError || !configRows || configRows.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "No active ERP configuration found for this workspace.",
    };
  }

  const activeRow =
    configRows.find((r) => r.status === "approved") ?? configRows[0];
  const validated = validateErpConfig(activeRow.config);
  if (!validated.valid || !validated.config) {
    return {
      ok: false,
      status: 500,
      error: "Stored ERP configuration failed schema validation.",
    };
  }

  let roleKey = tenant.owner_user_id === user.id ? "owner" : "staff";
  let departmentScope = "";
  let warehouseScope: string | null = null;
  if (tenant.owner_user_id !== user.id) {
    const { data: member } = await supabase
      .from("tenant_members")
      .select("role_key, status, department, warehouse_id, session_revoked_before")
      .eq("tenant_id", tenant.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!member || member.status !== "active") {
      return {
        ok: false,
        status: 403,
        error: "Membership is inactive or missing.",
      };
    }

    if (member.session_revoked_before && user.last_sign_in_at) {
      const revokedMs = new Date(member.session_revoked_before).getTime();
      const signInMs = new Date(user.last_sign_in_at).getTime();
      if (Number.isFinite(revokedMs) && Number.isFinite(signInMs) && signInMs < revokedMs) {
        return {
          ok: false,
          status: 401,
          error: "Your session was revoked. Please sign in again.",
        };
      }
    }

    roleKey = member.role_key;
    departmentScope = String(member.department ?? "").trim();
    warehouseScope = member.warehouse_id ? String(member.warehouse_id) : null;
  }

  const typedTenant = tenant as TenantRow;
  if (typedTenant.status === "suspended") {
    return {
      ok: false,
      status: 403,
      error: "This workspace is currently suspended. Contact support.",
    };
  }

  const trialMs = typedTenant.trial_ends_at
    ? new Date(typedTenant.trial_ends_at).getTime() - Date.now()
    : null;
  const trialDaysLeft =
    trialMs !== null ? Math.max(0, Math.ceil(trialMs / (1000 * 60 * 60 * 24))) : null;
  const trialExpired = isTrialExpired(
    typedTenant.plan_tier,
    typedTenant.trial_ends_at
  );

  const isOwner = tenant.owner_user_id === user.id;
  const iamPermissions = await getMemberGranularPermissions(
    supabase,
    tenant.id,
    roleKey,
    isOwner
  );
  const hasIamRoleRow = isOwner || iamPermissions.length > 0;

  return {
    ok: true,
    context: {
      supabase,
      user,
      tenant: typedTenant,
      config: validated.config,
      roleKey,
      iamPermissions,
      hasIamRoleRow,
      departmentScope,
      warehouseScope,
      trialDaysLeft,
      trialExpired,
    },
  };
}

export async function requireTenantModuleAccess(
  slug: string,
  moduleId: CoreModuleId | string,
  action: ModuleAction = "read"
): Promise<TenantResolutionResult> {
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return resolved;

  const { config, roleKey, iamPermissions, hasIamRoleRow, trialExpired } =
    resolved.context;

  if (trialExpired && (action === "write" || action === "approve")) {
    return {
      ok: false,
      status: 402,
      error:
        "Your 14-day free trial has expired. Upgrade your plan to continue creating or modifying records.",
    };
  }

  // Fallback warehouses -> inventory only when warehouses is not explicitly enabled as its own module
  const effectiveModuleId =
    moduleId === "warehouses" &&
    !config.modules.includes("warehouses") &&
    config.modules.includes("inventory")
      ? "inventory"
      : moduleId;

  const moduleEnabled = config.modules.includes(
    effectiveModuleId as CoreModuleId
  );

  if (!moduleEnabled) {
    return {
      ok: false,
      status: 403,
      error: `Module '${moduleId}' is not enabled in this workspace.`,
    };
  }

  const allowed =
    roleKey === "owner" ||
    (hasIamRoleRow
      ? hasLegacyModuleAccessViaGranular(iamPermissions, effectiveModuleId, action)
      : hasModulePermission(config, roleKey, effectiveModuleId, action));

  if (!allowed) {
    return {
      ok: false,
      status: 403,
      error: `Role '${roleKey}' does not have '${action}' access to '${moduleId}'.`,
    };
  }

  return resolved;
}

/**
 * Checks an exact granular permission key (`module.resource.action`) when the tenant
 * uses relational IAM roles, falling back cleanly to legacy ErpConfig module:action.
 */
export function hasContextPermission(
  ctx: ResolvedTenantContext,
  permissionKey: string,
  legacyModule: CoreModuleId | string,
  legacyAction: ModuleAction
): boolean {
  if (ctx.roleKey === "owner") return true;
  if (ctx.hasIamRoleRow) {
    return hasGranularPermission(ctx.iamPermissions, permissionKey);
  }
  return hasModulePermission(ctx.config, ctx.roleKey, legacyModule, legacyAction);
}
