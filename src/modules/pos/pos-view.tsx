"use client";

import { useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface PosSessionRow {
  id: string;
  session_number: string;
  branch_name: string;
  cashier_name: string;
  opening_cash_minor: number;
  total_sales_minor: number;
  status: "open" | "closed";
  opened_at: string;
}

interface PosTxnRow {
  id: string;
  receipt_number: string;
  customer_name: string;
  payment_method: string;
  total_minor: number;
  created_at: string;
}

interface PosProductRow {
  id: string;
  sku: string;
  name: string;
  barcode: string;
  selling_price: number;
  stock_quantity: number;
  unit: string;
}

export function PosView({
  slug,
  config,
  canWrite,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    sessions: PosSessionRow[];
    transactions: PosTxnRow[];
    products: PosProductRow[];
  }>(`/api/w/${slug}/pos`);

  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [branchName, setBranchName] = useState("Main Showroom Counter");
  const [cashierName, setCashierName] = useState("");
  const [openingCash, setOpeningCash] = useState("2000");

  const [searchTerm, setSearchTerm] = useState("");
  const [cart, setCart] = useState<{ productId: string; name: string; unitPrice: number; qty: number }[]>([]);
  const [customerName, setCustomerName] = useState("Walk-in Customer");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "cash" | "card" | "split">("upi");
  const [gstRate, setGstRate] = useState("18");
  const [discount, setDiscount] = useState("0");

  if (loading && !data) return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;

  const sessions = data?.sessions ?? [];
  const openSession = sessions.find((s) => s.status === "open");
  const transactions = data?.transactions ?? [];
  const products = data?.products ?? [];
  const currency = config.business.currency;

  const filteredProducts = products.filter((p) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode || "").toLowerCase().includes(q)
    );
  });

  const cartSubtotal = cart.reduce((s, c) => s + c.qty * c.unitPrice, 0);
  const disc = Math.min(Math.max(0, Number(discount) || 0), cartSubtotal);
  const gstAmt = Number((((cartSubtotal - disc) * (Number(gstRate) || 0)) / 100).toFixed(2));
  const cartTotal = Number((cartSubtotal - disc + gstAmt).toFixed(2));

  function addToCart(p: PosProductRow) {
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === p.id);
      if (existing) {
        return prev.map((c) => (c.productId === p.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { productId: p.id, name: p.name, unitPrice: Number(p.selling_price ?? 0), qty: 1 }];
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Retail Counter &amp; Register · {config.business.name}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Point of Sale (POS)
          </h1>
        </div>
        {openSession ? (
          <div className="flex items-center gap-3 text-xs">
            <span className="rounded-full bg-emerald-500/15 px-3 py-1 font-mono text-emerald-700 dark:text-emerald-300">
              {openSession.session_number} OPEN · {currency} {(openSession.total_sales_minor / 100).toFixed(2)}
            </span>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const res = await fetch(`/api/w/${slug}/pos`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "close_session",
                      sessionId: openSession.id,
                      closingCash: (openSession.opening_cash_minor + openSession.total_sales_minor) / 100,
                    }),
                  });
                  setBusy(false);
                  if (res.ok) {
                    setNotice(`Closed POS register ${openSession.session_number}.`);
                    reload();
                  }
                }}
              >
                Close Register
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {error && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">{notice}</div>}

      {!openSession && canWrite && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const res = await fetch(`/api/w/${slug}/pos`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "open_session",
                branchName,
                cashierName,
                openingCash: Number(openingCash) || 0,
              }),
            });
            const json = await res.json();
            setBusy(false);
            if (!res.ok) {
              setError(json.error ?? "Failed to open POS register.");
              return;
            }
            setNotice(`Opened register ${json.session?.session_number ?? ""}.`);
            reload();
          }}
          className="rounded-2xl border border-border bg-card p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold">Open Counter Session</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input required value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="Branch / Counter" />
            <Input required value={cashierName} onChange={(e) => setCashierName(e.target.value)} placeholder="Cashier name" />
            <Input type="number" min="0" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} placeholder="Opening cash float" />
          </div>
          <Button type="submit" size="sm" disabled={busy}>Open POS Session</Button>
        </form>
      )}

      {openSession && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <Input
              placeholder="Scan barcode or search SKU / product name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredProducts.slice(0, 12).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={p.stock_quantity <= 0 || !canWrite}
                  onClick={() => addToCart(p)}
                  className="rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:border-foreground/40 disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground">{p.sku}</span>
                    <span className="font-mono text-[11px]">{p.stock_quantity} left</span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-foreground truncate">{p.name}</p>
                  <p className="mt-1 font-mono text-xs font-semibold">
                    {currency} {Number(p.selling_price ?? 0).toFixed(2)}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-border bg-card p-5 space-y-4">
            <h2 className="text-sm font-semibold">Current Bill</h2>
            <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer name" />

            <div className="divide-y divide-border text-xs max-h-60 overflow-y-auto">
              {cart.length === 0 ? (
                <p className="py-6 text-center text-muted-foreground">Tap any item on the left to add to bill.</p>
              ) : (
                cart.map((c) => (
                  <div key={c.productId} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-medium">{c.name}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{c.qty} × {c.unitPrice.toFixed(2)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{(c.qty * c.unitPrice).toFixed(2)}</span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setCart((prev) => prev.filter((x) => x.productId !== c.productId))}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as "upi" | "cash" | "card" | "split")}>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="split">Split</option>
              </select>
              <Input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Discount" />
              <Input type="number" min="0" max="28" value={gstRate} onChange={(e) => setGstRate(e.target.value)} placeholder="GST %" />
            </div>

            <div className="border-t border-border pt-3 flex items-center justify-between font-mono text-sm font-semibold">
              <span>Payable</span>
              <span>{currency} {cartTotal.toFixed(2)}</span>
            </div>

            <Button
              type="button"
              className="w-full"
              disabled={busy || cart.length === 0 || !canWrite}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const res = await fetch(`/api/w/${slug}/pos`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "checkout",
                    sessionId: openSession.id,
                    customerName,
                    paymentMethod,
                    discount: Number(discount) || 0,
                    gstRate: Number(gstRate) || 0,
                    items: cart.map((c) => ({ productId: c.productId, qty: c.qty })),
                  }),
                });
                const json = await res.json();
                setBusy(false);
                if (!res.ok) {
                  setError(json.error ?? "Checkout failed.");
                  return;
                }
                setCart([]);
                setDiscount("0");
                setNotice(`Receipt ${json.checkout?.receipt_number ?? ""} paid & inventory updated.`);
                reload();
              }}
            >
              Complete Sale &amp; Issue Receipt
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Recent Counter Receipts ({transactions.length})</div>
        <div className="divide-y divide-border text-xs">
          {transactions.length === 0 ? (
            <p className="p-6 text-muted-foreground">No POS receipts recorded yet.</p>
          ) : (
            transactions.map((t) => (
              <div key={t.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <p className="font-mono font-medium">{t.receipt_number} · {t.customer_name}</p>
                  <p className="text-muted-foreground uppercase">{t.payment_method}</p>
                </div>
                <span className="font-mono font-semibold">{currency} {(t.total_minor / 100).toFixed(2)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
