"use client";

import { useMemo, useState } from "react";
import { FileText, RefreshCw } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  formatInrFromMinor,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type RestaurantOrderStatus,
  type RestaurantPaymentMethod,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface BillingOrderItem {
  id: string;
  item_name: string;
  is_veg: boolean;
  variant_name: string | null;
  addons: Array<{ name: string; price_minor: number }>;
  quantity: number;
  unit_price_minor: number;
  line_subtotal_minor: number;
  line_tax_minor: number;
  line_total_minor: number;
  notes: string;
}

interface BillingOrder {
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
  service_charge_minor?: number;
  tax_minor: number;
  total_minor: number;
  special_instructions?: string;
  invoice_number: string | null;
  sales_order_id: string | null;
  created_at: string;
  items?: BillingOrderItem[];
}

interface PaymentEvent {
  id: string;
  provider: string;
  event_type: string;
  status: string;
  amount_minor: number;
  gateway_payment_id: string | null;
  created_at: string;
}

type BillFilter = "all" | "pending" | "paid" | "needs_invoice";

export function RestaurantBillingView({
  slug,
  canCreateInvoice,
  canCollect,
  canRefund,
  canCancel = false,
  currency = "INR",
}: {
  slug: string;
  canCreateInvoice: boolean;
  canCollect: boolean;
  canRefund: boolean;
  canCancel?: boolean;
  currency?: string;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    orders: BillingOrder[];
    paymentEvents: PaymentEvent[];
  }>(`/api/w/${slug}/restaurant/billing`);

  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"bills" | "events">("bills");
  const [billFilter, setBillFilter] = useState<BillFilter>("all");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const orders = useMemo(() => data?.orders ?? [], [data?.orders]);
  const events = data?.paymentEvents ?? [];

  const filteredOrders = useMemo(() => {
    switch (billFilter) {
      case "pending":
        return orders.filter(
          (o) => o.payment_status === "pending" && o.order_status !== "cancelled"
        );
      case "paid":
        return orders.filter((o) => o.payment_status === "paid");
      case "needs_invoice":
        return orders.filter(
          (o) => !o.sales_order_id && o.order_status !== "cancelled"
        );
      default:
        return orders;
    }
  }, [orders, billFilter]);

  const pendingCount = useMemo(
    () =>
      orders.filter(
        (o) => o.payment_status === "pending" && o.order_status !== "cancelled"
      ).length,
    [orders]
  );

  const pendingMinor = useMemo(
    () =>
      orders
        .filter(
          (o) => o.payment_status === "pending" && o.order_status !== "cancelled"
        )
        .reduce((sum, o) => sum + Number(o.total_minor ?? 0), 0),
    [orders]
  );

  async function runAction(
    orderId: string,
    body: Record<string, unknown>,
    successMsg: string
  ) {
    setError(null);
    setNotice(null);
    setBusyOrderId(orderId);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/billing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Billing action failed.");
        return;
      }
      setNotice(
        json.journalNote ? `${successMsg} (${json.journalNote})` : successMsg
      );
      reload();
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCancelOrder(order: BillingOrder) {
    setError(null);
    setNotice(null);
    setBusyOrderId(order.id);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/orders`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, orderStatus: "cancelled" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not cancel order.");
        return;
      }
      setConfirmCancelId(null);
      setNotice(
        `Order ${order.token_number} cancelled.${
          order.table_number !== "COUNTER"
            ? ` Table ${order.table_number} will automatically return to Available if idle.`
            : ""
        }`
      );
      reload();
    } finally {
      setBusyOrderId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Unified Itemized Bills, Collections &amp; GST Invoices
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Restaurant Billing
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {pendingCount > 0 && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              {pendingCount} unpaid · {formatInrFromMinor(pendingMinor, currency)}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => reload()}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("bills")}
            className={cn(
              "rounded-full px-4 py-1.5 text-xs font-medium",
              tab === "bills"
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground"
            )}
          >
            Bills &amp; Collections ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("events")}
            className={cn(
              "rounded-full px-4 py-1.5 text-xs font-medium",
              tab === "events"
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground"
            )}
          >
            Payment Audit Trail ({events.length})
          </button>
        </div>

        {tab === "bills" && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "pending", label: `Pending Payment (${pendingCount})` },
                { id: "paid", label: "Paid" },
                { id: "needs_invoice", label: "Needs GST Bill" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBillFilter(f.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                  billFilter === f.id
                    ? "border-foreground bg-foreground/10 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-card" />
      ) : tab === "events" ? (
        <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
          {events.length === 0 ? (
            <p className="p-6 text-muted-foreground">
              No payment events recorded yet.
            </p>
          ) : (
            events.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5"
              >
                <div>
                  <span className="font-mono font-semibold uppercase">
                    {ev.provider === "sandbox_upi"
                      ? "SANDBOX UPI (TEST)"
                      : ev.provider}
                  </span>
                  <span className="mx-2 text-muted-foreground">·</span>
                  <span>{ev.event_type}</span>
                  {ev.gateway_payment_id && (
                    <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                      ({ev.gateway_payment_id})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono">
                  <span className="rounded-full border border-border px-2 py-0.5 text-[10px]">
                    {ev.status}
                  </span>
                  <strong>{formatInrFromMinor(ev.amount_minor, currency)}</strong>
                </div>
              </div>
            ))
          )}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
          No bills match the selected filter.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((o) => {
            const isBusy = busyOrderId === o.id;
            const items = o.items ?? [];
            return (
              <div
                key={o.id}
                className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold text-foreground">
                        {o.token_number}
                      </span>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        {o.table_number === "COUNTER"
                          ? "Counter"
                          : `Table ${o.table_number}`}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          o.payment_status === "paid"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : o.payment_status === "pending"
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-border bg-muted text-muted-foreground"
                        )}
                      >
                        {PAYMENT_STATUS_LABELS[o.payment_status]}
                      </span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                        {ORDER_STATUS_LABELS[o.order_status] ?? o.order_status}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      <strong className="text-foreground">{o.customer_name}</strong>
                      {o.customer_phone && o.customer_phone !== "0000000000"
                        ? ` · ${o.customer_phone}`
                        : ""}{" "}
                      · {PAYMENT_METHOD_LABELS[o.payment_method] ?? o.payment_method}{" "}
                      · <span className="font-mono">{o.order_number}</span>
                      {o.invoice_number ? ` · Invoice: ${o.invoice_number}` : ""}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-lg font-bold text-foreground">
                      {formatInrFromMinor(o.total_minor, currency)}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Sub {formatInrFromMinor(o.subtotal_minor, currency)}
                      {o.discount_minor > 0
                        ? ` · Disc -${formatInrFromMinor(o.discount_minor, currency)}`
                        : ""}
                      {" · "}GST {formatInrFromMinor(o.tax_minor, currency)}
                    </p>
                  </div>
                </div>

                {/* Full Itemized Dish Breakdown */}
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5">
                  {items.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      No line items recorded for this order.
                    </p>
                  ) : (
                    items.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-baseline justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "mr-1.5 inline-block h-2 w-2 rounded-full",
                              item.is_veg ? "bg-emerald-600" : "bg-red-600"
                            )}
                            aria-hidden="true"
                          />
                          <strong className="font-mono text-foreground">
                            {item.quantity}×
                          </strong>{" "}
                          <span className="font-medium text-foreground">
                            {item.item_name}
                          </span>
                          {item.variant_name ? (
                            <span className="text-muted-foreground">
                              {" "}
                              ({item.variant_name})
                            </span>
                          ) : null}
                          {Array.isArray(item.addons) &&
                          item.addons.length > 0 ? (
                            <span className="text-muted-foreground">
                              {" "}
                              + {item.addons.map((a) => a.name).join(", ")}
                            </span>
                          ) : null}
                          {item.notes ? (
                            <em className="ml-1.5 text-amber-700 dark:text-amber-400">
                              — {item.notes}
                            </em>
                          ) : null}
                        </div>
                        <span className="font-mono text-muted-foreground">
                          {formatInrFromMinor(item.line_total_minor, currency)}
                        </span>
                      </div>
                    ))
                  )}
                  {o.special_instructions ? (
                    <p className="border-t border-border pt-1.5 text-amber-700 dark:text-amber-400">
                      Order note: {o.special_instructions}
                    </p>
                  ) : null}
                </div>

                {/* Settlement & Invoice Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canCollect &&
                      o.payment_status === "pending" &&
                      o.order_status !== "cancelled" && (
                        <>
                          <span className="mr-1 text-[11px] text-muted-foreground">
                            Mark Paid:
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            className="h-8 rounded-full text-[11px]"
                            onClick={() =>
                              void runAction(
                                o.id,
                                {
                                  action: "collect_payment",
                                  orderId: o.id,
                                  paymentMethod: "cash",
                                },
                                `Cash collected for ${o.token_number}.`
                              )
                            }
                          >
                            Cash Paid
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            className="h-8 rounded-full text-[11px]"
                            onClick={() =>
                              void runAction(
                                o.id,
                                {
                                  action: "collect_payment",
                                  orderId: o.id,
                                  paymentMethod: "upi_counter",
                                },
                                `Counter UPI collected for ${o.token_number}.`
                              )
                            }
                          >
                            UPI Paid
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            className="h-8 rounded-full text-[11px]"
                            onClick={() =>
                              void runAction(
                                o.id,
                                {
                                  action: "collect_payment",
                                  orderId: o.id,
                                  paymentMethod: "card",
                                },
                                `Card payment collected for ${o.token_number}.`
                              )
                            }
                          >
                            Card Paid
                          </Button>
                        </>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {o.sales_order_id ? (
                      <a
                        href={`/api/w/${slug}/sales/${o.sales_order_id}/invoice`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[11px] font-medium text-background"
                      >
                        <FileText className="h-3.5 w-3.5" /> PDF Invoice
                      </a>
                    ) : (
                      canCreateInvoice &&
                      o.order_status !== "cancelled" && (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          className="h-8 rounded-full text-[11px]"
                          onClick={() =>
                            void runAction(
                              o.id,
                              { action: "generate_invoice", orderId: o.id },
                              `GST invoice generated & linked to Accounting for ${o.token_number}.`
                            )
                          }
                        >
                          Generate GST Bill
                        </Button>
                      )
                    )}

                    {canRefund && o.payment_status === "paid" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        className="h-8 rounded-full text-[11px] text-destructive"
                        onClick={() =>
                          void runAction(
                            o.id,
                            {
                              action: "refund",
                              orderId: o.id,
                              reason: "Customer refund requested at counter",
                            },
                            `Order ${o.token_number} marked refunded.`
                          )
                        }
                      >
                        Refund
                      </Button>
                    )}

                    {canCancel &&
                      o.order_status !== "served" &&
                      o.order_status !== "cancelled" &&
                      (confirmCancelId === o.id ? (
                        <div className="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-1">
                          <span className="text-[11px] font-medium text-destructive">
                            {o.sales_order_id
                              ? "Invoiced — cancel?"
                              : "Cancel order?"}
                          </span>
                          <Button
                            size="sm"
                            disabled={isBusy}
                            className="h-6 rounded-full bg-destructive px-2.5 text-[10px] text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => void handleCancelOrder(o)}
                          >
                            Yes, Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            className="h-6 rounded-full px-2 text-[10px]"
                            onClick={() => setConfirmCancelId(null)}
                          >
                            Keep
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          className="h-8 rounded-full text-[11px] text-destructive hover:bg-destructive/10"
                          onClick={() => setConfirmCancelId(o.id)}
                        >
                          Cancel Order
                        </Button>
                      ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
