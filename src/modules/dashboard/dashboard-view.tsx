"use client";

import { useCallback } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface OverviewData {
  kpis: {
    totalRevenue: number;
    totalExpenses: number;
    inventoryValuation: number;
    productCount: number;
    lowStockCount: number;
    activeEmployees: number;
    customerCount: number;
    salesOrderCount: number;
  };
  lowStockProducts: {
    id: string;
    sku: string;
    name: string;
    stock_quantity: number;
    reorder_level: number;
  }[];
  recentSales: {
    id: string;
    order_number: string;
    customer_name: string;
    status: string;
    total_amount: number;
    created_at: string;
  }[];
  recentMovements: {
    id: string;
    movement_type: string;
    quantity: number;
    reference_type: string;
    notes: string;
    created_at: string;
  }[];
  notifications: {
    id: string;
    workflow_name: string;
    title: string;
    message: string;
    severity: "info" | "warning" | "success";
    is_read: boolean;
    created_at: string;
  }[];
}

function inferNotificationTarget(n: OverviewData["notifications"][number]): {
  moduleId: string | null;
  label: string;
} {
  const haystack = `${n.workflow_name} ${n.title} ${n.message}`.toLowerCase();
  if (/(low stock|reorder|inventory|sku|product|stock)/.test(haystack)) {
    return { moduleId: "inventory", label: "Open Inventory" };
  }
  if (/(invoice|sales|order|billing|whatsapp)/.test(haystack)) {
    return { moduleId: "sales", label: "Open Sales" };
  }
  if (/(purchase|po |goods|receipt|vendor|supplier)/.test(haystack)) {
    return { moduleId: "purchases", label: "Open Purchases" };
  }
  if (/(production|batch|bom|manufactur)/.test(haystack)) {
    return { moduleId: "production", label: "Open Production" };
  }
  if (/(warehouse|godown)/.test(haystack)) {
    return { moduleId: "warehouses", label: "Open Warehouses" };
  }
  if (/(employee|staff|attendance|leave)/.test(haystack)) {
    return { moduleId: "employees", label: "Open Employees" };
  }
  if (/(customer|buyer|client)/.test(haystack)) {
    return { moduleId: "customers", label: "Open Customers" };
  }
  if (/(ai|blueprint|custom|assistant|workspace)/.test(haystack)) {
    return { moduleId: "ai-assistant", label: "Open AI Studio" };
  }
  return { moduleId: null, label: "Mark read" };
}

export function DashboardView({
  slug,
  currency,
  onNotificationChange,
  onNavigateModule,
}: {
  slug: string;
  currency: string;
  onNotificationChange?: (unread: number) => void;
  onNavigateModule?: (moduleId: string) => void;
}) {
  const handleLoaded = useCallback(
    (json: OverviewData) => {
      const unread = (json.notifications ?? []).filter(
        (n) => !n.is_read
      ).length;
      onNotificationChange?.(unread);
    },
    [onNotificationChange]
  );

  const { data, loading, error, reload } = useErpResource<OverviewData>(
    `/api/w/${slug}/overview`,
    handleLoaded
  );

  async function markOneRead(notificationId: string) {
    await fetch(`/api/w/${slug}/overview`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId }),
    });
    reload();
  }

  async function handleAlertClick(n: OverviewData["notifications"][number]) {
    if (!n.is_read) {
      await fetch(`/api/w/${slug}/overview`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: n.id }),
      });
      reload();
    }
    const target = inferNotificationTarget(n);
    if (target.moduleId && onNavigateModule) {
      onNavigateModule(target.moduleId);
    }
  }

  async function markAllRead() {
    await fetch(`/api/w/${slug}/overview`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    reload();
  }

  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="h-28 animate-pulse rounded-2xl border border-border bg-muted"
          />
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        {error ?? "No overview data."}
      </div>
    );
  }

  const fmtMoney = (val: number) =>
    `${currency} ${val.toLocaleString(currency === "INR" ? "en-IN" : undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const kpiCards = [
    { label: "Invoiced & paid revenue", value: fmtMoney(data.kpis.totalRevenue) },
    { label: "Approved & received spend", value: fmtMoney(data.kpis.totalExpenses) },
    { label: "Inventory valuation", value: fmtMoney(data.kpis.inventoryValuation) },
    {
      label: "Active staff / customers",
      value: `${data.kpis.activeEmployees} / ${data.kpis.customerCount}`,
    },
  ];

  return (
    <div className="space-y-6">
      <div
        data-tour="dashboard-kpis"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-border bg-card p-5"
          >
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-foreground">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <div
        data-tour="dashboard-alerts"
        className="grid gap-6 lg:grid-cols-2"
      >
        {/* Workflow Notifications */}
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Workflow alerts & activity
            </h2>
            {data.notifications.some((n) => !n.is_read) ? (
              <Button variant="ghost" size="sm" onClick={markAllRead}>
                Mark all read
              </Button>
            ) : null}
          </div>
          {data.notifications.length === 0 ? (
            <p className="p-5 text-xs text-muted-foreground">
              No workflow alerts triggered yet. Alerts fire automatically on low
              stock, invoices, and purchase receipts.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.notifications.slice(0, 6).map((n) => {
                const target = inferNotificationTarget(n);
                return (
                  <li
                    key={n.id}
                    className={cn(
                      "group transition-colors",
                      !n.is_read ? "bg-muted/40" : ""
                    )}
                  >
                    <div className="flex items-start justify-between gap-3 px-5 py-3.5 text-xs">
                      <button
                        type="button"
                        onClick={() => handleAlertClick(n)}
                        className="min-w-0 flex-1 text-left focus:outline-none"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {!n.is_read && (
                            <span
                              aria-label="Unread"
                              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#D97706]"
                            />
                          )}
                          <span className="font-semibold text-foreground group-hover:underline">
                            {n.title}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            · {n.workflow_name}
                          </span>
                        </div>
                        <p className="mt-1 text-muted-foreground">{n.message}</p>
                        {target.moduleId && onNavigateModule && (
                          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-foreground underline-offset-2 group-hover:underline">
                            {target.label} &rarr;
                          </span>
                        )}
                      </button>

                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void markOneRead(n.id);
                          }}
                          className="shrink-0 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Low Stock Watchlist */}
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Low-stock watchlist ({data.kpis.lowStockCount})
            </h2>
            <span className="font-mono text-[11px] text-muted-foreground">
              {data.kpis.productCount} SKUs total
            </span>
          </div>
          {data.lowStockProducts.length === 0 ? (
            <p className="p-5 text-xs text-muted-foreground">
              All products are above their configured reorder thresholds.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.lowStockProducts.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between px-5 py-3.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-foreground">{item.name}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {item.sku}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="font-semibold text-[#D97706]">
                      {item.stock_quantity} left
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      reorder &le; {item.reorder_level}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Sales & Stock Movements */}
      <div
        data-tour="dashboard-alerts"
        className="grid gap-6 lg:grid-cols-2"
      >
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Recent sales orders
            </h2>
          </div>
          {data.recentSales.length === 0 ? (
            <p className="p-5 text-xs text-muted-foreground">
              No sales orders recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.recentSales.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between px-5 py-3 text-xs"
                >
                  <div>
                    <span className="font-mono font-medium text-foreground">
                      {s.order_number}
                    </span>
                    <span className="ml-2 text-muted-foreground">
                      {s.customer_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] capitalize text-foreground">
                      {s.status}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {fmtMoney(Number(s.total_amount))}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Recent stock movements
            </h2>
          </div>
          {data.recentMovements.length === 0 ? (
            <p className="p-5 text-xs text-muted-foreground">
              No stock movements logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.recentMovements.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between px-5 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-medium uppercase text-foreground">
                      {m.movement_type}
                    </span>
                    <span className="ml-2 text-muted-foreground truncate">
                      {m.notes || m.reference_type}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums font-medium text-foreground">
                    {m.movement_type === "out" ? "-" : "+"}
                    {m.quantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
