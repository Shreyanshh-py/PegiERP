"use client";

import { useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  stock_quantity: number;
  unit: string;
}

interface BomRow {
  id: string;
  code: string;
  name: string;
  finished_product_id: string;
  output_qty: number;
  bom_lines: {
    id: string;
    raw_product_id: string;
    qty_per_batch: number;
    scrap_pct: number;
  }[];
}

interface WorkCenterRow {
  id: string;
  code: string;
  name: string;
  capacity_per_day: number;
  hourly_cost_minor: number;
}

interface WorkOrderRow {
  id: string;
  wo_number: string;
  bom_id: string;
  finished_product_id: string;
  planned_qty: number;
  produced_qty: number;
  scrap_qty: number;
  status: string;
  qc_status: string;
  scheduled_date: string | null;
}

export function ProductionView({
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
  const { data, loading, error, setError, reload } = useErpResource<{
    boms: BomRow[];
    workCenters: WorkCenterRow[];
    workOrders: WorkOrderRow[];
    products: ProductOption[];
    warehouses: { id: string; name: string; code: string }[];
  }>(`/api/w/${slug}/production`);

  const [tab, setTab] = useState<"orders" | "boms" | "centers">("orders");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Work Center state
  const [wcCode, setWcCode] = useState("");
  const [wcName, setWcName] = useState("");
  const [wcCap, setWcCap] = useState("100");
  const [wcCost] = useState("500");

  // BOM state
  const [bomCode, setBomCode] = useState("");
  const [bomName, setBomName] = useState("");
  const [bomFinishedId, setBomFinishedId] = useState("");
  const [bomOutputQty, setBomOutputQty] = useState("1");
  const [bomRawId, setBomRawId] = useState("");
  const [bomRawQty, setBomRawQty] = useState("2");
  const [bomScrapPct, setBomScrapPct] = useState("0");

  // Work Order state
  const [woBomId, setWoBomId] = useState("");
  const [woWcId, setWoWcId] = useState("");
  const [woWhId, setWoWhId] = useState("");
  const [woQty, setWoQty] = useState("10");

  async function postProd(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/production`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Manufacturing operation failed.");
        return false;
      }
      setNotice(msg);
      reload();
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  const products = data?.products ?? [];
  const boms = data?.boms ?? [];
  const workCenters = data?.workCenters ?? [];
  const workOrders = data?.workOrders ?? [];
  const warehouses = data?.warehouses ?? [];

  const prodName = (id: string) => {
    const p = products.find((x) => x.id === id);
    return p ? `${p.sku} — ${p.name}` : id;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Manufacturing &amp; BOM · {config.business.name}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Production &amp; Work Orders
          </h1>
        </div>
        <div className="flex gap-4 text-xs font-mono text-muted-foreground">
          <span>BOMs: <strong className="text-foreground">{boms.length}</strong></span>
          <span>Work Orders: <strong className="text-foreground">{workOrders.length}</strong></span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "orders", label: `Work Orders & QC (${workOrders.length})` },
          { id: "boms", label: `Bills of Materials (${boms.length})` },
          { id: "centers", label: `Work Centers (${workCenters.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as "orders" | "boms" | "centers")}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
              tab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "orders" && (
        <div className="space-y-6">
          {canWrite && boms.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await postProd(
                  {
                    action: "create_work_order",
                    bomId: woBomId || boms[0]?.id,
                    workCenterId: woWcId || null,
                    warehouseId: woWhId || null,
                    plannedQty: Number(woQty) || 1,
                  },
                  "Work order scheduled."
                );
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold">Schedule Manufacturing Work Order</h2>
              <div className="grid gap-3 sm:grid-cols-4">
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={woBomId || boms[0]?.id || ""}
                  onChange={(e) => setWoBomId(e.target.value)}
                >
                  {boms.map((b) => (
                    <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                  ))}
                </select>
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={woWcId}
                  onChange={(e) => setWoWcId(e.target.value)}
                >
                  <option value="">Work Center (Optional)</option>
                  {workCenters.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
                <select
                  className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={woWhId || warehouses[0]?.id || ""}
                  onChange={(e) => setWoWhId(e.target.value)}
                >
                  <option value="">Warehouse</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
                <Input type="number" min="1" required value={woQty} onChange={(e) => setWoQty(e.target.value)} placeholder="Planned qty" />
              </div>
              <Button type="submit" size="sm" disabled={busy}>Create Work Order</Button>
            </form>
          )}

          {boms.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-xs text-muted-foreground">
              Create your first Bill of Materials (BOM) under the <strong>Bills of Materials</strong> tab before scheduling a Work Order.
            </div>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Work Orders</div>
            <div className="divide-y divide-border text-xs">
              {workOrders.length === 0 ? (
                <p className="p-6 text-muted-foreground">No work orders scheduled yet.</p>
              ) : (
                workOrders.map((wo) => (
                  <div key={wo.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="font-mono font-semibold text-foreground">{wo.wo_number} · {prodName(wo.finished_product_id)}</p>
                      <p className="text-muted-foreground">
                        Planned: {wo.planned_qty} · Produced: {wo.produced_qty} · Scrap: {wo.scrap_qty} · QC: {wo.qc_status}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] uppercase">{wo.status}</span>
                      {canWrite && wo.status === "planned" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void postProd(
                              { action: "start_work_order", workOrderId: wo.id },
                              `Started ${wo.wo_number}.`
                            )
                          }
                        >
                          Start Run
                        </Button>
                      )}
                      {canApprove && (wo.status === "planned" || wo.status === "in_progress") && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void postProd(
                              {
                                action: "complete_work_order",
                                workOrderId: wo.id,
                                producedQty: wo.planned_qty,
                                scrapQty: 0,
                                qcStatus: "passed",
                              },
                              `Completed ${wo.wo_number}: raw materials consumed and finished goods stocked.`
                            )
                          }
                        >
                          Complete &amp; QC Pass
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "boms" && (
        <div className="space-y-6">
          {canWrite && products.length >= 2 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const finId = bomFinishedId || products[0]?.id;
                const rawId = bomRawId || products[1]?.id || products[0]?.id;
                const ok = await postProd(
                  {
                    action: "create_bom",
                    code: bomCode,
                    name: bomName,
                    finishedProductId: finId,
                    outputQty: Number(bomOutputQty) || 1,
                    lines: [
                      {
                        rawProductId: rawId,
                        qtyPerBatch: Number(bomRawQty) || 1,
                        scrapPct: Number(bomScrapPct) || 0,
                      },
                    ],
                  },
                  "Bill of Materials saved."
                );
                if (ok) {
                  setBomCode("");
                  setBomName("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold">Create Bill of Materials (BOM)</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">BOM Code</Label>
                  <Input required placeholder="BOM-SHIRT-01" value={bomCode} onChange={(e) => setBomCode(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Recipe / BOM Name</Label>
                  <Input required placeholder="Cotton Slim Shirt Assembly" value={bomName} onChange={(e) => setBomName(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Finished Product</Label>
                  <select
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                    value={bomFinishedId || products[0]?.id || ""}
                    onChange={(e) => setBomFinishedId(e.target.value)}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Raw Material Input</Label>
                  <select
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                    value={bomRawId || products[1]?.id || products[0]?.id || ""}
                    onChange={(e) => setBomRawId(e.target.value)}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.sku} — {p.name} (Stock: {p.stock_quantity})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Raw Qty Needed per Batch</Label>
                  <Input type="number" min="1" required value={bomRawQty} onChange={(e) => setBomRawQty(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Finished Output Qty / Scrap %</Label>
                  <div className="flex gap-2">
                    <Input type="number" min="1" value={bomOutputQty} onChange={(e) => setBomOutputQty(e.target.value)} />
                    <Input type="number" min="0" max="100" value={bomScrapPct} onChange={(e) => setBomScrapPct(e.target.value)} />
                  </div>
                </div>
              </div>
              <Button type="submit" size="sm" disabled={busy}>Save BOM</Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Bills of Materials</div>
            <div className="divide-y divide-border text-xs">
              {boms.length === 0 ? (
                <p className="p-6 text-muted-foreground">No BOM recipes defined yet.</p>
              ) : (
                boms.map((b) => (
                  <div key={b.id} className="px-5 py-3.5 space-y-1">
                    <p className="font-semibold text-foreground">{b.code} — {b.name} (Outputs {b.output_qty})</p>
                    <p className="text-muted-foreground">Finished SKU: {prodName(b.finished_product_id)}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Inputs: {b.bom_lines.map((l) => `${prodName(l.raw_product_id)} × ${l.qty_per_batch}`).join(" + ")}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "centers" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postProd(
                  {
                    action: "create_work_center",
                    code: wcCode,
                    name: wcName,
                    capacityPerDay: Number(wcCap) || 100,
                    hourlyCost: Number(wcCost) || 0,
                  },
                  "Work center added."
                );
                if (ok) {
                  setWcCode("");
                  setWcName("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 grid gap-3 sm:grid-cols-5 items-end"
            >
              <Input required placeholder="Code (WC-01)" value={wcCode} onChange={(e) => setWcCode(e.target.value)} />
              <Input required placeholder="Work center name" value={wcName} onChange={(e) => setWcName(e.target.value)} className="sm:col-span-2" />
              <Input type="number" min="1" placeholder="Daily capacity" value={wcCap} onChange={(e) => setWcCap(e.target.value)} />
              <Button type="submit" size="sm" disabled={busy}>Add Work Center</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="divide-y divide-border text-xs">
              {workCenters.length === 0 ? (
                <p className="p-6 text-muted-foreground">No work centers configured yet.</p>
              ) : (
                workCenters.map((wc) => (
                  <div key={wc.id} className="flex items-center justify-between px-5 py-3">
                    <span className="font-medium">{wc.code} — {wc.name}</span>
                    <span className="font-mono text-muted-foreground">{wc.capacity_per_day} units/day</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
