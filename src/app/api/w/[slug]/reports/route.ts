import { NextResponse } from "next/server";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
import { toCsvString } from "@/lib/erp/csv-export";
import { jsonError } from "@/lib/erp/api-helpers";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const reportType = url.searchParams.get("report") || "sales";
  const fromDate = url.searchParams.get("from");
  const toDate = url.searchParams.get("to");

  const auth = await requireTenantModuleAccess(
    slug,
    "reports",
    format === "csv" ? "export" : "read"
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;

  let salesQuery = supabase
    .from("sales_orders")
    .select(
      "order_number, customer_name, status, subtotal, discount_amount, total_amount, invoice_number, created_at"
    )
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false });

  let purchasesQuery = supabase
    .from("purchase_orders")
    .select("po_number, supplier_name, status, total_amount, created_at")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false });

  if (fromDate) {
    salesQuery = salesQuery.gte("created_at", `${fromDate}T00:00:00Z`);
    purchasesQuery = purchasesQuery.gte("created_at", `${fromDate}T00:00:00Z`);
  }
  if (toDate) {
    salesQuery = salesQuery.lte("created_at", `${toDate}T23:59:59Z`);
    purchasesQuery = purchasesQuery.lte("created_at", `${toDate}T23:59:59Z`);
  }

  const [salesRes, purchasesRes, productsRes, employeesRes] = await Promise.all([
    salesQuery,
    purchasesQuery,
    supabase
      .from("products")
      .select("sku, name, category, stock_quantity, cost_price, selling_price, reorder_level")
      .eq("tenant_id", tenant.id)
      .order("name", { ascending: true }),
    supabase
      .from("employees")
      .select("employee_code, full_name, department, job_role, status, joined_at")
      .eq("tenant_id", tenant.id)
      .order("full_name", { ascending: true }),
  ]);

  const salesRows = salesRes.data ?? [];
  const purchaseRows = purchasesRes.data ?? [];
  const inventoryRows = (productsRes.data ?? []).map((p) => ({
    ...p,
    valuation: Number(
      (Number(p.stock_quantity || 0) * Number(p.cost_price || 0)).toFixed(2)
    ),
  }));
  const employeeRows = employeesRes.data ?? [];

  if (format === "csv") {
    let csv = "";
    let filename = `${tenant.slug}-${reportType}.csv`;

    if (reportType === "inventory") {
      csv = toCsvString(
        [
          "sku",
          "name",
          "category",
          "stock_quantity",
          "cost_price",
          "selling_price",
          "reorder_level",
          "valuation",
        ],
        inventoryRows
      );
    } else if (reportType === "purchases") {
      csv = toCsvString(
        ["po_number", "supplier_name", "status", "total_amount", "created_at"],
        purchaseRows
      );
    } else if (reportType === "employees") {
      csv = toCsvString(
        [
          "employee_code",
          "full_name",
          "department",
          "job_role",
          "status",
          "joined_at",
        ],
        employeeRows
      );
    } else {
      filename = `${tenant.slug}-sales.csv`;
      csv = toCsvString(
        [
          "order_number",
          "invoice_number",
          "customer_name",
          "status",
          "subtotal",
          "discount_amount",
          "total_amount",
          "created_at",
        ],
        salesRows
      );
    }

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  const revenue = salesRows
    .filter((s) => s.status === "invoiced" || s.status === "paid")
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);

  const expenses = purchaseRows
    .filter((p) => p.status === "approved" || p.status === "received")
    .reduce((sum, p) => sum + Number(p.total_amount || 0), 0);

  const inventoryValuation = inventoryRows.reduce(
    (sum, p) => sum + p.valuation,
    0
  );

  return NextResponse.json({
    summary: {
      revenue: Number(revenue.toFixed(2)),
      expenses: Number(expenses.toFixed(2)),
      netPosition: Number((revenue - expenses).toFixed(2)),
      inventoryValuation: Number(inventoryValuation.toFixed(2)),
      salesCount: salesRows.length,
      purchaseCount: purchaseRows.length,
      skuCount: inventoryRows.length,
      employeeCount: employeeRows.length,
    },
    salesRows: salesRows.slice(0, 20),
    purchaseRows: purchaseRows.slice(0, 20),
    inventoryRows: inventoryRows.slice(0, 20),
    employeeRows: employeeRows.slice(0, 20),
  });
}
