"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Smartphone } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  formatInrFromMinor,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  RESTAURANT_ORDER_STATUSES,
  type RestaurantOrderStatus,
  type RestaurantPaymentMethod,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import { RestaurantPosView } from "@/modules/restaurant/restaurant-pos-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface OrderItemRow {
  id: string;
  item_name: string;
  is_veg: boolean;
  variant_name: string | null;
  addons: Array<{ name: string; price_minor: number }>;
  quantity: number;
  line_total_minor: number;
  notes: string;
}

interface OrderRow {
  id: string;
  order_number: string;
  token_number: string;
  table_number: string;
  customer_name: string;
  customer_phone: string;
  source: string;
  order_status: RestaurantOrderStatus;
  payment_method: RestaurantPaymentMethod;
  payment_status: RestaurantPaymentStatus;
  subtotal_minor: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  special_instructions: string;
  invoice_number: string | null;
  sales_order_id: string | null;
  created_at: string;
  items: OrderItemRow[];
}

const ORDER_STATUS_BADGE: Record<RestaurantOrderStatus, string> = {
  new: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  confirmed: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  preparing: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  ready: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  served: "border-border bg-muted text-muted-foreground",
  cancelled: "border-destructive/30 bg-destructive/10 text-destructive",
};

const PAY_STATUS_BADGE: Record<RestaurantPaymentStatus, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  paid: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "border-destructive/30 bg-destructive/10 text-destructive",
  refunded: "border-border bg-muted text-muted-foreground",
};

export function RestaurantOrdersView({
  slug,
  canCreate = false,
  canUpdate,
  canCancel,
  canCollectPayment,
  canCreateInvoice = false,
  currency = "INR",
}: {
  slug: string;
  canCreate?: boolean;
  canUpdate: boolean;
  canCancel: boolean;
  canCollectPayment: boolean;
  canCreateInvoice?: boolean;
  currency?: string;
}) {
  const [viewMode, setViewMode] = useState<"queue" | "pos">("queue");
  const [statusFilter, setStatusFilter] = useState("");
  const [payFilter, setPayFilter] = useState("");
  const [tableFilter, setTableFilter] = useState("");
  const [tokenFilter, setTokenFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const qs = new URLSearchParams();
  if (statusFilter) qs.set("status", statusFilter);
  if (payFilter) qs.set("paymentMethod", payFilter);
  if (tableFilter.trim()) qs.set("table", tableFilter.trim());
  if (tokenFilter.trim()) qs.set("token", tokenFilter.trim());
  if (dateFilter) qs.set("date", dateFilter);

  const { data, loading, error, setError, reload } = useErpResource<{
    orders: OrderRow[];
  }>(`/api/w/${slug}/restaurant/orders?${qs.toString()}`);

  const orders = data?.orders ?? [];

  // Near-real-time incoming order refresh (every 8s)
  useEffect(() => {
    const timer = window.setInterval(() => {
      reload();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [reload]);

  async function transitionStatus(orderId: string, nextStatus: RestaurantOrderStatus) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/w/${slug}/restaurant/orders`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: orderId, orderStatus: nextStatus }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Status update failed.");
      return;
    }
    setNotice(`Order updated to ${ORDER_STATUS_LABELS[nextStatus]}.`);
    reload();
  }

  async function collectPayment(orderId: string, method: "cash" | "card" | "upi_counter") {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/w/${slug}/restaurant/billing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "collect_payment",
        orderId,
        paymentMethod: method,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Payment collection failed.");
      return;
    }
    setNotice(`Payment marked received (${PAYMENT_METHOD_LABELS[method]}).`);
    reload();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            {viewMode === "queue"
              ? "Live Queue · Auto-refreshes every 8s"
              : "Counter & Walk-in Menu Billing"}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            {viewMode === "queue" ? "Order Management" : "Counter POS"}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-border bg-card p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("queue")}
              className={cn(
                "rounded-full px-3.5 py-1 font-medium transition-colors",
                viewMode === "queue"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Live Queue
            </button>
            <button
              type="button"
              onClick={() => setViewMode("pos")}
              className={cn(
                "rounded-full px-3.5 py-1 font-medium transition-colors",
                viewMode === "pos"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Counter POS
            </button>
          </div>
          <Link
            href={`/w/${slug}/waiter`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Smartphone className="h-3.5 w-3.5" /> Waiter App
          </Link>
          {viewMode === "queue" && (
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => reload()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh Now
            </Button>
          )}
        </div>
      </div>

      {viewMode === "pos" ? (
        <RestaurantPosView
          slug={slug}
          mode="counter"
          canCreate={canCreate}
          canCollect={canCollectPayment}
          canCreateInvoice={canCreateInvoice}
          canMarkServed={canUpdate}
          currency={currency}
          onOrderCreated={() => reload()}
        />
      ) : (
        <>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      {/* Filters */}
      <div className="grid gap-2.5 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Input
          placeholder="Filter by token (T-001)"
          value={tokenFilter}
          onChange={(e) => setTokenFilter(e.target.value)}
        />
        <Input
          placeholder="Filter by table (T1)"
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-lg border border-border bg-card px-3 text-xs text-foreground"
        >
          <option value="">All Order Statuses</option>
          {RESTAURANT_ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select
          value={payFilter}
          onChange={(e) => setPayFilter(e.target.value)}
          className="h-10 rounded-lg border border-border bg-card px-3 text-xs text-foreground"
        >
          <option value="">All Payment Methods</option>
          <option value="pay_at_counter">Pay at Counter</option>
          <option value="upi_online">UPI Online</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="upi_counter">UPI (Counter)</option>
        </select>
        <Input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
      </div>

      {loading && orders.length === 0 ? (
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-card" />
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
          No restaurant orders match the current filters.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <div
              key={o.id}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-bold text-foreground">
                      {o.token_number}
                    </span>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                      Table {o.table_number}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                        ORDER_STATUS_BADGE[o.order_status]
                      )}
                    >
                      {ORDER_STATUS_LABELS[o.order_status]}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                        PAY_STATUS_BADGE[o.payment_status]
                      )}
                    >
                      Pay: {PAYMENT_STATUS_LABELS[o.payment_status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <strong className="text-foreground">{o.customer_name}</strong> ·{" "}
                    {o.customer_phone} · {PAYMENT_METHOD_LABELS[o.payment_method] ?? o.payment_method} ·{" "}
                    <span className="font-mono">{o.order_number}</span>
                  </p>
                </div>

                <div className="text-right">
                  <p className="font-mono text-lg font-bold text-foreground">
                    {formatInrFromMinor(o.total_minor, currency)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Sub: {formatInrFromMinor(o.subtotal_minor, currency)} · GST:{" "}
                    {formatInrFromMinor(o.tax_minor, currency)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1.5">
                {o.items.map((item) => (
                  <div key={item.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      <strong className="font-mono">{item.quantity}×</strong>{" "}
                      {item.item_name}
                      {item.variant_name ? ` (${item.variant_name})` : ""}
                      {item.addons?.length > 0
                        ? ` + ${item.addons.map((a) => a.name).join(", ")}`
                        : ""}
                      {item.notes ? (
                        <em className="ml-1.5 text-amber-700 dark:text-amber-400">
                          — {item.notes}
                        </em>
                      ) : null}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatInrFromMinor(item.line_total_minor, currency)}
                    </span>
                  </div>
                ))}
                {o.special_instructions && (
                  <p className="border-t border-border pt-1.5 text-amber-700 dark:text-amber-400">
                    Note: {o.special_instructions}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {canUpdate && o.order_status === "new" && (
                    <Button size="sm" className="rounded-full text-xs" onClick={() => void transitionStatus(o.id, "confirmed")}>
                      Confirm Order
                    </Button>
                  )}
                  {canUpdate && (o.order_status === "new" || o.order_status === "confirmed") && (
                    <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={() => void transitionStatus(o.id, "preparing")}>
                      Start Preparing
                    </Button>
                  )}
                  {canUpdate && (o.order_status === "confirmed" || o.order_status === "preparing") && (
                    <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={() => void transitionStatus(o.id, "ready")}>
                      Mark Ready
                    </Button>
                  )}
                  {canUpdate && o.order_status === "ready" && (
                    <Button size="sm" className="rounded-full text-xs" onClick={() => void transitionStatus(o.id, "served")}>
                      Mark Served
                    </Button>
                  )}
                  {canCancel && o.order_status !== "served" && o.order_status !== "cancelled" && (
                    <Button size="sm" variant="ghost" className="rounded-full text-xs text-destructive" onClick={() => void transitionStatus(o.id, "cancelled")}>
                      Cancel
                    </Button>
                  )}
                </div>

                {canCollectPayment && o.payment_status === "pending" && o.order_status !== "cancelled" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Mark Paid:</span>
                    <Button size="sm" variant="outline" className="h-7 rounded-full text-[11px]" onClick={() => void collectPayment(o.id, "cash")}>
                      Cash
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 rounded-full text-[11px]" onClick={() => void collectPayment(o.id, "upi_counter")}>
                      UPI
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 rounded-full text-[11px]" onClick={() => void collectPayment(o.id, "card")}>
                      Card
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
        </>
      )}
    </div>
  );
}
