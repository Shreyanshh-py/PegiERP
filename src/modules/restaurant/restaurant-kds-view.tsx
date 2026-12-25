"use client";

import { useEffect, useState } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type RestaurantOrderStatus,
  type RestaurantPaymentMethod,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface KdsOrderItem {
  id: string;
  item_name: string;
  is_veg: boolean;
  variant_name: string | null;
  addons: Array<{ name: string }>;
  quantity: number;
  notes: string;
}

interface KdsOrder {
  id: string;
  token_number: string;
  table_number: string;
  order_status: RestaurantOrderStatus;
  payment_status: RestaurantPaymentStatus;
  payment_method: RestaurantPaymentMethod;
  special_instructions: string;
  created_at: string;
  items: KdsOrderItem[];
}

function getElapsedMinutes(iso: string, nowMs: number): number {
  const created = Date.parse(iso);
  if (!Number.isFinite(created)) return 0;
  return Math.max(0, Math.floor((nowMs - created) / 60_000));
}

function formatBookedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function RestaurantKdsView({
  slug,
  canUpdate,
}: {
  slug: string;
  canUpdate: boolean;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    orders: KdsOrder[];
  }>(`/api/w/${slug}/restaurant/orders`);

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const refreshTimer = window.setInterval(() => {
      reload();
      setNowMs(Date.now());
    }, 6000);
    return () => window.clearInterval(refreshTimer);
  }, [reload]);

  const activeTickets = (data?.orders ?? []).filter((o) =>
    ["new", "confirmed", "preparing", "ready"].includes(o.order_status)
  );

  const columns: Array<{
    key: string;
    title: string;
    statuses: RestaurantOrderStatus[];
    accent: string;
  }> = [
    {
      key: "incoming",
      title: "New & Confirmed",
      statuses: ["new", "confirmed"],
      accent: "border-t-sky-500",
    },
    {
      key: "preparing",
      title: "Preparing",
      statuses: ["preparing"],
      accent: "border-t-amber-500",
    },
    {
      key: "ready",
      title: "Ready to Serve",
      statuses: ["ready"],
      accent: "border-t-emerald-500",
    },
  ];

  async function advanceTicket(orderId: string, nextStatus: RestaurantOrderStatus) {
    setError(null);
    const res = await fetch(`/api/w/${slug}/restaurant/orders`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: orderId, orderStatus: nextStatus }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to update kitchen ticket.");
      return;
    }
    reload();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Live Kitchen Queue · 6s Sync
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Kitchen Display System (KDS)
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground">
            Active Tickets: <strong className="text-foreground">{activeTickets.length}</strong>
          </span>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => reload()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Sync
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-64 animate-pulse rounded-2xl border border-border bg-card" />
          ))}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {columns.map((col) => {
            const tickets = activeTickets.filter((o) =>
              col.statuses.includes(o.order_status)
            );
            return (
              <section key={col.key} className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {col.title}
                  </h2>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] font-bold">
                    {tickets.length}
                  </span>
                </div>

                {tickets.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
                    No tickets in this stage.
                  </div>
                ) : (
                  tickets.map((t) => {
                    const mins = getElapsedMinutes(t.created_at, nowMs);
                    const isLate = mins >= 15;
                    const isPaid = t.payment_status === "paid";
                    const bookedAt = formatBookedTime(t.created_at);

                    return (
                      <article
                        key={t.id}
                        className={cn(
                          "rounded-2xl border border-t-4 border-border bg-card p-4 space-y-3",
                          col.accent
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xl font-bold text-foreground">
                              {t.token_number}
                            </span>
                            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold">
                              {t.table_number === "COUNTER"
                                ? "Counter"
                                : `Table ${t.table_number}`}
                            </span>
                          </div>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold",
                              isLate
                                ? "bg-destructive/15 text-destructive"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            <Clock className="h-3 w-3" /> {mins}m
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-muted-foreground">
                            {ORDER_STATUS_LABELS[t.order_status]} ·{" "}
                            <strong className="font-mono text-foreground">
                              Booked {bookedAt}
                            </strong>
                          </span>
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                              isPaid
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : t.payment_status === "failed"
                                  ? "border-destructive/30 bg-destructive/10 text-destructive"
                                  : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                            )}
                          >
                            {isPaid
                              ? "PAID"
                              : t.payment_status === "pending"
                                ? "UNPAID"
                                : PAYMENT_STATUS_LABELS[t.payment_status]?.toUpperCase() ?? t.payment_status.toUpperCase()}
                            {t.payment_method
                              ? ` · ${PAYMENT_METHOD_LABELS[t.payment_method] ?? t.payment_method}`
                              : ""}
                          </span>
                        </div>

                        <ul className="divide-y divide-border text-sm">
                          {t.items.map((item) => (
                            <li key={item.id} className="py-2">
                              <div className="flex items-start gap-2">
                                <span className="rounded bg-foreground px-1.5 py-0.5 font-mono text-xs font-bold text-background">
                                  {item.quantity}×
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-foreground leading-tight">
                                    {item.item_name}
                                    {item.variant_name ? ` (${item.variant_name})` : ""}
                                  </p>
                                  {item.addons?.length > 0 && (
                                    <p className="text-[11px] text-muted-foreground">
                                      + {item.addons.map((a) => a.name).join(", ")}
                                    </p>
                                  )}
                                  {item.notes && (
                                    <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                      Note: {item.notes}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </li>
                          ))}
                        </ul>

                        {t.special_instructions && (
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                            {t.special_instructions}
                          </div>
                        )}

                        {canUpdate && (
                          <div className="pt-1">
                            {(t.order_status === "new" || t.order_status === "confirmed") && (
                              <Button
                                size="sm"
                                className="w-full rounded-full"
                                onClick={() => void advanceTicket(t.id, "preparing")}
                              >
                                Start Preparing →
                              </Button>
                            )}
                            {t.order_status === "preparing" && (
                              <Button
                                size="sm"
                                className="w-full rounded-full"
                                onClick={() => void advanceTicket(t.id, "ready")}
                              >
                                Mark Ready ✓
                              </Button>
                            )}
                            {t.order_status === "ready" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-full rounded-full"
                                onClick={() => void advanceTicket(t.id, "served")}
                              >
                                Handed Over / Served
                              </Button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
