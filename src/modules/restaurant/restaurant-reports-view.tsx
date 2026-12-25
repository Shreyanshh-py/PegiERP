"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  formatInrFromMinor,
  PAYMENT_METHOD_LABELS,
  type RestaurantPaymentMethod,
} from "@/lib/restaurant/types";
import { Input } from "@/components/ui/input";

interface ReportPayload {
  kpis: {
    totalSalesMinor: number;
    taxCollectedMinor: number;
    totalOrders: number;
    cancelledOrders: number;
    averageOrderValueMinor: number;
    onlinePaymentsMinor: number;
    counterCollectedMinor: number;
    pendingCounterPaymentsMinor: number;
  };
  bestSellingItems: Array<{ name: string; qty: number; revenueMinor: number }>;
  salesByCategory: Array<{ category: string; qty: number; revenueMinor: number }>;
  paymentSplit: Array<{ method: string; count: number; totalMinor: number }>;
}

export function RestaurantReportsView({
  slug,
  canExport,
  currency = "INR",
}: {
  slug: string;
  canExport: boolean;
  currency?: string;
}) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const qs = new URLSearchParams();
  if (fromDate) qs.set("from", fromDate);
  if (toDate) qs.set("to", toDate);

  const { data, loading, error } = useErpResource<ReportPayload>(
    `/api/w/${slug}/restaurant/overview?${qs.toString()}`
  );

  const csvQs = new URLSearchParams(qs);
  csvQs.set("format", "csv");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Real-Data Analytics
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Restaurant Reports
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            className="w-36"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
          />
          <Input
            type="date"
            className="w-36"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
          />
          {canExport && (
            <a
              href={`/api/w/${slug}/restaurant/overview?${csvQs.toString()}`}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-xs font-semibold text-background"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-card" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">Gross Sales</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {formatInrFromMinor(data?.kpis.totalSalesMinor ?? 0, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">GST Collected</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {formatInrFromMinor(data?.kpis.taxCollectedMinor ?? 0, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">Valid Orders</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {data?.kpis.totalOrders ?? 0}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {data?.kpis.cancelledOrders ?? 0} cancelled
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-[11px] uppercase text-muted-foreground">Avg Order Value</p>
              <p className="mt-1 font-mono text-2xl font-bold">
                {formatInrFromMinor(data?.kpis.averageOrderValueMinor ?? 0, currency)}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold">Payment Method Split</h2>
              <div className="mt-3 divide-y divide-border text-xs">
                {(data?.paymentSplit ?? []).length === 0 ? (
                  <p className="py-4 text-muted-foreground">No payments yet.</p>
                ) : (
                  data?.paymentSplit.map((p) => (
                    <div key={p.method} className="flex justify-between py-2.5">
                      <span>
                        {PAYMENT_METHOD_LABELS[p.method as RestaurantPaymentMethod] ?? p.method}{" "}
                        <span className="text-muted-foreground">({p.count})</span>
                      </span>
                      <span className="font-mono font-semibold">
                        {formatInrFromMinor(p.totalMinor, currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold">Top Dishes</h2>
              <div className="mt-3 divide-y divide-border text-xs">
                {(data?.bestSellingItems ?? []).length === 0 ? (
                  <p className="py-4 text-muted-foreground">No item sales yet.</p>
                ) : (
                  data?.bestSellingItems.map((i) => (
                    <div key={i.name} className="flex justify-between py-2.5">
                      <span>
                        {i.name} <span className="text-muted-foreground">({i.qty})</span>
                      </span>
                      <span className="font-mono font-semibold">
                        {formatInrFromMinor(i.revenueMinor, currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold">Sales by Category</h2>
              <div className="mt-3 divide-y divide-border text-xs">
                {(data?.salesByCategory ?? []).length === 0 ? (
                  <p className="py-4 text-muted-foreground">No category sales yet.</p>
                ) : (
                  data?.salesByCategory.map((c) => (
                    <div key={c.category} className="flex justify-between py-2.5">
                      <span>
                        {c.category} <span className="text-muted-foreground">({c.qty})</span>
                      </span>
                      <span className="font-mono font-semibold">
                        {formatInrFromMinor(c.revenueMinor, currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
