"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableCustomFields } from "@/components/erp/custom-fields-inputs";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface PurchaseItem {
  product_id?: string | null;
  productId?: string;
  sku?: string;
  name: string;
  qty: number;
  received_qty?: number;
  unitCost?: number;
  unit_cost?: number;
}

interface PurchaseRequisitionRow {
  id: string;
  req_number: string;
  department: string;
  requested_by_name: string;
  status: string;
  items: { name: string; qty: number }[];
  notes: string;
}

interface GoodsReceiptRow {
  id: string;
  grn_number: string;
  purchase_order_id: string;
  total_received_minor: number;
  received_at: string;
}

interface ApprovalRequestRow {
  id: string;
  entity_ref: string;
  rule_name: string;
  amount_minor: number;
  status: string;
}

interface WarehouseOption {
  id: string;
  name: string;
  code: string;
}

interface PurchaseOrderRow {
  id: string;
  po_number: string;
  supplier_id: string | null;
  supplier_name: string;
  status: string;
  total_amount: number;
  items: PurchaseItem[];
  expected_date: string | null;
  received_at: string | null;
  notes: string;
}

interface SupplierRow {
  id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  city: string;
  payment_terms: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  cost_price: number;
  stock_quantity: number;
}

interface DraftPurchaseLine {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitCost: number;
}

export function PurchasesView({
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
    purchaseOrders: PurchaseOrderRow[];
    suppliers: SupplierRow[];
    products: ProductOption[];
    warehouses?: WarehouseOption[];
    requisitions?: PurchaseRequisitionRow[];
    goodsReceipts?: GoodsReceiptRow[];
    approvals?: ApprovalRequestRow[];
  }>(`/api/w/${slug}/purchases`);

  const purchaseOrders = data?.purchaseOrders ?? [];
  const suppliers = data?.suppliers ?? [];
  const products = data?.products ?? [];
  const warehouses = data?.warehouses ?? [];
  const requisitions = data?.requisitions ?? [];
  const goodsReceipts = data?.goodsReceipts ?? [];
  const approvals = data?.approvals ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [poTab, setPoTab] = useState<"orders" | "grns" | "requisitions">("orders");

  const [reqDept, setReqDept] = useState("Operations");
  const [reqByName, setReqByName] = useState("");
  const [reqItemName, setReqItemName] = useState("");
  const [reqItemQty, setReqItemQty] = useState("10");

  const [grnPoId, setGrnPoId] = useState("");
  const [grnWhId, setGrnWhId] = useState("");
  const [grnQty, setGrnQty] = useState("1");

  // Create Supplier state
  const [supName, setSupName] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supCity, setSupCity] = useState("");
  const [supTerms, setSupTerms] = useState("Net 30");
  const [supCustomFields, setSupCustomFields] = useState<
    Record<string, string | number | boolean>
  >({});

  // Create PO state
  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [lineQty, setLineQty] = useState("10");
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);

  function handleSupplierSelect(nextId: string) {
    setSupplierId(nextId);
    const match = suppliers.find((s) => s.id === nextId);
    if (match) setSupplierName(match.name);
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
          unitCost: Number(product.cost_price ?? 0),
        },
      ];
    });
    setLineQty("10");
  }

  function handleRemoveLine(productId: string) {
    setLines((prev) => prev.filter((l) => l.productId !== productId));
  }

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/purchases`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_supplier",
          name: supName,
          contactName: supContact,
          email: supEmail,
          phone: supPhone,
          city: supCity,
          paymentTerms: supTerms,
          customFields: supCustomFields,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create supplier.");
        return;
      }
      setSupName("");
      setSupContact("");
      setSupEmail("");
      setSupPhone("");
      setSupCity("");
      setSupCustomFields({});
      setNotice("Supplier registered.");
      reload();
    } catch {
      setError("Network error while registering supplier.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    if (lines.length === 0) {
      setError("Add at least one SKU line item to create a purchase order.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/purchases`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: supplierId || undefined,
          supplierName: supplierName || "Primary Vendor",
          expectedDate: expectedDate || undefined,
          notes: poNotes,
          items: lines,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create purchase order.");
        return;
      }
      setLines([]);
      setPoNotes("");
      setNotice(`Purchase order ${json.purchaseOrder?.po_number ?? ""} drafted.`);
      reload();
    } catch {
      setError("Network error while creating purchase order.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePoAction(
    id: string,
    action: "approve" | "receive" | "cancel"
  ) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/purchases`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update purchase order.");
        return;
      }
      const messageMap = {
        approve: "Purchase order approved.",
        receive: "Goods received and warehouse stock incremented.",
        cancel: "Purchase order cancelled.",
      };
      setNotice(messageMap[action]);
      reload();
    } catch {
      setError("Network error while updating purchase order.");
    }
  }

  const currency = config.business.currency;
  const draftTotal = lines.reduce((sum, l) => sum + l.qty * l.unitCost, 0);

  const poColumns: ErpColumn<PurchaseOrderRow>[] = [
    {
      key: "po",
      header: "PO Number",
      mono: true,
      render: (r) => <span className="font-medium text-foreground">{r.po_number}</span>,
    },
    {
      key: "supplier",
      header: "Supplier",
      render: (r) => <span className="font-medium text-foreground">{r.supplier_name}</span>,
    },
    {
      key: "items",
      header: "Lines",
      mono: true,
      render: (r) => `${Array.isArray(r.items) ? r.items.length : 0} item(s)`,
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
      key: "expected",
      header: "Expected / Received",
      mono: true,
      render: (r) => (
        <span className="text-muted-foreground">
          {r.received_at
            ? `Recv ${r.received_at.slice(0, 10)}`
            : r.expected_date ?? "-"}
        </span>
      ),
    },
  ];

  if (canWrite || canApprove) {
    poColumns.push({
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) => (
        <div className="flex items-center justify-end gap-3">
          {canApprove && r.status === "draft" && (
            <button
              type="button"
              onClick={() => handlePoAction(r.id, "approve")}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              Approve PO
            </button>
          )}
          {canApprove && (r.status === "draft" || r.status === "approved") && (
            <button
              type="button"
              onClick={() => handlePoAction(r.id, "receive")}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              Mark Goods Received
            </button>
          )}
          {canWrite && (r.status === "draft" || r.status === "approved") && (
            <button
              type="button"
              onClick={() => handlePoAction(r.id, "cancel")}
              className="text-xs text-muted-foreground hover:text-destructive"
            >
              Cancel
            </button>
          )}
        </div>
      ),
    });
  }

  const supplierColumns: ErpColumn<SupplierRow>[] = [
    {
      key: "name",
      header: "Supplier",
      render: (s) => (
        <div>
          <p className="font-medium text-foreground">{s.name}</p>
          <p className="text-[11px] text-muted-foreground">{s.contact_name || "-"}</p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Email / Phone",
      render: (s) => (
        <span className="text-muted-foreground">
          {s.email || s.phone || "-"}
        </span>
      ),
    },
    {
      key: "city",
      header: "City",
      render: (s) => s.city || "-",
    },
    {
      key: "terms",
      header: "Payment Terms",
      mono: true,
      render: (s) => s.payment_terms,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Procurement & Receiving
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Purchases & Suppliers
          </h1>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono text-muted-foreground">
            POs: <strong className="text-foreground">{purchaseOrders.length}</strong>
          </span>
          <span className="font-mono text-muted-foreground">
            Suppliers: <strong className="text-foreground">{suppliers.length}</strong>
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
          { id: "orders", label: `Orders & Suppliers (${purchaseOrders.length})` },
          { id: "grns", label: `Partial GRNs & Approvals (${approvals.filter((a) => a.status === "pending").length})` },
          { id: "requisitions", label: `Requisitions (${requisitions.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setPoTab(t.id as "orders" | "grns" | "requisitions")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              poTab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {poTab === "grns" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {canApprove && (
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">Receive Partial Goods Receipt (GRN)</h2>
                <select
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  value={grnPoId || purchaseOrders.find((p) => p.status !== "received" && p.status !== "cancelled")?.id || ""}
                  onChange={(e) => setGrnPoId(e.target.value)}
                >
                  {purchaseOrders
                    .filter((p) => p.status !== "received" && p.status !== "cancelled")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.po_number} — {p.supplier_name} ({p.status})
                      </option>
                    ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                    value={grnWhId || warehouses[0]?.id || ""}
                    onChange={(e) => setGrnWhId(e.target.value)}
                  >
                    <option value="">Default Warehouse</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                  <Input type="number" min="1" value={grnQty} onChange={(e) => setGrnQty(e.target.value)} placeholder="Qty per SKU" />
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    const poTarget = purchaseOrders.find(
                      (p) => p.id === (grnPoId || purchaseOrders.find((x) => x.status !== "received" && x.status !== "cancelled")?.id)
                    );
                    if (!poTarget) {
                      setError("No open purchase order selected.");
                      return;
                    }
                    const linesToRec = (poTarget.items ?? [])
                      .map((it) => ({
                        productId: it.product_id || it.productId || "",
                        qty: Number(grnQty) || 1,
                      }))
                      .filter((l) => l.productId.length > 10);
                    if (linesToRec.length === 0) {
                      setError("Selected PO items are not linked to catalog SKU IDs.");
                      return;
                    }
                    const res = await fetch(`/api/w/${slug}/purchases`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "receive_partial",
                        id: poTarget.id,
                        warehouseId: grnWhId || null,
                        receivedLines: linesToRec,
                      }),
                    });
                    const json = await res.json();
                    if (res.ok) {
                      setNotice(`Partial GRN ${json.result?.grn_number ?? ""} posted.`);
                      reload();
                    } else {
                      setError(json.error ?? "Partial GRN failed.");
                    }
                  }}
                >
                  Post Partial GRN
                </Button>
              </div>
            )}

            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">
                Approval Queue ({approvals.length})
              </div>
              <div className="divide-y divide-border text-xs">
                {approvals.length === 0 ? (
                  <p className="p-5 text-muted-foreground">POs of {currency} 50,000+ automatically queue here for approval.</p>
                ) : (
                  approvals.map((app) => (
                    <div key={app.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                      <div>
                        <p className="font-mono font-medium">{app.entity_ref} · {currency} {(app.amount_minor / 100).toFixed(2)}</p>
                        <p className="text-muted-foreground">{app.rule_name}</p>
                      </div>
                      {canApprove && app.status === "pending" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await fetch(`/api/w/${slug}/purchases`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "decide_approval",
                                approvalId: app.id,
                                decision: "approved",
                              }),
                            });
                            setNotice(`Approved ${app.entity_ref}.`);
                            reload();
                          }}
                        >
                          Approve
                        </Button>
                      ) : (
                        <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] uppercase">{app.status}</span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Goods Receipt Notes ({goodsReceipts.length})</div>
            <div className="divide-y divide-border text-xs">
              {goodsReceipts.length === 0 ? (
                <p className="p-5 text-muted-foreground">No partial GRNs posted yet.</p>
              ) : (
                goodsReceipts.map((g) => (
                  <div key={g.id} className="flex items-center justify-between px-5 py-3">
                    <span className="font-mono font-medium">{g.grn_number}</span>
                    <span className="font-mono">{currency} {(g.total_received_minor / 100).toFixed(2)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {poTab === "requisitions" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch(`/api/w/${slug}/purchases`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "create_requisition",
                    department: reqDept,
                    requestedByName: reqByName,
                    items: [{ name: reqItemName, qty: Number(reqItemQty) || 1 }],
                  }),
                });
                const json = await res.json();
                if (res.ok) {
                  setReqByName("");
                  setReqItemName("");
                  setNotice(`Requisition ${json.requisition?.req_number ?? ""} submitted.`);
                  reload();
                } else {
                  setError(json.error ?? "Failed to submit requisition.");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold text-foreground">Submit Material Purchase Requisition</h2>
              <div className="grid gap-3 sm:grid-cols-4">
                <Input required placeholder="Department" value={reqDept} onChange={(e) => setReqDept(e.target.value)} />
                <Input required placeholder="Requested by" value={reqByName} onChange={(e) => setReqByName(e.target.value)} />
                <Input required placeholder="Requested material / item" value={reqItemName} onChange={(e) => setReqItemName(e.target.value)} />
                <Input type="number" min="1" required value={reqItemQty} onChange={(e) => setReqItemQty(e.target.value)} />
              </div>
              <Button type="submit" size="sm">Submit Requisition</Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Purchase Requisitions</div>
            <div className="divide-y divide-border text-xs">
              {requisitions.length === 0 ? (
                <p className="p-5 text-muted-foreground">No purchase requisitions yet.</p>
              ) : (
                requisitions.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div>
                      <p className="font-mono font-medium">{r.req_number} · {r.department}</p>
                      <p className="text-muted-foreground">Requested by {r.requested_by_name}: {r.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canApprove && r.status === "pending_approval" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await fetch(`/api/w/${slug}/purchases`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "decide_requisition",
                                requisitionId: r.id,
                                decision: "approved",
                              }),
                            });
                            reload();
                          }}
                        >
                          Approve Req
                        </Button>
                      ) : (
                        <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[10px] uppercase">{r.status}</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {poTab === "orders" && canWrite && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            data-tour="purchases-create-po"
            onSubmit={handleCreatePo}
            className="space-y-4 rounded-2xl border border-border bg-card p-5 lg:col-span-2"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Draft Purchase Order
            </h2>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="po-sup-select">Select Supplier</Label>
                <select
                  id="po-sup-select"
                  value={supplierId}
                  onChange={(e) => handleSupplierSelect(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Custom Supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.payment_terms})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="po-sup-name">Supplier Name</Label>
                <Input
                  id="po-sup-name"
                  required
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Vanguard Textiles"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="po-expected">Expected Delivery</Label>
                <Input
                  id="po-expected"
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
              <p className="text-xs font-semibold text-foreground">Items to Procure</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <select
                    aria-label="Choose inventory SKU"
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">Choose SKU to restock</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name} (Cost: {currency} {Number(p.cost_price).toFixed(2)})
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
                  Add SKU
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
                          {l.qty} × {currency} {l.unitCost.toFixed(2)} ={" "}
                          <strong className="text-foreground">
                            {currency} {(l.qty * l.unitCost).toFixed(2)}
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

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-[200px]">
                <Input
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Receiving dock or batch instructions"
                />
              </div>
              <div className="flex items-center gap-4">
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  Total: {currency} {draftTotal.toFixed(2)}
                </span>
                <Button
                  type="submit"
                  disabled={submitting || lines.length === 0}
                  className="rounded-full"
                >
                  {submitting ? "Saving..." : "Create PO"}
                </Button>
              </div>
            </div>
          </form>

          <form
            data-tour="purchases-create-supplier"
            onSubmit={handleCreateSupplier}
            className="space-y-3 rounded-2xl border border-border bg-card p-5"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Add Supplier
            </h2>
            <div className="space-y-1.5">
              <Label htmlFor="sup-name">Company Name</Label>
              <Input
                id="sup-name"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                placeholder="Apex Fabrics Pvt Ltd"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sup-contact">Contact Person</Label>
                <Input
                  id="sup-contact"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  placeholder="Neha Kapoor"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-terms">Terms</Label>
                <Input
                  id="sup-terms"
                  value={supTerms}
                  onChange={(e) => setSupTerms(e.target.value)}
                  placeholder="Net 30"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sup-email">Email</Label>
                <Input
                  id="sup-email"
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="vendor@apex.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-city">City</Label>
                <Input
                  id="sup-city"
                  value={supCity}
                  onChange={(e) => setSupCity(e.target.value)}
                  placeholder="Surat"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sup-phone">Phone</Label>
              <Input
                id="sup-phone"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="+91 98..."
              />
            </div>

            <ConfigurableCustomFields
              config={config}
              entity="suppliers"
              values={supCustomFields}
              onChange={setSupCustomFields}
            />

            <Button
              type="submit"
              variant="outline"
              disabled={submitting}
              className="w-full rounded-full"
            >
              Register Supplier
            </Button>
          </form>
        </div>
      )}

      {poTab === "orders" && (
      <div data-tour="purchases-table">
        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
            Loading purchase orders and suppliers...
          </div>
        ) : (
          <div className="space-y-6">
            <ConfigurableDataTable
              columns={poColumns}
              rows={purchaseOrders}
              rowKey={(r) => r.id}
              emptyTitle="No purchase orders yet"
              emptyDescription="Create a PO above, then receive goods to automatically restock your inventory."
            />

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-foreground">
                Supplier Directory
              </h2>
              <ConfigurableDataTable
                columns={supplierColumns}
                rows={suppliers}
                rowKey={(s) => s.id}
                emptyTitle="No suppliers registered"
                emptyDescription="Register your vendors above to streamline purchase orders."
              />
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
