import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppNav } from "@/components/layout/app-nav";
import {
  WorkspaceList,
  type TenantWorkspaceSummary,
} from "@/components/dashboard/workspace-list";
import { DashboardAiAssistant } from "@/components/dashboard/dashboard-ai-assistant";
import { getCurrentAuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasLegacyModuleAccessViaGranular } from "@/lib/iam/permissions";
import { getVisibleModules } from "@/lib/tenant/permissions";
import { validateErpConfig } from "@/lib/validation/erp-config";

async function DashboardContent() {
  await connection();
  const { configured, user } = await getCurrentAuthUser();

  if (!configured) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <AppNav active="dashboard" canCreateErp={true} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
          <WorkspaceList
            supabaseConfigured={false}
            persistedWorkspaces={[]}
          />
        </main>
      </div>
    );
  }

  if (!user) {
    redirect("/login?next=/dashboard");
  }

  const supabase = await createSupabaseServerClient();
  const workspaces: TenantWorkspaceSummary[] = [];

  if (supabase) {
    const [{ data: tenants }, { data: memberships }] = await Promise.all([
      supabase
        .from("tenants")
        .select(
          "id, owner_user_id, name, slug, industry, employee_count, plan_tier, status, trial_ends_at, erp_configs(config, status, version)"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("tenant_members")
        .select("tenant_id, role_key, status")
        .eq("user_id", user.id)
        .eq("status", "active"),
    ]);

    const memberByTenant = new Map(
      (memberships ?? []).map((m) => [m.tenant_id, m.role_key])
    );

    if (tenants) {
      const tenantIds = tenants.map((t) => t.id);
      const { data: iamRoles } =
        tenantIds.length > 0
          ? await supabase
              .from("iam_roles")
              .select("id, tenant_id, role_key")
              .in("tenant_id", tenantIds)
          : { data: [] };

      const roleIds = (iamRoles ?? []).map((r) => r.id);
      const { data: iamPerms } =
        roleIds.length > 0
          ? await supabase
              .from("iam_role_permissions")
              .select("role_id, permission_key")
              .in("role_id", roleIds)
          : { data: [] };

      const permsByRoleId = new Map<string, string[]>();
      for (const p of iamPerms ?? []) {
        const list = permsByRoleId.get(p.role_id) ?? [];
        list.push(p.permission_key);
        permsByRoleId.set(p.role_id, list);
      }

      for (const t of tenants) {
        const isOwner = t.owner_user_id === user.id;
        const roleKey = isOwner
          ? "owner"
          : memberByTenant.get(t.id) ?? "employee";

        const configs = Array.isArray(t.erp_configs)
          ? [...t.erp_configs].sort(
              (a, b) => Number(b.version ?? 0) - Number(a.version ?? 0)
            )
          : [];
        const activeCfg =
          configs.find((c) => c.status === "approved") ?? configs[0];

        const rawModules =
          activeCfg?.config &&
          typeof activeCfg.config === "object" &&
          Array.isArray((activeCfg.config as { modules?: unknown }).modules)
            ? (activeCfg.config as { modules: string[] }).modules
            : [];

        let visibleMods = rawModules;
        if (!isOwner) {
          const matchingIamRole = (iamRoles ?? []).find(
            (r) => r.tenant_id === t.id && r.role_key === roleKey
          );
          if (matchingIamRole) {
            const granted = permsByRoleId.get(matchingIamRole.id) ?? [];
            visibleMods = rawModules.filter((mod) =>
              hasLegacyModuleAccessViaGranular(granted, mod, "read")
            );
          } else {
            const validated = validateErpConfig(activeCfg?.config);
            if (validated.valid && validated.config) {
              visibleMods = getVisibleModules(validated.config, roleKey);
            } else {
              visibleMods = rawModules.includes("dashboard") ? ["dashboard"] : [];
            }
          }
        }

        workspaces.push({
          id: t.id,
          name: t.name,
          slug: t.slug,
          industry: t.industry,
          employeeCount: t.employee_count,
          planTier: t.plan_tier,
          status: t.status,
          trialEndsAt: t.trial_ends_at,
          modules: visibleMods,
          isOwner,
          roleKey,
        });
      }
    }
  }

  const ownsAnyWorkspace = workspaces.some((w) => w.isOwner);
  const canCreateErp = ownsAnyWorkspace || workspaces.length === 0;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppNav active="dashboard" canCreateErp={canCreateErp} />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8"
      >
        <div className="mb-8">
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            ERP Workspaces
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Open your assigned business workspaces and authorized modules.
          </p>
        </div>
        <WorkspaceList
          supabaseConfigured={true}
          persistedWorkspaces={workspaces}
        />
        {canCreateErp && (
          <DashboardAiAssistant workspaces={workspaces.filter((w) => w.isOwner)} />
        )}
      </main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col bg-background">
          <div className="h-16 border-b border-border bg-background" />
          <div className="mx-auto w-full max-w-7xl p-8">
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="h-56 animate-pulse rounded-2xl border border-border bg-muted" />
              <div className="h-56 animate-pulse rounded-2xl border border-border bg-muted" />
            </div>
          </div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
