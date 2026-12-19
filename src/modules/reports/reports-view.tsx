"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ReportsSummary {
  revenue: number;
  expenses: number;
  netPosition: number;
  inventoryValuation: number;
  salesCount: number;
  purchaseCount: number;
  skuCount: number;
  employeeCount: number;
}

interface SalesReportRow {
  order_number: string;
  invoice_number: string | null;
  customer_name: string;
  status: string;
  total_amount: number;
  created_at: string;
}

interface PurchaseReportRow {
  po_number: string;
  supplier_name: string;
  status: string;
  total_amount: number;
  created_at: string;
}

interface InventoryReportRow {
  sku: string;
  name: string;
  category: string;
  stock_quantity: number;
  cost_price: number;
  valuation: number;
}

interface EmployeeReportRow {
  employee_code: string;
  full_name: string;
  department: string;
  job_role: string;
  status: string;
  joined_at: string;
}

type ReportTab = "sales" | "purchases" | "inventory" | "employees";

export function ReportsView({
  slug,
  config,
  canExport,
}: {
  slug: string;
  config: ErpConfig;
  canExport: boolean;
}) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedRange, setAppliedRange] = useState("");
  const [activeTab, setActiveTab] = useState<ReportTab>("sales");

  const { data, loading, error, reload } = useErpResource<{
    summary: ReportsSummary;
    salesRows: SalesReportRow[];
    purchaseRows: PurchaseReportRow[];
    inventoryRows: InventoryReportRow[];
    employeeRows: EmployeeReportRow[];
  }>(`/api/w/${slug}/reports${appliedRange ? `?${appliedRange}` : ""}`);

  const summary = data?.summary ?? null;
  const salesRows = data?.salesRows ?? [];
  const purchaseRows = data?.purchaseRows ?? [];
  const inventoryRows = data?.inventoryRows ?? [];
  const employeeRows = data?.employeeRows ?? [];

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    const nextRange = qs.toString();
    if (nextRange === appliedRange) {
      reload();
    } else {
      setAppliedRange(nextRange);
    }
  }

  function buildCsvHref(report: ReportTab) {
    const qs = new URLSearchParams({ format: "csv", report });
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    return `/api/w/${slug}/reports?${qs.toString()}`;
  }

  const currency = config.business.currency;

  const salesColumns: ErpColumn<SalesReportRow>[] = [
    { key: "order", header: "Order", mono: true, render: (r) => r.order_number },
    { key: "inv", header: "Invoice", mono: true, render: (r) => r.invoice_number ?? "-" },
    { key: "cust", header: "Customer", render: (r) => r.customer_name },
    { key: "status", header: "Status", render: (r) => r.status },
    {
      key: "total",
      header: "Total",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.total_amount ?? 0).toFixed(2)}`,
    },
    {
      key: "date",
      header: "Date",
      mono: true,
      render: (r) => (r.created_at ? r.created_at.slice(0, 10) : "-"),
    },
  ];

  const purchaseColumns: ErpColumn<PurchaseReportRow>[] = [
    { key: "po", header: "PO Number", mono: true, render: (r) => r.po_number },
    { key: "sup", header: "Supplier", render: (r) => r.supplier_name },
    { key: "status", header: "Status", render: (r) => r.status },
    {
      key: "total",
      header: "Total",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.total_amount ?? 0).toFixed(2)}`,
    },
    {
      key: "date",
      header: "Date",
      mono: true,
      render: (r) => (r.created_at ? r.created_at.slice(0, 10) : "-"),
    },
  ];

  const inventoryColumns: ErpColumn<InventoryReportRow>[] = [
    { key: "sku", header: "SKU", mono: true, render: (r) => r.sku },
    { key: "name", header: "Product", render: (r) => r.name },
    { key: "cat", header: "Category", render: (r) => r.category },
    { key: "qty", header: "Stock", align: "right", mono: true, render: (r) => r.stock_quantity },
    {
      key: "cost",
      header: "Unit Cost",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.cost_price ?? 0).toFixed(2)}`,
    },
    {
      key: "val",
      header: "Valuation",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.valuation ?? 0).toFixed(2)}`,
    },
  ];

  const employeeColumns: ErpColumn<EmployeeReportRow>[] = [
    { key: "code", header: "Code", mono: true, render: (r) => r.employee_code },
    { key: "name", header: "Name", render: (r) => r.full_name },
    { key: "dept", header: "Department", render: (r) => r.department },
    { key: "role", header: "Role", render: (r) => r.job_role },
    { key: "status", header: "Status", render: (r) => r.status },
    {
      key: "joined",
      header: "Joined",
      mono: true,
      render: (r) => (r.joined_at ? r.joined_at.slice(0, 10) : "-"),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Financial & Operational Analytics
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Reports & CSV Exports
          </h1>
        </div>

        <form
          data-tour="reports-range"
          onSubmit={handleFilterSubmit}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="space-y-1">
            <Label htmlFor="rep-from" className="text-[11px]">
              From
            </Label>
            <Input
              id="rep-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 w-36 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rep-to" className="text-[11px]">
              To
            </Label>
            <Input
              id="rep-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 w-36 text-xs"
            />
          </div>
          <Button type="submit" variant="outline" size="sm" className="h-9 rounded-full">
            Apply Range
          </Button>
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Invoiced Revenue
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-foreground">
              {currency} {summary.revenue.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.salesCount} total sales order(s)
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Procurement Spend
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-foreground">
              {currency} {summary.expenses.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.purchaseCount} purchase order(s)
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Net Cash Position
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-foreground">
              {currency} {summary.netPosition.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Revenue minus procurement spend
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Inventory Valuation
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-foreground">
              {currency} {summary.inventoryValuation.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.skuCount} SKUs · {summary.employeeCount} staff
            </p>
          </div>
        </div>
      )}

      <div
        data-tour="reports-export"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          {(["sales", "purchases", "inventory", "employees"] as const).map(
            (tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={
                  activeTab === tab
                    ? "rounded-full bg-foreground px-4 py-1.5 text-xs font-medium text-background"
                    : "rounded-full border border-border bg-card px-4 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                }
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)} Ledger
              </button>
            )
          )}
        </div>

        {canExport ? (
          <a
            href={buildCsvHref(activeTab)}
            download
            className="inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted/60"
          >
            Export {activeTab.toUpperCase()} CSV
          </a>
        ) : (
          <span className="text-xs text-muted-foreground">
            CSV export disabled for your role
          </span>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
          Compiling report ledger...
        </div>
      ) : activeTab === "sales" ? (
        <ConfigurableDataTable
          columns={salesColumns}
          rows={salesRows}
          rowKey={(r) => r.order_number}
          emptyTitle="No sales rows in range"
          emptyDescription="Adjust the date filter or create sales orders to populate this ledger."
        />
      ) : activeTab === "purchases" ? (
        <ConfigurableDataTable
          columns={purchaseColumns}
          rows={purchaseRows}
          rowKey={(r) => r.po_number}
          emptyTitle="No purchase rows in range"
          emptyDescription="Adjust the date filter or create purchase orders to populate this ledger."
        />
      ) : activeTab === "inventory" ? (
        <ConfigurableDataTable
          columns={inventoryColumns}
          rows={inventoryRows}
          rowKey={(r) => r.sku}
          emptyTitle="No inventory items recorded"
          emptyDescription="Add products in Inventory to track real-time stock valuation."
        />
      ) : (
        <ConfigurableDataTable
          columns={employeeColumns}
          rows={employeeRows}
          rowKey={(r) => r.employee_code}
          emptyTitle="No employees recorded"
          emptyDescription="Add staff in Employees to include them in HR reporting."
        />
      )}
    </div>
  );
}
