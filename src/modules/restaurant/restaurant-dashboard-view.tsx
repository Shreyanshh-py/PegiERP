"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCw, Smartphone } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  formatInrFromMinor,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type RestaurantOrderStatus,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import { Button } from "@/components/ui/button";

interface OverviewResponse {
  kpis: {
    totalSalesMinor: number;
    todaySalesMinor: number;
    taxCollectedMinor: number;
    totalOrders: number;
    pendingOrders: number;
    preparingOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    pendingCounterPaymentsMinor: number;
    pendingCounterCount: number;
    onlinePaymentsMinor: number;
    counterCollectedMinor: number;
    averageOrderValueMinor: number;
    totalTables: number;
    occupiedTables: number;
    occupancyPct: number;
  };
  bestSellingItems: Array<{ name: string; qty: number; revenueMinor: number }>;
  salesByCategory: Array<{ category: string; qty: number; revenueMinor: number }>;
  recentOrders: Array<{
    id: string;
    order_number: string;
    token_number: string;
    table_number: string;
    customer_name: string;
    order_status: RestaurantOrderStatus;
    payment_status: RestaurantPaymentStatus;
    payment_method: string;
    total_minor: number;
    created_at: string;
  }>;
}

export function RestaurantDashboardView({
  slug,
  currency = "INR",
  onNavigateModule,
}: {
  slug: string;
  currency?: string;
  onNavigateModule?: (moduleId: string) => void;
}) {
  const [dateFilter, setDateFilter] = useState("");
  const query = dateFilter ? `?from=${dateFilter}&to=${dateFilter}` : "";
  const { data, loading, error, reload } = useErpResource<OverviewResponse>(
    `/api/w/${slug}/restaurant/overview${query}`
  );

  const kpis = data?.kpis;
  const maxCatRev = Math.max(
    1,
    ...(data?.salesByCategory ?? []).map((c) => c.revenueMinor)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Café &amp; Restaurant Operations
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Restaurant Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-9 rounded-full border border-border bg-card px-3 text-xs text-foreground"
            aria-label="Filter dashboard by date"
          />
          {dateFilter && (
            <Button variant="ghost" size="sm" onClick={() => setDateFilter("")}>
              Clear
            </Button>
          )}
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => reload()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-border bg-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Today&apos;s Sales
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-foreground">
                {formatInrFromMinor(kpis?.todaySalesMinor ?? 0, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Filtered total: {formatInrFromMinor(kpis?.totalSalesMinor ?? 0, currency)}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Orders Status
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-foreground">
                {kpis?.totalOrders ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {kpis?.pendingOrders ?? 0} pending · {kpis?.preparingOrders ?? 0} in kitchen ·{" "}
                {kpis?.completedOrders ?? 0} served
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Pending Counter Bills
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
                {formatInrFromMinor(kpis?.pendingCounterPaymentsMinor ?? 0, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {kpis?.pendingCounterCount ?? 0} orders awaiting payment
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Table Occupancy
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-foreground">
                {kpis?.occupancyPct ?? 0}%
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {kpis?.occupiedTables ?? 0} / {kpis?.totalTables ?? 0} occupied · AOV{" "}
                {formatInrFromMinor(kpis?.averageOrderValueMinor ?? 0, currency)}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Online vs Counter Collections</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                  <p className="text-muted-foreground">UPI Online Verified</p>
                  <p className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {formatInrFromMinor(kpis?.onlinePaymentsMinor ?? 0, currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                  <p className="text-muted-foreground">Counter Collected</p>
                  <p className="mt-1 font-mono text-lg font-bold text-foreground">
                    {formatInrFromMinor(kpis?.counterCollectedMinor ?? 0, currency)}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">Quick Actions</h2>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {[
                  { id: "restaurant_tables", label: "Manage Tables & QR" },
                  { id: "restaurant_menu", label: "Edit Menu" },
                  { id: "restaurant_orders", label: "Orders & Counter POS" },
                  { id: "restaurant_kitchen", label: "Kitchen Display" },
                  { id: "restaurant_billing", label: "Collect Bills" },
                ].map((a) => (
                  <Button
                    key={a.id}
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => onNavigateModule?.(a.id)}
                  >
                    {a.label}
                  </Button>
                ))}
                <Link
                  href={`/w/${slug}/waiter`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-xs font-medium text-background"
                >
                  <Smartphone className="h-3.5 w-3.5" /> Waiter Phone App
                </Link>
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Best-Selling Items</h2>
              {(data?.bestSellingItems ?? []).length === 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  No orders recorded yet. Once guests order from your table QR or counter, top dishes appear here.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-border text-xs">
                  {data?.bestSellingItems.map((item) => (
                    <div key={item.name} className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-foreground">{item.name}</span>
                      <span className="font-mono text-muted-foreground">
                        {item.qty} sold ·{" "}
                        <strong className="text-foreground">
                          {formatInrFromMinor(item.revenueMinor, currency)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Sales by Category</h2>
              {(data?.salesByCategory ?? []).length === 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  Category breakdown populates automatically from real orders.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data?.salesByCategory.map((cat) => {
                    const pct = Math.max(4, Math.round((cat.revenueMinor / maxCatRev) * 100));
                    return (
                      <div key={cat.category} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-foreground">{cat.category}</span>
                          <span className="font-mono text-muted-foreground">
                            {formatInrFromMinor(cat.revenueMinor, currency)}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-foreground transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">Recent Orders</h2>
            </div>
            {(data?.recentOrders ?? []).length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No orders placed yet.</p>
            ) : (
              <div className="divide-y divide-border text-xs">
                {data?.recentOrders.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div>
                      <span className="font-mono font-bold text-foreground">{o.token_number}</span>
                      <span className="mx-2 text-muted-foreground">·</span>
                      <span className="font-medium">Table {o.table_number}</span>
                      <span className="mx-2 text-muted-foreground">·</span>
                      <span className="text-muted-foreground">{o.customer_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[10px] font-medium">
                        {ORDER_STATUS_LABELS[o.order_status]}
                      </span>
                      <span className="rounded-full border border-border px-2.5 py-0.5 text-[10px] font-medium">
                        {PAYMENT_STATUS_LABELS[o.payment_status]}
                      </span>
                      <span className="font-mono font-semibold">
                        {formatInrFromMinor(o.total_minor, currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
