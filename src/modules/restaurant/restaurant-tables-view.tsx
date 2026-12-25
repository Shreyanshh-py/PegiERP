"use client";

import { useEffect, useState } from "react";
import {
  Copy,
  Download,
  ExternalLink,
  Printer,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { formatInrFromMinor, TABLE_SECTIONS } from "@/lib/restaurant/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface TableRow {
  id: string;
  table_number: string;
  table_name: string;
  section: string;
  capacity: number;
  status: "available" | "occupied" | "reserved" | "cleaning";
  qr_active: boolean;
  qr_regenerated_at: string;
  orderUrl: string;
  activeOrders: number;
  unpaidAmountMinor: number;
  isIdle?: boolean;
}

interface QrModalData {
  table: TableRow;
  orderUrl: string;
  svg: string;
  pngDataUrl: string;
  restaurantName: string;
}

const STATUS_BADGE: Record<TableRow["status"], string> = {
  available: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  occupied: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  reserved: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  cleaning: "border-border bg-muted text-muted-foreground",
};

export function RestaurantTablesView({
  slug,
  canWrite,
  currency = "INR",
}: {
  slug: string;
  canWrite: boolean;
  currency?: string;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    tables: TableRow[];
  }>(`/api/w/${slug}/restaurant/tables`);

  const tables = data?.tables ?? [];
  const [sectionFilter, setSectionFilter] = useState("all");

  // Auto-sync tables every 15s so idle tables flip back to Available automatically
  useEffect(() => {
    const timer = window.setInterval(() => {
      reload();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [reload]);
  const [tableNumber, setTableNumber] = useState("");
  const [tableName, setTableName] = useState("");
  const [section, setSection] = useState<string>("Indoor");
  const [capacity, setCapacity] = useState("4");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<QrModalData | null>(null);

  const sections = Array.from(new Set(tables.map((t) => t.section)));
  const filteredTables =
    sectionFilter === "all"
      ? tables
      : tables.filter((t) => t.section === sectionFilter);

  async function handleCreateTable(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/tables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          table_number: tableNumber.trim(),
          table_name: tableName.trim(),
          section,
          capacity: Number(capacity) || 4,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create table.");
        return;
      }
      setTableNumber("");
      setTableName("");
      setNotice(`Table ${json.table?.table_number} created with a secure unique QR code.`);
      reload();
    } finally {
      setSubmitting(false);
    }
  }

  async function openQrModal(table: TableRow) {
    setError(null);
    const res = await fetch(
      `/api/w/${slug}/restaurant/tables?qrTableId=${encodeURIComponent(table.id)}`
    );
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Could not generate table QR.");
      return;
    }
    setQrModal(json as QrModalData);
  }

  async function handleRegenerateQr(table: TableRow) {
    setError(null);
    const res = await fetch(`/api/w/${slug}/restaurant/tables`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "regenerate_qr", id: table.id }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to regenerate QR code.");
      return;
    }
    setNotice(`QR code regenerated for Table ${table.table_number}. Previous QR is now invalid.`);
    reload();
    if (qrModal?.table.id === table.id) {
      await openQrModal(table);
    }
  }

  async function handleUpdateTable(
    id: string,
    patch: Partial<Pick<TableRow, "status" | "qr_active">>
  ) {
    const res = await fetch(`/api/w/${slug}/restaurant/tables`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id, ...patch }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Update failed.");
      return;
    }
    reload();
  }

  async function handleDeleteTable(table: TableRow) {
    const res = await fetch(
      `/api/w/${slug}/restaurant/tables?id=${encodeURIComponent(table.id)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      const json = await res.json();
      setError(json.error ?? "Delete failed.");
      return;
    }
    setNotice(`Deleted table ${table.table_number}.`);
    reload();
  }

  function printQrCard(modal: QrModalData) {
    const w = window.open("", "_blank", "width=460,height=640");
    if (!w) return;
    w.document.write(`
      <html>
        <head><title>Table ${modal.table.table_number} QR</title></head>
        <body style="font-family:system-ui,sans-serif;text-align:center;padding:40px 24px;color:#202124;">
          <h2 style="margin:0 0 6px;font-size:24px;">${modal.restaurantName}</h2>
          <p style="margin:0 0 20px;color:#5f6368;font-size:14px;">Scan to view menu &amp; order from your table</p>
          <img src="${modal.pngDataUrl}" style="width:260px;height:260px;border:1px solid #dadce0;border-radius:16px;padding:8px;" />
          <h1 style="margin:20px 0 4px;font-size:36px;letter-spacing:-0.02em;">Table ${modal.table.table_number}</h1>
          <p style="margin:0;color:#5f6368;font-size:13px;">${modal.table.section}${modal.table.table_name ? ` · ${modal.table.table_name}` : ""}</p>
          <p style="margin:18px 0 0;font-size:11px;color:#9aa0a6;">No app or login required</p>
          <script>window.onload=function(){window.print();}</script>
        </body>
      </html>
    `);
    w.document.close();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Floor Plan &amp; QR Codes
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Table Management
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/w/${slug}/waiter`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-xs font-medium text-background"
          >
            <Smartphone className="h-3.5 w-3.5" /> Open Waiter App
          </a>
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-full text-xs"
            onClick={() => {
              const waiterUrl =
                typeof window !== "undefined"
                  ? `${window.location.origin}/w/${slug}/waiter`
                  : `/w/${slug}/waiter`;
              void navigator.clipboard.writeText(waiterUrl);
              setNotice("Copied Waiter App phone URL. Share with your waiters to bookmark on their phones.");
            }}
          >
            <Copy className="mr-1 h-3 w-3" /> Copy Waiter Link
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            {tables.length} tables · {tables.filter((t) => t.status === "occupied").length} occupied
          </span>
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

      {canWrite && (
        <form
          onSubmit={handleCreateTable}
          className="grid gap-3 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div className="space-y-1.5">
            <Label htmlFor="tbl-num">Table Number *</Label>
            <Input
              id="tbl-num"
              required
              placeholder="T1, R2, G5..."
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tbl-name">Display Name</Label>
            <Input
              id="tbl-name"
              placeholder="Window Booth"
              value={tableName}
              onChange={(e) => setTableName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tbl-sec">Section</Label>
            <select
              id="tbl-sec"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            >
              {TABLE_SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tbl-cap">Seats</Label>
            <Input
              id="tbl-cap"
              type="number"
              min="1"
              max="60"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={submitting} className="w-full rounded-full">
              {submitting ? "Adding..." : "Add Table & QR"}
            </Button>
          </div>
        </form>
      )}

      {sections.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSectionFilter("all")}
            className={cn(
              "rounded-full px-3.5 py-1 text-xs font-medium",
              sectionFilter === "all"
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground"
            )}
          >
            All Sections ({tables.length})
          </button>
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSectionFilter(sec)}
              className={cn(
                "rounded-full px-3.5 py-1 text-xs font-medium",
                sectionFilter === sec
                  ? "bg-foreground text-background"
                  : "border border-border bg-card text-muted-foreground"
              )}
            >
              {sec}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl border border-border bg-card" />
      ) : filteredTables.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
          No tables created yet. Add your first table above to generate a scannable ordering QR code.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredTables.map((t) => (
            <div
              key={t.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-lg font-bold text-foreground">
                      Table {t.table_number}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t.section}
                      {t.table_name ? ` · ${t.table_name}` : ""} · {t.capacity} seats
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold capitalize",
                      STATUS_BADGE[t.status]
                    )}
                  >
                    {t.status}
                  </span>
                </div>

                {t.activeOrders > 0 ? (
                  <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 font-mono text-[11px] text-foreground">
                    {t.activeOrders} active order{t.activeOrders > 1 ? "s" : ""} · Unpaid:{" "}
                    {formatInrFromMinor(t.unpaidAmountMinor, currency)}
                  </p>
                ) : (
                  <p className="mt-3 rounded-xl bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                    {t.status === "available"
                      ? "Idle · Automatically marked available"
                      : `No active orders · Currently ${t.status}`}
                  </p>
                )}

                <p className="mt-3 text-[11px] text-muted-foreground">
                  QR Status:{" "}
                  <strong
                    className={
                      t.qr_active
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-destructive"
                    }
                  >
                    {t.qr_active ? "Active" : "Deactivated"}
                  </strong>
                </p>
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full text-xs"
                    onClick={() => void openQrModal(t)}
                  >
                    <QrCode className="mr-1.5 h-3.5 w-3.5" /> View QR
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full text-xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(t.orderUrl);
                      setNotice(`Copied ordering link for Table ${t.table_number}.`);
                    }}
                  >
                    <Copy className="mr-1 h-3 w-3" /> Link
                  </Button>
                  <a
                    href={t.orderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <select
                      aria-label={`Set status for Table ${t.table_number}`}
                      value={t.status}
                      onChange={(e) =>
                        void handleUpdateTable(t.id, {
                          status: e.target.value as TableRow["status"],
                        })
                      }
                      className="h-7 rounded-full border border-border bg-card px-2.5 text-[11px] text-foreground"
                    >
                      <option value="available">Available</option>
                      <option value="occupied">Occupied</option>
                      <option value="reserved">Reserved</option>
                      <option value="cleaning">Cleaning</option>
                    </select>
                    <div className="flex items-center gap-1">
                      {t.activeOrders === 0 && t.status !== "available" && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateTable(t.id, { status: "available" })
                          }
                          className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                        >
                          Mark Available
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateTable(t.id, { qr_active: !t.qr_active })
                        }
                        className="rounded-full border border-border px-2 py-1 text-[10px] font-medium hover:bg-muted"
                      >
                        {t.qr_active ? "Disable QR" : "Enable QR"}
                      </button>
                      <button
                        type="button"
                        title="Delete table"
                        onClick={() => void handleDeleteTable(t)}
                        className="rounded-full p-1 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* QR Code Preview, Download & Print Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-xl">
            <div className="flex items-center justify-between pb-3">
              <h2 className="text-base font-bold text-foreground">
                Table {qrModal.table.table_number} QR Code
              </h2>
              <button
                type="button"
                onClick={() => setQrModal(null)}
                className="rounded-full p-1 hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {qrModal.restaurantName} · {qrModal.table.section}
            </p>
            <div className="mx-auto my-4 inline-flex rounded-2xl border border-border bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrModal.pngDataUrl}
                alt={`QR code for Table ${qrModal.table.table_number}`}
                className="h-52 w-52"
              />
            </div>
            <p className="break-all rounded-xl bg-muted/60 px-3 py-2 font-mono text-[10px] text-muted-foreground">
              {qrModal.orderUrl}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <a
                href={qrModal.pngDataUrl}
                download={`${slug}-table-${qrModal.table.table_number}-qr.png`}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-muted"
              >
                <Download className="h-3.5 w-3.5" /> Download PNG
              </a>
              <button
                type="button"
                onClick={() => printQrCard(qrModal)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-foreground text-xs font-medium text-background"
              >
                <Printer className="h-3.5 w-3.5" /> Print Tent
              </button>
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() => void handleRegenerateQr(qrModal.table)}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-border py-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className="h-3 w-3" /> Regenerate Token (Invalidates old QR)
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
