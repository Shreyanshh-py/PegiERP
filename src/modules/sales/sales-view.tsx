"use client";

import { useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { ConfigurableCustomFields } from "@/components/erp/custom-fields-inputs";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface SalesOrderItem {
  productId?: string;
  sku?: string;
  name: string;
  qty: number;
  unitPrice?: number;
  unit_price?: number;
}

interface QuotationRow {
  id: string;
  quote_number: string;
  customer_name: string;
  status: string;
  total_minor: number;
  valid_until: string | null;
}

interface SalesReturnRow {
  id: string;
  return_number: string;
  customer_name: string;
  reason: string;
  restock_items: boolean;
  refund_amount_minor: number;
}

interface SalesOrderRow {
  id: string;
  order_number: string;
  customer_id: string | null;
  customer_name: string;
  status: string;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  items: SalesOrderItem[];
  invoice_number: string | null;
  due_date: string | null;
  notes: string;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

interface CustomerOption {
  id: string;
  name: string;
  category: string;
  email?: string;
  phone?: string;
  city?: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  selling_price: number;
  stock_quantity: number;
}

interface DraftLine {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitPrice: number;
}

interface LastIssuedInvoice {
  invoiceNumber: string;
  pdfUrl: string;
  whatsappShareUrl: string | null;
  emailStatus: string;
  emailDetail: string;
  whatsappDetail: string;
}

function buildClientWhatsAppLink(params: {
  slug: string;
  companyName: string;
  currency: string;
  order: SalesOrderRow;
  phone?: string | null;
}): string {
  const digits = (params.phone ?? "").replace(/\D/g, "");
  const normalized =
    digits.length === 10 ? `91${digits}` : digits.length >= 10 ? digits : "";
  const docNo = params.order.invoice_number || params.order.order_number;
  const pdfUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/w/${encodeURIComponent(params.slug)}/sales/${params.order.id}/invoice`
      : "";
  const text = [
    `Namaste ${params.order.customer_name},`,
    `Thank you for your business with ${params.companyName}.`,
    `Invoice No: ${docNo}`,
    `Total Amount: ${params.currency} ${Number(params.order.total_amount ?? 0).toFixed(2)}`,
    pdfUrl ? `Download PDF Invoice: ${pdfUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return normalized
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function SalesView({
  slug,
  config,
  canWrite,
  canApprove,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
  canApprove: boolean;
}) {
  const {
    data,
    loading,
    error,
    setError,
    reload,
  } = useErpResource<{
    orders: SalesOrderRow[];
    customers: CustomerOption[];
    products: ProductOption[];
    quotations?: QuotationRow[];
    returns?: SalesReturnRow[];
  }>(`/api/w/${slug}/sales`);

  const orders = data?.orders ?? [];
  const customers = data?.customers ?? [];
  const products = data?.products ?? [];
  const quotations = data?.quotations ?? [];
  const returnsList = data?.returns ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [lastIssued, setLastIssued] = useState<LastIssuedInvoice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [salesTab, setSalesTab] = useState<"orders" | "quotations" | "dispatch">("orders");
  const [returnOrderId, setReturnOrderId] = useState("");
  const [returnReason, setReturnReason] = useState("Customer return");
  const [returnRestock, setReturnRestock] = useState(true);
  const [dispatchOrderId, setDispatchOrderId] = useState("");
  const [dispatchStatus, setDispatchStatus] = useState<"packed" | "dispatched" | "delivered">("dispatched");
  const [dispatchTracking, setDispatchTracking] = useState("");

  // Order & Invoice builder state
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [gstRate, setGstRate] = useState("18");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [lineQty, setLineQty] = useState("1");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [customFields, setCustomFields] = useState<
    Record<string, string | number | boolean>
  >({});

  function handleCustomerSelect(nextId: string) {
    setCustomerId(nextId);
    const match = customers.find((c) => c.id === nextId);
    if (match) {
      setCustomerName(match.name);
      setCustomerEmail(match.email ?? "");
      setCustomerPhone(match.phone ?? "");
    }
  }

  function handleAddLine() {
    const product = products.find((p) => p.id === selectedProductId);
    const qty = Math.max(1, Number(lineQty) || 1);
    if (!product) return;

    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id ? { ...l, qty: l.qty + qty } : l
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          qty,
          unitPrice: Number(product.selling_price ?? 0),
        },
      ];
    });
    setLineQty("1");
  }

  function handleRemoveLine(productId: string) {
    setLines((prev) => prev.filter((l) => l.productId !== productId));
  }

  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  const discount = Math.min(Math.max(0, Number(discountAmount) || 0), subtotal);
  const taxable = Math.max(0, subtotal - discount);
  const gstPct = Math.max(0, Number(gstRate) || 0);
  const gstAmount = Number(((taxable * gstPct) / 100).toFixed(2));
  const total = Number((taxable + gstAmount).toFixed(2));

  async function submitOrder(issueImmediately: boolean) {
    if (lines.length === 0) {
      setError("Add at least one item before generating an order or invoice.");
      return;
    }
    if (!customerName.trim()) {
      setError("Enter a customer or company billing name.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setLastIssued(null);
    try {
      const res = await fetch(`/api/w/${slug}/sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customerId || undefined,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          gstRate: gstPct,
          discountAmount: discount,
          dueDate: dueDate || undefined,
          notes,
          issueImmediately,
          items: lines,
          customFields,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create sales order.");
        return;
      }

      setLines([]);
      setDiscountAmount("0");
      setNotes("");
      setCustomFields({});

      if (issueImmediately && json.invoicePdfUrl) {
        setLastIssued({
          invoiceNumber:
            json.result?.invoice_number ?? json.order?.invoice_number ?? "Invoice",
          pdfUrl: json.invoicePdfUrl,
          whatsappShareUrl: json.whatsappShareUrl ?? null,
          emailStatus: json.delivery?.email?.status ?? "skipped_unconfigured",
          emailDetail: json.delivery?.email?.detail ?? "",
          whatsappDetail: json.delivery?.whatsapp?.detail ?? "",
        });
        setNotice(
          `Classic PDF invoice ${json.result?.invoice_number ?? ""} generated for ${config.business.name}.`
        );
      } else {
        setNotice(`Sales order ${json.order?.order_number ?? ""} saved.`);
      }
      reload();
    } catch {
      setError("Network error while creating sales order.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOrderAction(
    id: string,
    action: "approve_invoice" | "send_invoice" | "mark_paid" | "cancel"
  ) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/sales`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update sales order.");
        return;
      }

      if (action === "approve_invoice" || action === "send_invoice") {
        setLastIssued({
          invoiceNumber:
            json.result?.invoice_number ?? json.order?.invoice_number ?? "Invoice",
          pdfUrl: json.invoicePdfUrl ?? `/api/w/${slug}/sales/${id}/invoice`,
          whatsappShareUrl: json.whatsappShareUrl ?? null,
          emailStatus: json.delivery?.email?.status ?? "skipped_unconfigured",
          emailDetail: json.delivery?.email?.detail ?? "",
          whatsappDetail: json.delivery?.whatsapp?.detail ?? "",
        });
      }

      const messageMap = {
        approve_invoice: "Classic PDF invoice issued and stock updated.",
        send_invoice: "Invoice PDF prepared and delivery triggered.",
        mark_paid: "Invoice marked as paid.",
        cancel: "Sales order cancelled.",
      };
      setNotice(messageMap[action]);
      reload();
    } catch {
      setError("Network error while updating sales order.");
    }
  }

  const currency = config.business.currency;
  const customerLookup = new Map(customers.map((c) => [c.id, c]));

  const columns: ErpColumn<SalesOrderRow>[] = [
    {
      key: "number",
      header: "Order / Invoice",
      mono: true,
      render: (r) => (
        <div>
          <p className="font-medium text-foreground">{r.order_number}</p>
          <p className="text-[11px] text-muted-foreground">
            {r.invoice_number ?? "Pending invoice"}
          </p>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Buyer",
      render: (r) => {
        const cf = (r.custom_fields ?? {}) as Record<string, unknown>;
        const cust = r.customer_id ? customerLookup.get(r.customer_id) : undefined;
        const contact =
          (typeof cf._billing_email === "string" && cf._billing_email) ||
          cust?.email ||
          (typeof cf._billing_phone === "string" && cf._billing_phone) ||
          cust?.phone;
        return (
          <div>
            <p className="font-medium text-foreground">{r.customer_name}</p>
            {contact ? (
              <p className="text-[11px] text-muted-foreground">{contact}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "items",
      header: "Items",
      mono: true,
      render: (r) => `${Array.isArray(r.items) ? r.items.length : 0} line(s)`,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
          {r.status}
        </span>
      ),
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.total_amount ?? 0).toFixed(2)}`,
    },
    {
      key: "invoice_pdf",
      header: "Classic PDF & Share",
      render: (r) => {
        if (r.status === "cancelled") {
          return <span className="text-[11px] text-muted-foreground">Cancelled</span>;
        }
        const cf = (r.custom_fields ?? {}) as Record<string, unknown>;
        const cust = r.customer_id ? customerLookup.get(r.customer_id) : undefined;
        const phone =
          (typeof cf._billing_phone === "string" && cf._billing_phone) ||
          cust?.phone ||
          null;
        const waLink = buildClientWhatsAppLink({
          slug,
          companyName: config.business.name,
          currency,
          order: r,
          phone,
        });
        return (
          <div className="flex items-center gap-2.5">
            <a
              href={`/api/w/${slug}/sales/${r.id}/invoice?download=1`}
              className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60"
            >
              PDF
            </a>
            <a
              href={waLink}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60"
            >
              WhatsApp
            </a>
          </div>
        );
      },
    },
  ];

  if (canWrite || canApprove) {
    columns.push({
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) => (
        <div className="flex items-center justify-end gap-3">
          {canApprove && (r.status === "draft" || r.status === "confirmed") && (
            <button
              type="button"
              onClick={() => handleOrderAction(r.id, "approve_invoice")}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              Issue & Send
            </button>
          )}
          {salesTab === "orders" && canWrite && (r.status === "invoiced" || r.status === "paid") && (
            <button
              type="button"
              onClick={() => handleOrderAction(r.id, "send_invoice")}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              Email PDF
            </button>
          )}
          {canApprove && r.status === "invoiced" && (
            <button
              type="button"
              onClick={() => handleOrderAction(r.id, "mark_paid")}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              Mark Paid
            </button>
          )}
          {canWrite &&
            (r.status === "draft" ||
              r.status === "confirmed" ||
              r.status === "invoiced") && (
              <button
                type="button"
                onClick={() => handleOrderAction(r.id, "cancel")}
                className="text-xs text-muted-foreground hover:text-destructive"
              >
                Cancel
              </button>
            )}
        </div>
      ),
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Classic PDF Invoicing & Delivery · {config.business.name}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Sales & Invoices
          </h1>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono text-muted-foreground">
            Orders: <strong className="text-foreground">{orders.length}</strong>
          </span>
          <span className="font-mono text-muted-foreground">
            Billed Total:{" "}
            <strong className="text-foreground">
              {currency}{" "}
              {orders
                .filter((o) => o.status === "invoiced" || o.status === "paid")
                .reduce((sum, o) => sum + Number(o.total_amount ?? 0), 0)
                .toFixed(2)}
            </strong>
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "orders", label: `Orders & Invoices (${orders.length})` },
          { id: "quotations", label: `Quotations (${quotations.length})` },
          { id: "dispatch", label: `Dispatch & Returns (${returnsList.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSalesTab(t.id as "orders" | "quotations" | "dispatch")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              salesTab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {salesTab === "quotations" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-foreground">Quotations &amp; Sales Estimates</h2>
            <p className="text-xs text-muted-foreground">
              Add customer and line items in Orders &amp; Invoices or save any active draft directly as an estimate below.
            </p>
            {canWrite && lines.length > 0 && customerName.trim() && (
              <Button
                type="button"
                size="sm"
                onClick={async () => {
                  const res = await fetch(`/api/w/${slug}/sales`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "create_quotation",
                      customerId: customerId || undefined,
                      customerName: customerName.trim(),
                      customerEmail: customerEmail.trim(),
                      customerPhone: customerPhone.trim(),
                      gstRate: gstPct,
                      items: lines,
                    }),
                  });
                  const json = await res.json();
                  if (res.ok) {
                    setNotice(`Quotation ${json.quotation?.quote_number ?? ""} saved.`);
                    setLines([]);
                    reload();
                  } else {
                    setError(json.error ?? "Failed to create quotation.");
                  }
                }}
              >
                Save Current Draft as Quotation
              </Button>
            )}
            <div className="divide-y divide-border text-xs">
              {quotations.length === 0 ? (
                <p className="py-4 text-muted-foreground">No quotations yet.</p>
              ) : (
                quotations.map((q) => (
                  <div key={q.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-mono font-medium">{q.quote_number} · {q.customer_name}</p>
                      <p className="text-muted-foreground">Total: {currency} {(q.total_minor / 100).toFixed(2)} · Status: {q.status}</p>
                    </div>
                    {canWrite && q.status !== "converted" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const res = await fetch(`/api/w/${slug}/sales`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "convert_quotation", quotationId: q.id }),
                          });
                          const json = await res.json();
                          if (res.ok) {
                            setNotice(`Converted ${q.quote_number} into order ${json.order?.order_number ?? ""}.`);
                            setSalesTab("orders");
                            reload();
                          } else {
                            setError(json.error ?? "Failed to convert quotation.");
                          }
                        }}
                      >
                        Convert to Order
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {salesTab === "dispatch" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {canWrite && (
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">Delivery Challan &amp; Dispatch</h2>
                <select
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={dispatchOrderId || orders[0]?.id || ""}
                  onChange={(e) => setDispatchOrderId(e.target.value)}
                >
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>{o.order_number} — {o.customer_name}</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                    value={dispatchStatus}
                    onChange={(e) => setDispatchStatus(e.target.value as "packed" | "dispatched" | "delivered")}
                  >
                    <option value="packed">Packed</option>
                    <option value="dispatched">Dispatched</option>
                    <option value="delivered">Delivered</option>
                  </select>
                  <Input placeholder="LR / Tracking #" value={dispatchTracking} onChange={(e) => setDispatchTracking(e.target.value)} />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!orders.length}
                  onClick={async () => {
                    const targetId = dispatchOrderId || orders[0]?.id;
                    if (!targetId) return;
                    const res = await fetch(`/api/w/${slug}/sales`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "update_dispatch",
                        id: targetId,
                        dispatchStatus,
                        trackingNumber: dispatchTracking,
                      }),
                    });
                    const json = await res.json();
                    if (res.ok) {
                      setNotice(`Challan ${json.order?.delivery_challan_number ?? ""} updated.`);
                      reload();
                    } else {
                      setError(json.error ?? "Dispatch update failed.");
                    }
                  }}
                >
                  Issue Delivery Challan
                </Button>
              </div>
            )}

            {canApprove && (
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">Process Sales Return</h2>
                <select
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={returnOrderId || orders.find((o) => o.status === "invoiced" || o.status === "paid")?.id || ""}
                  onChange={(e) => setReturnOrderId(e.target.value)}
                >
                  {orders
                    .filter((o) => o.status === "invoiced" || o.status === "paid")
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.invoice_number || o.order_number} — {o.customer_name}
                      </option>
                    ))}
                </select>
                <Input value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="Return reason" />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={returnRestock} onChange={(e) => setReturnRestock(e.target.checked)} />
                  Restock returned items into inventory
                </label>
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    const target = returnOrderId || orders.find((o) => o.status === "invoiced" || o.status === "paid")?.id;
                    if (!target) {
                      setError("No invoiced or paid order selected.");
                      return;
                    }
                    const res = await fetch(`/api/w/${slug}/sales`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "process_return",
                        id: target,
                        reason: returnReason,
                        restock: returnRestock,
                      }),
                    });
                    const json = await res.json();
                    if (res.ok) {
                      setNotice(`Return ${json.salesReturn?.return_number ?? ""} processed.`);
                      reload();
                    } else {
                      setError(json.error ?? "Return failed.");
                    }
                  }}
                >
                  Confirm Return &amp; Restock
                </Button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Processed Returns ({returnsList.length})</div>
            <div className="divide-y divide-border text-xs">
              {returnsList.length === 0 ? (
                <p className="p-5 text-muted-foreground">No sales returns processed yet.</p>
              ) : (
                returnsList.map((ret) => (
                  <div key={ret.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="font-mono font-medium">{ret.return_number} · {ret.customer_name}</p>
                      <p className="text-muted-foreground">{ret.reason}</p>
                    </div>
                    <span className="font-mono font-semibold">{currency} {(ret.refund_amount_minor / 100).toFixed(2)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {salesTab === "orders" && lastIssued && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Classic Invoice Ready · {lastIssued.invoiceNumber}
            </p>
            <p className="text-sm font-medium text-foreground">
              Issued under {config.business.name}
            </p>
            <p className="text-xs text-muted-foreground">
              Email: {lastIssued.emailDetail}
            </p>
            <p className="text-xs text-muted-foreground">
              WhatsApp: {lastIssued.whatsappDetail}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" size="sm" className="rounded-full" asChild>
              <a href={`${lastIssued.pdfUrl}?download=1`}>Download PDF</a>
            </Button>
            <Button variant="outline" size="sm" className="rounded-full" asChild>
              <a href={lastIssued.pdfUrl} target="_blank" rel="noreferrer">
                Preview PDF
              </a>
            </Button>
            {lastIssued.whatsappShareUrl && (
              <Button size="sm" className="rounded-full" asChild>
                <a
                  href={lastIssued.whatsappShareUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Send via WhatsApp
                </a>
              </Button>
            )}
          </div>
        </div>
      )}

      {salesTab === "orders" && canWrite && (
        <form
          data-tour="sales-builder"
          onSubmit={(e) => {
            e.preventDefault();
            void submitOrder(false);
          }}
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Create Sales Order or Classic PDF Invoice
            </h2>
            <span className="font-mono text-[11px] text-muted-foreground">
              Seller header: {config.business.name}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="so-cust-select">Saved Customer</Label>
              <select
                id="so-cust-select"
                value={customerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Walk-in / New Buyer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.category})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="so-cust-name">Buyer Name *</Label>
              <Input
                id="so-cust-name"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Shree Ganesh Traders"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="so-cust-email">Buyer Email (for PDF)</Label>
              <Input
                id="so-cust-email"
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="accounts@buyer.in"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="so-cust-phone">Buyer WhatsApp Number</Label>
              <Input
                id="so-cust-phone"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98765 43210"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="so-gst">GST Slab</Label>
              <select
                id="so-gst"
                value={gstRate}
                onChange={(e) => setGstRate(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="0">0% (Exempt / Non-GST)</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
                <option value="28">28% GST</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="so-due">Due Date</Label>
              <Input
                id="so-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="so-discount">Discount ({currency})</Label>
              <Input
                id="so-discount"
                type="number"
                min="0"
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <p className="text-xs font-semibold text-foreground">Invoice Line Items</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <select
                  aria-label="Choose product"
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Choose SKU to add</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.name} ({currency}{" "}
                      {Number(p.selling_price).toFixed(2)} | Stock:{" "}
                      {p.stock_quantity})
                    </option>
                  ))}
                </select>
              </div>
              <Input
                type="number"
                min="1"
                value={lineQty}
                onChange={(e) => setLineQty(e.target.value)}
                placeholder="Qty"
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleAddLine}
                disabled={!selectedProductId}
                className="rounded-full"
              >
                Add Line Item
              </Button>
            </div>

            {lines.length > 0 && (
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                {lines.map((l) => (
                  <div
                    key={l.productId}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono text-muted-foreground">{l.sku}</span>{" "}
                      <span className="font-medium text-foreground">{l.name}</span>
                    </div>
                    <div className="flex items-center gap-4 font-mono tabular-nums">
                      <span>
                        {l.qty} × {currency} {l.unitPrice.toFixed(2)} ={" "}
                        <strong className="text-foreground">
                          {currency} {(l.qty * l.unitPrice).toFixed(2)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(l.productId)}
                        className="font-sans text-muted-foreground hover:text-destructive"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="so-notes">Payment Terms / Notes on Invoice</Label>
            <Input
              id="so-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="UPI / NEFT accepted · Goods once sold are subject to terms."
            />
          </div>

          <ConfigurableCustomFields
            config={config}
            entity="orders"
            values={customFields}
            onChange={setCustomFields}
          />

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-5 font-mono text-xs tabular-nums text-muted-foreground">
              <span>Subtotal: {currency} {subtotal.toFixed(2)}</span>
              {discount > 0 && (
                <span>Discount: -{currency} {discount.toFixed(2)}</span>
              )}
              {gstPct > 0 && (
                <span>GST ({gstPct}%): {currency} {gstAmount.toFixed(2)}</span>
              )}
              <span className="font-semibold text-foreground">
                Total: {currency} {total.toFixed(2)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="submit"
                variant="outline"
                disabled={submitting || lines.length === 0}
                className="rounded-full"
              >
                Save Order
              </Button>
              {canApprove && (
                <Button
                  type="button"
                  data-tour="sales-issue-btn"
                  disabled={submitting || lines.length === 0}
                  onClick={() => void submitOrder(true)}
                  className="rounded-full"
                >
                  {submitting
                    ? "Generating PDF..."
                    : "Generate & Send Invoice (PDF)"}
                </Button>
              )}
            </div>
          </div>
        </form>
      )}

      {salesTab === "orders" && (
      <div data-tour="sales-table">
        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
            Loading sales & invoice ledger...
          </div>
        ) : (
          <ConfigurableDataTable
            columns={columns}
            rows={orders}
            rowKey={(r) => r.id}
            emptyTitle="No sales orders or invoices yet"
            emptyDescription="Add products above and click Generate & Send Invoice (PDF) to prepare a classic invoice and dispatch it by Email or WhatsApp."
          />
        )}
      </div>
      )}
    </div>
  );
}
