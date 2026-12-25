"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutGrid, Menu, Sparkles, X } from "lucide-react";
import {
  CORE_MODULE_IDS,
  MODULE_METADATA,
  RESTAURANT_MODULE_IDS,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";
import {
  getVisibleModules,
  hasModulePermission,
  type ModuleAction,
} from "@/lib/tenant/permissions";
import { hasLegacyModuleAccessViaGranular } from "@/lib/iam/permissions";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { AiCustomizerPanel } from "@/components/erp/ai-customizer-panel";
import { SaasAdminView } from "@/modules/saas/saas-admin-view";
import { UsersAccessView } from "@/modules/iam/users-access-view";
import { UniversalAiDrawer } from "@/components/erp/universal-ai-drawer";
import { WorkspaceWalkthrough } from "@/components/erp/workspace-walkthrough";
import { DashboardView } from "@/modules/dashboard/dashboard-view";
import { InventoryView } from "@/modules/inventory/inventory-view";
import { EmployeesView } from "@/modules/employees/employees-view";
import { CustomersView } from "@/modules/customers/customers-view";
import { SalesView } from "@/modules/sales/sales-view";
import { PurchasesView } from "@/modules/purchases/purchases-view";
import { ReportsView } from "@/modules/reports/reports-view";
import { AccountingView } from "@/modules/accounting/accounting-view";
import { ProductionView } from "@/modules/production/production-view";
import { ProjectsView } from "@/modules/projects/projects-view";
import { PosView } from "@/modules/pos/pos-view";
import { DocumentsView } from "@/modules/documents/documents-view";
import { RestaurantDashboardView } from "@/modules/restaurant/restaurant-dashboard-view";
import { RestaurantTablesView } from "@/modules/restaurant/restaurant-tables-view";
import { RestaurantMenuView } from "@/modules/restaurant/restaurant-menu-view";
import { RestaurantQrView } from "@/modules/restaurant/restaurant-qr-view";
import { RestaurantOrdersView } from "@/modules/restaurant/restaurant-orders-view";
import { RestaurantPosView } from "@/modules/restaurant/restaurant-pos-view";
import { RestaurantKdsView } from "@/modules/restaurant/restaurant-kds-view";
import { RestaurantBillingView } from "@/modules/restaurant/restaurant-billing-view";
import { RestaurantReportsView } from "@/modules/restaurant/restaurant-reports-view";
import { CustomEntityView } from "@/modules/custom/custom-entity-view";
import { cn } from "@/lib/utils";

interface ErpWorkspaceShellProps {
  slug: string;
  config: ErpConfig;
  roleKey: string;
  iamPermissions?: string[];
  hasIamRoleRow?: boolean;
  planTier: string;
  trialDaysLeft: number | null;
}

export function ErpWorkspaceShell({
  slug,
  config: initialConfig,
  roleKey,
  iamPermissions = [],
  hasIamRoleRow = false,
  planTier,
  trialDaysLeft,
}: ErpWorkspaceShellProps) {
  const router = useRouter();
  const [liveConfig, setLiveConfig] = useState<ErpConfig>(initialConfig);
  const config = liveConfig;

  const isOwner = roleKey === "owner";

  const canDo = (modId: CoreModuleId | string, action: ModuleAction = "read") => {
    if (isOwner) return true;
    if (hasIamRoleRow) {
      return hasLegacyModuleAccessViaGranular(iamPermissions, modId, action);
    }
    return hasModulePermission(config, roleKey, modId, action);
  };

  const canExact = (permKey: string, modId: CoreModuleId | string, action: ModuleAction) => {
    if (isOwner) return true;
    if (hasIamRoleRow) {
      return (
        iamPermissions.includes("*") ||
        iamPermissions.includes("all:*") ||
        iamPermissions.includes(permKey)
      );
    }
    return hasModulePermission(config, roleKey, modId, action);
  };

  const visibleModules = useMemo(() => {
    if (isOwner) return config.modules;
    if (hasIamRoleRow) {
      return config.modules.filter((modId) =>
        hasLegacyModuleAccessViaGranular(iamPermissions, modId, "read")
      );
    }
    return getVisibleModules(config, roleKey);
  }, [config, hasIamRoleRow, iamPermissions, isOwner, roleKey]);

  const defaultTab =
    config.business.category === "restaurant" &&
    visibleModules.includes("restaurant_dashboard")
      ? "restaurant_dashboard"
      : visibleModules[0] ?? "dashboard";
  const [activeTab, setActiveTab] = useState<string>(defaultTab);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [tourReplayTick, setTourReplayTick] = useState(0);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingWorkspace, setDeletingWorkspace] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activatingAccounting, setActivatingAccounting] = useState(false);
  const [appsDrawerOpen, setAppsDrawerOpen] = useState(false);
  const [togglingModule, setTogglingModule] = useState<string | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);

  useEffect(() => {
    if (!isOwner) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setAiDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOwner]);

  async function handleToggleModule(modId: CoreModuleId, enable: boolean) {
    setTogglingModule(modId);
    try {
      const res = await fetch(`/api/w/${slug}/customize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_module",
          moduleId: modId,
          enabled: enable,
        }),
      });
      const json = await res.json();
      if (res.ok && json.config) {
        setLiveConfig(json.config as ErpConfig);
        if (enable) setActiveTab(modId);
        router.refresh();
      }
    } finally {
      setTogglingModule(null);
    }
  }

  async function handleActivateAccounting() {
    setActivatingAccounting(true);
    try {
      const res = await fetch(`/api/w/${slug}/accounting`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "activate_module" }),
      });
      if (res.ok) {
        setLiveConfig((prev) =>
          prev.modules.includes("accounting")
            ? prev
            : { ...prev, modules: ["dashboard", "accounting", ...prev.modules.filter((m) => m !== "dashboard")] }
        );
        setActiveTab("accounting");
        router.refresh();
      }
    } finally {
      setActivatingAccounting(false);
    }
  }

  async function handleDeleteWorkspace() {
    setDeleteError(null);
    setDeletingWorkspace(true);
    try {
      const res = await fetch(`/api/erp/tenants/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setDeleteError(json.error ?? "Unable to delete workspace.");
        setDeletingWorkspace(false);
        return;
      }
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(`pegierp:preview:${slug}`);
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setDeleteError("Network error while deleting workspace.");
      setDeletingWorkspace(false);
    }
  }

  const resolvedTab =
    (activeTab === "ai-assistant" && isOwner) ||
    (activeTab === "users-access" && isOwner) ||
    (activeTab === "saas-admin" && isOwner) ||
    activeTab.startsWith("custom:") ||
    visibleModules.includes(activeTab as CoreModuleId)
      ? activeTab
      : defaultTab;

  const tenantStyle = {
    "--tenant-primary": config.branding.primaryColor,
    "--tenant-accent": config.branding.secondaryColor,
  } as CSSProperties;

  const roleLabel =
    config.roles.find((r) => r.key === roleKey)?.label ??
    roleKey
      .split("_")
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
      .join(" ");

  function handleJumpToAlerts() {
    setActiveTab("dashboard");
    window.setTimeout(() => {
      document
        .querySelector('[data-tour="dashboard-alerts"]')
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  }

  function renderActiveView() {
    if (resolvedTab === "users-access" && isOwner) {
      return <UsersAccessView slug={slug} />;
    }

    if (resolvedTab === "saas-admin" && isOwner) {
      return (
        <SaasAdminView
          slug={slug}
          onPlanUpdated={() => router.refresh()}
        />
      );
    }

    if (resolvedTab === "ai-assistant" && isOwner) {
      return (
        <AiCustomizerPanel
          slug={slug}
          companyName={config.business.name}
          onConfigUpdated={(next) => {
            setLiveConfig(next);
            router.refresh();
          }}
        />
      );
    }

    if (resolvedTab.startsWith("custom:")) {
      const entitySlug = resolvedTab.slice("custom:".length);
      const entity = config.customEntities.find((e) => e.slug === entitySlug);
      return (
        <CustomEntityView
          slug={slug}
          entity={entity}
          canWrite={canDo("dashboard", "write")}
        />
      );
    }

    switch (resolvedTab as CoreModuleId) {
      case "dashboard":
        return (
          <DashboardView
            slug={slug}
            currency={config.business.currency}
            onNotificationChange={setUnreadCount}
            onNavigateModule={(moduleId) => {
              if (
                (moduleId === "ai-assistant" && isOwner) ||
                visibleModules.includes(moduleId as CoreModuleId)
              ) {
                setActiveTab(moduleId);
              }
            }}
          />
        );
      case "inventory":
        return (
          <InventoryView
            slug={slug}
            config={config}
            canWrite={canExact("inventory.products.create", "inventory", "write")}
            mode="inventory"
          />
        );
      case "warehouses":
        return (
          <InventoryView
            slug={slug}
            config={config}
            canWrite={canExact("warehouses.locations.manage", "warehouses", "write")}
            mode="warehouses"
          />
        );
      case "employees":
        return (
          <EmployeesView
            slug={slug}
            config={config}
            canWrite={canExact("employees.records.create", "employees", "write")}
            canApprove={canExact("employees.leaves.approve", "employees", "approve")}
          />
        );
      case "customers":
        return (
          <CustomersView
            slug={slug}
            config={config}
            canWrite={canDo("customers", "write")}
          />
        );
      case "sales":
        return (
          <SalesView
            slug={slug}
            config={config}
            canWrite={canDo("sales", "write")}
            canApprove={canDo("sales", "approve")}
          />
        );
      case "purchases":
        return (
          <PurchasesView
            slug={slug}
            config={config}
            canWrite={canDo("purchases", "write")}
            canApprove={canDo("purchases", "approve")}
          />
        );
      case "reports":
        return (
          <ReportsView
            slug={slug}
            config={config}
            canExport={canExact("reports.analytics.export", "reports", "export")}
          />
        );
      case "accounting":
        return (
          <AccountingView
            slug={slug}
            config={config}
            canWrite={canDo("accounting", "write")}
            canApprove={canDo("accounting", "approve")}
          />
        );
      case "production":
        return (
          <ProductionView
            slug={slug}
            config={config}
            canWrite={canDo("production", "write")}
            canApprove={canDo("production", "approve")}
          />
        );
      case "projects":
        return (
          <ProjectsView
            slug={slug}
            config={config}
            canWrite={canDo("projects", "write")}
          />
        );
      case "pos":
        if (config.business.category === "restaurant") {
          return (
            <RestaurantPosView
              slug={slug}
              mode="counter"
              currency={config.business.currency}
              canCreate={canExact("restaurant_orders.orders.create", "restaurant_orders", "write")}
              canCollect={canExact("restaurant_billing.payments.collect", "restaurant_billing", "approve")}
              canCreateInvoice={canExact("restaurant_billing.bills.create", "restaurant_billing", "write")}
              canMarkServed={canExact("restaurant_orders.orders.update", "restaurant_orders", "write")}
            />
          );
        }
        return (
          <PosView
            slug={slug}
            config={config}
            canWrite={canDo("pos", "write")}
          />
        );
      case "documents":
        return (
          <DocumentsView
            slug={slug}
            config={config}
            canWrite={canDo("documents", "write")}
          />
        );
      case "restaurant_dashboard":
        return (
          <RestaurantDashboardView
            slug={slug}
            currency={config.business.currency}
            onNavigateModule={(moduleId) => {
              if (visibleModules.includes(moduleId as CoreModuleId)) {
                setActiveTab(moduleId);
              }
            }}
          />
        );
      case "restaurant_tables":
        return (
          <RestaurantTablesView
            slug={slug}
            currency={config.business.currency}
            canWrite={canExact("restaurant_tables.tables.manage", "restaurant_tables", "write")}
          />
        );
      case "restaurant_menu":
        return (
          <RestaurantMenuView
            slug={slug}
            currency={config.business.currency}
            canWrite={canExact("restaurant_menu.items.manage", "restaurant_menu", "write")}
          />
        );
      case "restaurant_qr":
        return (
          <RestaurantQrView
            slug={slug}
            canWrite={canExact("restaurant_qr.settings.manage", "restaurant_qr", "write")}
          />
        );
      case "restaurant_orders":
        return (
          <RestaurantOrdersView
            slug={slug}
            currency={config.business.currency}
            canCreate={canExact("restaurant_orders.orders.create", "restaurant_orders", "write")}
            canUpdate={canExact("restaurant_orders.orders.update", "restaurant_orders", "write")}
            canCancel={canExact("restaurant_orders.orders.cancel", "restaurant_orders", "write")}
            canCollectPayment={canExact("restaurant_billing.payments.collect", "restaurant_billing", "approve")}
            canCreateInvoice={canExact("restaurant_billing.bills.create", "restaurant_billing", "write")}
          />
        );
      case "restaurant_kitchen":
        return (
          <RestaurantKdsView
            slug={slug}
            canUpdate={canExact("restaurant_kitchen.kds.update", "restaurant_kitchen", "write")}
          />
        );
      case "restaurant_billing":
        return (
          <RestaurantBillingView
            slug={slug}
            currency={config.business.currency}
            canCreateInvoice={canExact("restaurant_billing.bills.create", "restaurant_billing", "write")}
            canCollect={canExact("restaurant_billing.payments.collect", "restaurant_billing", "approve")}
            canRefund={canExact("restaurant_billing.payments.refund", "restaurant_billing", "approve")}
            canCancel={canExact("restaurant_orders.orders.cancel", "restaurant_orders", "write")}
          />
        );
      case "restaurant_reports":
        return (
          <RestaurantReportsView
            slug={slug}
            currency={config.business.currency}
            canExport={canExact("restaurant_reports.analytics.export", "restaurant_reports", "export")}
          />
        );
      default: {
        const modId = resolvedTab as CoreModuleId;
        const meta = MODULE_METADATA[modId];
        const matchingEntity = config.customEntities.find(
          (e) => e.slug === modId || e.slug.includes(modId)
        );
        return (
          <CustomEntityView
            slug={slug}
            entity={matchingEntity}
            fallbackModule={
              meta ? { id: modId, label: meta.label, description: meta.description } : undefined
            }
            canWrite={hasModulePermission(config, roleKey, modId, "write")}
          />
        );
      }
    }
  }

  return (
    <div style={tenantStyle} className="flex min-h-screen flex-col bg-background">
      <div
        className="h-0.5 w-full"
        style={{ backgroundColor: "var(--tenant-primary)" }}
      />
      <header className="flex min-h-16 items-center justify-between gap-3 border-b border-border bg-card px-4 py-2 sm:px-6">
        <div
          data-tour="workspace-brand"
          className="flex items-center gap-3 min-w-0 flex-1 rounded-lg py-0.5"
        >
          {config.branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={config.branding.logoUrl}
              alt={`${config.business.name} logo`}
              className="h-9 w-9 shrink-0 rounded-lg border border-border object-cover"
            />
          ) : (
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
              style={{ backgroundColor: "var(--tenant-primary)" }}
            >
              {config.business.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              {config.business.name}
            </p>
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {slug}.pegierp.com · {config.business.currency}
            </p>
          </div>
        </div>

        <div
          data-tour="workspace-actions"
          className="hidden items-center gap-2 rounded-lg py-0.5 md:flex"
        >
          {unreadCount !== null && unreadCount > 0 && (
            <button
              type="button"
              onClick={handleJumpToAlerts}
              title="View workflow alerts"
              className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-amber-500/20"
            >
              {unreadCount} alert{unreadCount === 1 ? "" : "s"}
            </button>
          )}
          {isOwner && (
            <span className="hidden rounded-full border border-border px-2.5 py-1 font-mono text-[11px] text-muted-foreground xl:inline-flex">
              {planTier === "trial" && trialDaysLeft !== null
                ? `14-day trial · ${trialDaysLeft}d left`
                : planTier}
            </span>
          )}
          <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-foreground">
            {roleLabel}
          </span>
          {isOwner && (
            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Ask AI
              <span className="hidden rounded bg-muted px-1 py-0.5 font-mono text-[10px] lg:inline">
                ⌘K
              </span>
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab("ai-assistant")}
              className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              Customizer
            </button>
          )}
          <button
            type="button"
            onClick={() => setTourReplayTick((t) => t + 1)}
            className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60"
          >
            Guide
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#202124] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#3c4043]"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            Workspaces
          </Link>
          {isOwner && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen((prev) => !prev)}
              className="rounded-full border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10"
            >
              Delete ERP
            </button>
          )}
          <ThemeToggle />
        </div>

        <div className="flex shrink-0 items-center gap-2 md:hidden">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 rounded-full bg-[#202124] px-2.5 py-1.5 text-xs font-semibold text-white"
          >
            <LayoutGrid className="h-3 w-3" aria-hidden="true" />
            Workspaces
          </Link>
          {isOwner && (
            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1.5 text-xs font-medium text-foreground"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setTourReplayTick((t) => t + 1)}
            className="rounded-full border border-border px-2.5 py-1.5 text-xs font-medium text-foreground"
          >
            Guide
          </button>
          <ThemeToggle />
          <button
            type="button"
            aria-label={mobileMenuOpen ? "Close menu" : "Open workspace menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="border-b border-border bg-card px-4 py-3 md:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border text-xs">
            <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-foreground">
              Role: {roleLabel}
            </span>
            {isOwner && (
              <span className="font-mono text-muted-foreground">
                {planTier === "trial" && trialDaysLeft !== null
                  ? `14-day trial · ${trialDaysLeft}d left`
                  : planTier}
              </span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {roleKey === "owner" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("ai-assistant");
                    setMobileMenuOpen(false);
                  }}
                  className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground"
                >
                  AI Customizer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("saas-admin");
                    setMobileMenuOpen(false);
                  }}
                  className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground"
                >
                  SaaS &amp; Billing
                </button>
              </>
            )}
            <Link
              href="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground"
            >
              All Workspaces
            </Link>
            {roleKey === "owner" && (
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen((prev) => !prev);
                  setMobileMenuOpen(false);
                }}
                className="rounded-full border border-destructive/40 px-3 py-1.5 text-xs font-medium text-destructive"
              >
                Delete ERP
              </button>
            )}
          </div>
        </div>
      )}

      {confirmDeleteOpen && (
        <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-destructive">
                Permanently delete {config.business.name} ({slug})?
              </p>
              <p className="text-muted-foreground">
                This removes all inventory, sales invoices, employees, and configuration for this workspace.
              </p>
              {deleteError && (
                <p className="mt-1 font-medium text-destructive">{deleteError}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deletingWorkspace}
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  setDeleteError(null);
                }}
                className="rounded-full border border-border bg-card px-3 py-1.5 font-medium text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingWorkspace}
                onClick={() => void handleDeleteWorkspace()}
                className="rounded-full bg-destructive px-3.5 py-1.5 font-medium text-destructive-foreground"
              >
                {deletingWorkspace ? "Deleting..." : "Confirm Delete ERP"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-1 flex-col lg:flex-row">
        <aside
          data-tour="workspace-sidebar"
          className="border-b border-border bg-card lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r"
        >
          <nav
            aria-label="ERP workspace modules"
            className="flex gap-1.5 overflow-x-auto p-3 lg:flex-col lg:gap-1 lg:p-4"
          >
            {(() => {
              const restaurantVisible = visibleModules.filter((m) =>
                (RESTAURANT_MODULE_IDS as readonly string[]).includes(m)
              );
              const coreVisible = visibleModules.filter(
                (m) => !(RESTAURANT_MODULE_IDS as readonly string[]).includes(m)
              );

              if (restaurantVisible.length > 0) {
                return (
                  <>
                    <p className="hidden px-2.5 pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground lg:block">
                      Café &amp; Restaurant
                    </p>
                    {restaurantVisible.map((modId) => {
                      const meta = MODULE_METADATA[modId];
                      const isActive = resolvedTab === modId;
                      return (
                        <button
                          key={modId}
                          type="button"
                          data-tour={`module-${modId}`}
                          onClick={() => setActiveTab(modId)}
                          className={cn(
                            "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                            isActive
                              ? "bg-foreground text-background"
                              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                          )}
                        >
                          <span>{meta?.label ?? modId}</span>
                        </button>
                      );
                    })}
                    {coreVisible.length > 0 && (
                      <>
                        <p className="hidden px-2.5 pt-4 pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground lg:block">
                          Back Office
                        </p>
                        {coreVisible.map((modId) => {
                          const meta = MODULE_METADATA[modId];
                          const isActive = resolvedTab === modId;
                          return (
                            <button
                              key={modId}
                              type="button"
                              data-tour={`module-${modId}`}
                              onClick={() => setActiveTab(modId)}
                              className={cn(
                                "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                                isActive
                                  ? "bg-foreground text-background"
                                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                              )}
                            >
                              <span>{meta?.label ?? modId}</span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </>
                );
              }

              return (
                <>
                  <p className="hidden px-2.5 pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground lg:block">
                    Modules
                  </p>
                  {visibleModules.map((modId) => {
                    const meta = MODULE_METADATA[modId];
                    const isActive = resolvedTab === modId;
                    return (
                      <button
                        key={modId}
                        type="button"
                        data-tour={`module-${modId}`}
                        onClick={() => setActiveTab(modId)}
                        className={cn(
                          "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                          isActive
                            ? "bg-foreground text-background"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        )}
                      >
                        <span>{meta?.label ?? modId}</span>
                      </button>
                    );
                  })}
                </>
              );
            })()}

            {roleKey === "owner" && !visibleModules.includes("accounting") && (
              <button
                type="button"
                disabled={activatingAccounting}
                onClick={() => void handleActivateAccounting()}
                className="flex shrink-0 items-center justify-between rounded-xl border border-dashed border-border px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/60 whitespace-nowrap"
              >
                <span>
                  {activatingAccounting ? "Activating..." : "+ Enable Accounting"}
                </span>
              </button>
            )}

            {roleKey === "owner" && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setAppsDrawerOpen((o) => !o)}
                  className="w-full rounded-xl border border-border px-3 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 whitespace-nowrap"
                >
                  {appsDrawerOpen ? "Hide App Launcher" : "+ Manage Apps"}
                </button>
                {appsDrawerOpen && (
                  <div className="mt-2 space-y-1 rounded-xl border border-border bg-muted/30 p-2">
                    <p className="px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                      Core ERP
                    </p>
                    {CORE_MODULE_IDS.filter(
                      (m) =>
                        m !== "dashboard" &&
                        !(RESTAURANT_MODULE_IDS as readonly string[]).includes(m)
                    ).map((m) => {
                      const enabled = config.modules.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={togglingModule === m}
                          onClick={() => void handleToggleModule(m, !enabled)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] hover:bg-card"
                        >
                          <span>{MODULE_METADATA[m]?.label ?? m}</span>
                          <span
                            className={cn(
                              "font-mono text-[10px]",
                              enabled
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground"
                            )}
                          >
                            {togglingModule === m ? "..." : enabled ? "ON" : "ADD"}
                          </span>
                        </button>
                      );
                    })}
                    <p className="px-2 pt-2 pb-0.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                      Restaurant &amp; Café
                    </p>
                    {RESTAURANT_MODULE_IDS.map((m) => {
                      const enabled = config.modules.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={togglingModule === m}
                          onClick={() => void handleToggleModule(m, !enabled)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] hover:bg-card"
                        >
                          <span>{MODULE_METADATA[m]?.label ?? m}</span>
                          <span
                            className={cn(
                              "font-mono text-[10px]",
                              enabled
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground"
                            )}
                          >
                            {togglingModule === m ? "..." : enabled ? "ON" : "ADD"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {config.customEntities.length > 0 && (
              <>
                <p className="hidden px-2.5 pt-4 pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground lg:block">
                  Custom Objects
                </p>
                {config.customEntities.map((entity) => {
                  const key = `custom:${entity.slug}`;
                  const isActive = resolvedTab === key;
                  return (
                    <button
                      key={entity.slug}
                      type="button"
                      onClick={() => setActiveTab(key)}
                      className={cn(
                        "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                        isActive
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      )}
                    >
                      <span>{entity.name}</span>
                    </button>
                  );
                })}
              </>
            )}

            {roleKey === "owner" && (
              <>
                <p className="hidden px-2.5 pt-4 pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground lg:block">
                  Settings
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("ai-assistant")}
                  className={cn(
                    "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                    resolvedTab === "ai-assistant"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <span>AI Customizer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("saas-admin")}
                  className={cn(
                    "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                    resolvedTab === "saas-admin"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <span>SaaS &amp; Billing</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("users-access")}
                  className={cn(
                    "flex shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap",
                    resolvedTab === "users-access"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <span>Users &amp; Access</span>
                </button>
              </>
            )}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-8">
          <div className="mx-auto max-w-6xl">{renderActiveView()}</div>
        </main>
      </div>

      <WorkspaceWalkthrough
        slug={slug}
        companyName={config.business.name}
        activeTab={resolvedTab}
        hasSales={visibleModules.includes("sales")}
        hasInventory={visibleModules.includes("inventory")}
        hasReports={visibleModules.includes("reports")}
        forceOpenTick={tourReplayTick}
      />

      {isOwner && (
        <UniversalAiDrawer
          slug={slug}
          companyName={config.business.name}
          currency={config.business.currency}
          activeModule={resolvedTab}
          open={aiDrawerOpen}
          onClose={() => setAiDrawerOpen(false)}
          onActionExecuted={() => router.refresh()}
        />
      )}
    </div>
  );
}
