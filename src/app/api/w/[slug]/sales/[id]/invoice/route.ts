import { NextResponse } from "next/server";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
import { jsonError } from "@/lib/erp/api-helpers";
import {
  buildClassicInvoicePdf,
  orderRecordToInvoiceInput,
} from "@/lib/erp/invoice-pdf";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; id: string }> }
) {
  const { slug, id } = await params;
  const auth = await requireTenantModuleAccess(slug, "sales", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, config } = auth.context;
  const { data: order, error } = await supabase
    .from("sales_orders")
    .select("*")
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .single();

  if (error || !order) {
    return jsonError("Sales order or invoice not found.", 404);
  }

  let customer: {
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    custom_fields?: Record<string, unknown> | null;
  } | null = null;

  if (order.customer_id) {
    const custRes = await supabase
      .from("customers")
      .select("email, phone, city, custom_fields")
      .eq("id", order.customer_id)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    customer = custRes.data;
  }

  const { data: taxSettings } = await supabase
    .from("tenant_tax_settings")
    .select("gstin")
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  const invoiceInput = orderRecordToInvoiceInput({
    companyName: config.business.name || tenant.name,
    companyIndustry: config.business.industry || tenant.industry,
    workspaceSlug: tenant.slug,
    currency: config.business.currency || tenant.currency,
    order,
    customer,
    sellerGstin: taxSettings?.gstin || null,
  });

  const pdfBytes = await buildClassicInvoicePdf(invoiceInput);
  const download = new URL(request.url).searchParams.get("download") === "1";
  const fileName = `${invoiceInput.invoiceNumber}.pdf`;

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
