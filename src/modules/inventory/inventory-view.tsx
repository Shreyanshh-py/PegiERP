"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableCustomFields } from "@/components/erp/custom-fields-inputs";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  warehouse_id: string | null;
  cost_price: number;
  selling_price: number;
  stock_quantity: number;
  reorder_level: number;
  custom_fields: Record<string, unknown>;
}

interface WarehouseRow {
  id: string;
  name: string;
  code: string;
  location: string;
}

interface WarehouseStockRow {
  id: string;
  warehouse_id: string;
  product_id: string;
  on_hand_qty: number;
  reserved_qty: number;
  bin_location: string;
}

interface StockBatchRow {
  id: string;
  product_id: string;
  warehouse_id: string | null;
  lot_number: string;
  serial_number: string;
  expiry_date: string | null;
  quantity: number;
}

interface StockTransferRow {
  id: string;
  transfer_number: string;
  from_warehouse_id: string;
  to_warehouse_id: string;
  status: string;
  items: { sku?: string; name?: string; qty?: number }[];
  notes: string;
}

interface StockAuditRow {
  id: string;
  audit_number: string;
  product_id: string;
  expected_qty: number;
  counted_qty: number;
  variance_qty: number;
  reason: string;
}

interface ReorderSuggestion {
  productId: string;
  sku: string;
  name: string;
  currentStock: number;
  reorderLevel: number;
  suggestedOrderQty: number;
}

interface StockMovementRow {
  id: string;
  movement_type: string;
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reference_type: string;
  notes: string;
  created_at: string;
}

export function InventoryView({
  slug,
  config,
  canWrite,
  mode = "inventory",
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
  mode?: "inventory" | "warehouses";
}) {
  const {
    data,
    loading,
    error,
    setError,
    reload,
  } = useErpResource<{
    products: ProductRow[];
    warehouses: WarehouseRow[];
    movements: StockMovementRow[];
    warehouseStock?: WarehouseStockRow[];
    batches?: StockBatchRow[];
    transfers?: StockTransferRow[];
    audits?: StockAuditRow[];
    reorderSuggestions?: ReorderSuggestion[];
  }>(`/api/w/${slug}/inventory`);

  const products = data?.products ?? [];
  const warehouses = data?.warehouses ?? [];
  const movements = data?.movements ?? [];
  const warehouseStock = data?.warehouseStock ?? [];
  const batches = data?.batches ?? [];
  const transfers = data?.transfers ?? [];
  const audits = data?.audits ?? [];
  const reorderSuggestions = data?.reorderSuggestions ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<"main" | "transfers" | "batches" | "audits">("main");

  // Transfer, Batch & Audit form states
  const [trfFromWh, setTrfFromWh] = useState("");
  const [trfToWh, setTrfToWh] = useState("");
  const [trfProduct, setTrfProduct] = useState("");
  const [trfQty, setTrfQty] = useState("1");
  const [trfNotes, setTrfNotes] = useState("");

  const [batchProd, setBatchProd] = useState("");
  const [batchWh, setBatchWh] = useState("");
  const [batchLot, setBatchLot] = useState("");
  const [batchSerial, setBatchSerial] = useState("");
  const [batchExpiry, setBatchExpiry] = useState("");
  const [batchQty, setBatchQty] = useState("10");

  const [auditProd, setAuditProd] = useState("");
  const [auditCounted, setAuditCounted] = useState("0");
  const [auditReason, setAuditReason] = useState("Physical cycle count");

  // Add Product form state
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("General");
  const [unit, setUnit] = useState("pcs");
  const [warehouseId, setWarehouseId] = useState("");
  const [costPrice, setCostPrice] = useState("0");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [stockQuantity, setStockQuantity] = useState("0");
  const [reorderLevel, setReorderLevel] = useState("10");
  const [customFields, setCustomFields] = useState<
    Record<string, string | number | boolean>
  >({});

  // Warehouse form state
  const [whName, setWhName] = useState("");
  const [whCode, setWhCode] = useState("");
  const [whLocation, setWhLocation] = useState("");

  // Stock adjustment state
  const [adjustProductId, setAdjustProductId] = useState("");
  const [adjustType, setAdjustType] = useState<"in" | "out" | "adjustment">("in");
  const [adjustQty, setAdjustQty] = useState("1");
  const [adjustNotes, setAdjustNotes] = useState("");

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_product",
        sku,
        name,
        category,
        unit,
        warehouseId: warehouseId || null,
        costPrice: Number(costPrice),
        sellingPrice: Number(sellingPrice),
        stockQuantity: Number(stockQuantity),
        reorderLevel: Number(reorderLevel),
        customFields,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to add product.");
      return;
    }

    setSku("");
    setName("");
    setStockQuantity("0");
    setCustomFields({});
    setNotice("Product added to inventory.");
    reload();
  }

  async function handleTransferStock(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const fromId = trfFromWh || warehouses[0]?.id;
    const toId = trfToWh || warehouses[1]?.id;
    const prodId = trfProduct || products[0]?.id;
    if (!fromId || !toId || !prodId) {
      setError("Select source warehouse, destination warehouse, and product.");
      return;
    }
    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "transfer_stock",
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        productId: prodId,
        quantity: Number(trfQty),
        notes: trfNotes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Transfer failed.");
      return;
    }
    setTrfQty("1");
    setTrfNotes("");
    setNotice(`Transfer ${json.transfer?.transfer_number ?? ""} completed.`);
    reload();
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const prodId = batchProd || products[0]?.id;
    if (!prodId) return;
    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_batch",
        productId: prodId,
        warehouseId: batchWh || null,
        lotNumber: batchLot,
        serialNumber: batchSerial,
        expiryDate: batchExpiry || null,
        quantity: Number(batchQty),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to log batch.");
      return;
    }
    setBatchLot("");
    setBatchSerial("");
    setNotice(`Lot ${json.batch?.lot_number ?? ""} saved.`);
    reload();
  }

  async function handleRecordAudit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const prodId = auditProd || products[0]?.id;
    if (!prodId) return;
    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "record_audit",
        productId: prodId,
        countedQty: Number(auditCounted),
        reason: auditReason,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to save audit.");
      return;
    }
    setNotice(`Cycle audit ${json.audit?.audit_number ?? ""} recorded.`);
    reload();
  }

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_warehouse",
        name: whName,
        code: whCode,
        location: whLocation,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to add warehouse.");
      return;
    }

    setWhName("");
    setWhCode("");
    setWhLocation("");
    setNotice("Warehouse added.");
    reload();
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const targetId = adjustProductId || products[0]?.id;
    if (!targetId) {
      setError("Create a product first before adjusting stock.");
      return;
    }

    const res = await fetch(`/api/w/${slug}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "adjust_stock",
        productId: targetId,
        movementType: adjustType,
        quantity: Number(adjustQty),
        notes: adjustNotes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to adjust stock.");
      return;
    }

    setAdjustNotes("");
    setNotice(
      `Stock updated: ${json.adjustment.name} is now ${json.adjustment.new_stock}.`
    );
    reload();
  }

  async function handleDeleteProduct(id: string) {
    setError(null);
    const res = await fetch(`/api/w/${slug}/inventory?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json.error ?? "Unable to delete product.");
      return;
    }
    reload();
  }

  const productCustomCols: ErpColumn<ProductRow>[] = config.customFields
    .filter((f) => f.entity === "products")
    .map((f) => ({
      key: `cf_${f.key}`,
      header: f.label,
      render: (row) => String(row.custom_fields?.[f.key] ?? "—"),
    }));

  const productColumns: ErpColumn<ProductRow>[] = [
    { key: "sku", header: "SKU", mono: true, render: (r) => r.sku },
    { key: "name", header: "Product", render: (r) => r.name },
    { key: "category", header: "Category", render: (r) => r.category },
    ...productCustomCols,
    {
      key: "cost",
      header: "Cost",
      align: "right",
      mono: true,
      render: (r) => `${config.business.currency} ${Number(r.cost_price).toFixed(2)}`,
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      mono: true,
      render: (r) =>
        `${config.business.currency} ${Number(r.selling_price).toFixed(2)}`,
    },
    {
      key: "stock",
      header: "On hand",
      align: "right",
      mono: true,
      render: (r) => (
        <span
          className={
            r.stock_quantity <= r.reorder_level
              ? "font-semibold text-[#D97706]"
              : "text-foreground"
          }
        >
          {r.stock_quantity} {r.unit}
        </span>
      ),
    },
    ...(canWrite
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            render: (r: ProductRow) => (
              <button
                type="button"
                onClick={() => handleDeleteProduct(r.id)}
                className="text-xs text-muted-foreground hover:text-red-600 cursor-pointer"
              >
                Delete
              </button>
            ),
          },
        ]
      : []),
  ];

  const warehouseColumns: ErpColumn<WarehouseRow>[] = [
    { key: "code", header: "Code", mono: true, render: (w) => w.code },
    { key: "name", header: "Warehouse", render: (w) => w.name },
    { key: "location", header: "Location", render: (w) => w.location || "—" },
  ];

  const movementColumns: ErpColumn<StockMovementRow>[] = [
    {
      key: "type",
      header: "Type",
      mono: true,
      render: (m) => m.movement_type.toUpperCase(),
    },
    { key: "qty", header: "Qty", align: "right", mono: true, render: (m) => m.quantity },
    {
      key: "delta",
      header: "Before → After",
      mono: true,
      render: (m) => `${m.previous_stock} → ${m.new_stock}`,
    },
    { key: "ref", header: "Reference", render: (m) => m.reference_type },
    { key: "notes", header: "Notes", render: (m) => m.notes || "—" },
  ];

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "main", label: mode === "warehouses" ? "Warehouses" : "Catalog & Movements" },
          { id: "transfers", label: `Transfers & Godowns (${transfers.length})` },
          { id: "batches", label: `Batches & Expiry (${batches.length})` },
          { id: "audits", label: `Audits & Reorder (${reorderSuggestions.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as "main" | "transfers" | "batches" | "audits")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              subTab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "transfers" && (
        <div className="space-y-6">
          {canWrite && warehouses.length >= 2 && products.length > 0 && (
            <form onSubmit={handleTransferStock} className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Inter-Warehouse Stock Transfer</h2>
              <div className="grid gap-3 sm:grid-cols-4">
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={trfFromWh || warehouses[0]?.id || ""}
                  onChange={(e) => setTrfFromWh(e.target.value)}
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>From: {w.name} ({w.code})</option>
                  ))}
                </select>
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={trfToWh || warehouses[1]?.id || ""}
                  onChange={(e) => setTrfToWh(e.target.value)}
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>To: {w.name} ({w.code})</option>
                  ))}
                </select>
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={trfProduct || products[0]?.id || ""}
                  onChange={(e) => setTrfProduct(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                  ))}
                </select>
                <Input type="number" min="1" required value={trfQty} onChange={(e) => setTrfQty(e.target.value)} placeholder="Qty" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Input className="flex-1" placeholder="Transfer note / E-Way ref" value={trfNotes} onChange={(e) => setTrfNotes(e.target.value)} />
                <Button type="submit" size="sm">Execute Transfer</Button>
              </div>
            </form>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Per-Warehouse Stock Balances</div>
              <div className="divide-y divide-border text-xs">
                {warehouseStock.length === 0 ? (
                  <p className="p-5 text-muted-foreground">Assign SKUs or run a transfer to populate per-godown balances.</p>
                ) : (
                  warehouseStock.map((ws) => {
                    const wh = warehouses.find((w) => w.id === ws.warehouse_id);
                    const prod = products.find((p) => p.id === ws.product_id);
                    return (
                      <div key={ws.id} className="flex items-center justify-between px-5 py-3">
                        <div>
                          <p className="font-medium text-foreground">{prod?.name ?? ws.product_id}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">{wh?.name ?? ws.warehouse_id}</p>
                        </div>
                        <span className="font-mono font-semibold">{ws.on_hand_qty} on hand</span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Completed Transfers</div>
              <div className="divide-y divide-border text-xs">
                {transfers.length === 0 ? (
                  <p className="p-5 text-muted-foreground">No warehouse transfers recorded yet.</p>
                ) : (
                  transfers.map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-mono font-medium">{tr.transfer_number}</p>
                        <p className="text-muted-foreground">{tr.items.map((i) => `${i.name ?? i.sku} × ${i.qty}`).join(", ")}</p>
                      </div>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] uppercase">{tr.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === "batches" && (
        <div className="space-y-6">
          {canWrite && products.length > 0 && (
            <form onSubmit={handleCreateBatch} className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Log Batch / Lot / Serial / Expiry</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={batchProd || products[0]?.id || ""}
                  onChange={(e) => setBatchProd(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                  ))}
                </select>
                <Input required placeholder="Lot / Batch #" value={batchLot} onChange={(e) => setBatchLot(e.target.value)} />
                <Input placeholder="Serial # (optional)" value={batchSerial} onChange={(e) => setBatchSerial(e.target.value)} />
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={batchWh}
                  onChange={(e) => setBatchWh(e.target.value)}
                >
                  <option value="">Warehouse (Optional)</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
                <Input type="date" value={batchExpiry} onChange={(e) => setBatchExpiry(e.target.value)} title="Expiry Date" />
                <Input type="number" min="0" required value={batchQty} onChange={(e) => setBatchQty(e.target.value)} placeholder="Qty" />
              </div>
              <Button type="submit" size="sm">Save Batch / Lot</Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Batch &amp; Expiry Traceability</div>
            <div className="divide-y divide-border text-xs">
              {batches.length === 0 ? (
                <p className="p-5 text-muted-foreground">No batch lots recorded yet.</p>
              ) : (
                batches.map((b) => {
                  const prod = products.find((p) => p.id === b.product_id);
                  return (
                    <div key={b.id} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-mono font-medium">{b.lot_number} {b.serial_number ? `· SN: ${b.serial_number}` : ""}</p>
                        <p className="text-muted-foreground">{prod?.name ?? b.product_id}</p>
                      </div>
                      <div className="text-right font-mono">
                        <p className="font-semibold">{b.quantity} units</p>
                        <p className="text-[11px] text-muted-foreground">{b.expiry_date ? `Exp: ${b.expiry_date}` : "No expiry"}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "audits" && (
        <div className="space-y-6">
          {canWrite && products.length > 0 && (
            <form onSubmit={handleRecordAudit} className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Physical Cycle Count Audit</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={auditProd || products[0]?.id || ""}
                  onChange={(e) => setAuditProd(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name} (Expected: {p.stock_quantity})</option>
                  ))}
                </select>
                <Input type="number" min="0" required value={auditCounted} onChange={(e) => setAuditCounted(e.target.value)} placeholder="Counted Qty" />
                <Input value={auditReason} onChange={(e) => setAuditReason(e.target.value)} placeholder="Audit note" />
              </div>
              <Button type="submit" size="sm">Record Count &amp; Reconcile</Button>
            </form>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Reorder Suggestions ({reorderSuggestions.length})</div>
              <div className="divide-y divide-border text-xs">
                {reorderSuggestions.length === 0 ? (
                  <p className="p-5 text-muted-foreground">All SKUs are above reorder thresholds.</p>
                ) : (
                  reorderSuggestions.map((s) => (
                    <div key={s.productId} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium">{s.name}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{s.sku} · On hand {s.currentStock} / Reorder ≤ {s.reorderLevel}</p>
                      </div>
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold">
                        Order +{s.suggestedOrderQty}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Recent Cycle Audits</div>
              <div className="divide-y divide-border text-xs">
                {audits.length === 0 ? (
                  <p className="p-5 text-muted-foreground">No physical audits logged yet.</p>
                ) : (
                  audits.map((a) => (
                    <div key={a.id} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-mono font-medium">{a.audit_number}</p>
                        <p className="text-muted-foreground">{a.reason}</p>
                      </div>
                      <span className="font-mono">
                        {a.expected_qty} → {a.counted_qty} ({a.variance_qty >= 0 ? "+" : ""}{a.variance_qty})
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === "main" && (mode === "warehouses" ? (
        <>
          {canWrite ? (
            <form
              data-tour="warehouses-create"
              onSubmit={handleCreateWarehouse}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-foreground">
                Add warehouse
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wh-code">Code</Label>
                  <Input
                    id="wh-code"
                    required
                    placeholder="WH-SURAT"
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wh-name">Warehouse name</Label>
                  <Input
                    id="wh-name"
                    required
                    placeholder="Surat Central Hub"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wh-loc">City / Address</Label>
                  <Input
                    id="wh-loc"
                    placeholder="Surat, Gujarat"
                    value={whLocation}
                    onChange={(e) => setWhLocation(e.target.value)}
                  />
                </div>
              </div>
              <Button type="submit" size="sm">
                Save warehouse
              </Button>
            </form>
          ) : null}

          <div data-tour="warehouses-table">
            <ConfigurableDataTable
              columns={warehouseColumns}
              rows={warehouses}
              rowKey={(w) => w.id}
              emptyTitle="No warehouses added yet"
              emptyDescription="Create your first warehouse location above."
            />
          </div>
        </>
      ) : (
        <>
          {canWrite ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                data-tour="inventory-create-product"
                onSubmit={handleCreateProduct}
                className="rounded-2xl border border-border bg-card p-5 space-y-4 lg:col-span-7"
              >
                <h2 className="text-sm font-semibold text-foreground">
                  Add product / SKU
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-sku">SKU</Label>
                    <Input
                      id="prod-sku"
                      required
                      placeholder="UT-COT-240"
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="prod-name">Product name</Label>
                    <Input
                      id="prod-name"
                      required
                      placeholder="Combed Cotton Twill"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-cat">Category</Label>
                    <Input
                      id="prod-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-unit">Unit</Label>
                    <Input
                      id="prod-unit"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-wh">Warehouse</Label>
                    <select
                      id="prod-wh"
                      value={warehouseId}
                      onChange={(e) => setWarehouseId(e.target.value)}
                      className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground"
                    >
                      <option value="">Default</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-cost">Cost price</Label>
                    <Input
                      id="prod-cost"
                      type="number"
                      step="0.01"
                      min="0"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-sell">Selling price</Label>
                    <Input
                      id="prod-sell"
                      type="number"
                      step="0.01"
                      min="0"
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-qty">Opening stock</Label>
                    <Input
                      id="prod-qty"
                      type="number"
                      min="0"
                      value={stockQuantity}
                      onChange={(e) => setStockQuantity(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-reorder">Reorder level</Label>
                    <Input
                      id="prod-reorder"
                      type="number"
                      min="0"
                      value={reorderLevel}
                      onChange={(e) => setReorderLevel(e.target.value)}
                    />
                  </div>
                </div>

                <ConfigurableCustomFields
                  config={config}
                  entity="products"
                  values={customFields}
                  onChange={setCustomFields}
                />

                <Button type="submit" size="sm">
                  Add product
                </Button>
              </form>

              <form
                data-tour="inventory-adjust-stock"
                onSubmit={handleAdjustStock}
                className="rounded-2xl border border-border bg-card p-5 space-y-4 lg:col-span-5"
              >
                <h2 className="text-sm font-semibold text-foreground">
                  Record stock movement
                </h2>
                <div className="space-y-1.5">
                  <Label htmlFor="adj-prod">Product</Label>
                  <select
                    id="adj-prod"
                    value={adjustProductId || products[0]?.id || ""}
                    onChange={(e) => setAdjustProductId(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground"
                  >
                    {products.length === 0 ? (
                      <option value="">No products available</option>
                    ) : (
                      products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name} ({p.stock_quantity})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="adj-type">Movement</Label>
                    <select
                      id="adj-type"
                      value={adjustType}
                      onChange={(e) =>
                        setAdjustType(
                          e.target.value as "in" | "out" | "adjustment"
                        )
                      }
                      className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground"
                    >
                      <option value="in">Stock In (+)</option>
                      <option value="out">Stock Out (-)</option>
                      <option value="adjustment">Set Exact Count</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="adj-qty">Quantity</Label>
                    <Input
                      id="adj-qty"
                      type="number"
                      min="1"
                      required
                      value={adjustQty}
                      onChange={(e) => setAdjustQty(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adj-notes">Notes</Label>
                  <Input
                    id="adj-notes"
                    placeholder="Reason for adjustment"
                    value={adjustNotes}
                    onChange={(e) => setAdjustNotes(e.target.value)}
                  />
                </div>

                <Button type="submit" variant="outline" size="sm">
                  Apply stock update
                </Button>
              </form>
            </div>
          ) : null}

          <div data-tour="inventory-table">
            <ConfigurableDataTable
              columns={productColumns}
              rows={products}
              rowKey={(r) => r.id}
              emptyTitle="No products in inventory"
              emptyDescription="Add your first SKU above to start tracking stock and valuations."
            />
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">
              Stock movement ledger
            </h3>
            <ConfigurableDataTable
              columns={movementColumns}
              rows={movements}
              rowKey={(m) => m.id}
              emptyTitle="No stock movements yet"
              emptyDescription="Every stock addition, sale deduction, and adjustment is logged here."
            />
          </div>
        </>
      ))}
    </div>
  );
}
