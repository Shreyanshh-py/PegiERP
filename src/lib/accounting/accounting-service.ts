import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { toMinorUnits } from "@/lib/erp/money";

export async function ensureTenantAccounting(
  supabase: SupabaseClient,
  tenantId: string
) {
  const { error } = await supabase.rpc("initialize_tenant_accounting", {
    p_tenant_id: tenantId,
  });
  if (error) {
    throw new Error(`Accounting initialization failed: ${error.message}`);
  }
}

async function getSystemAccountIdMap(
  supabase: SupabaseClient,
  tenantId: string
): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from("accounts")
    .select("id, system_role")
    .eq("tenant_id", tenantId)
    .not("system_role", "is", null);

  if (error) throw new Error(error.message);

  const map = new Map<string, string>();
  for (const row of data ?? []) {
    if (row.system_role) map.set(row.system_role, row.id);
  }
  return map;
}

/**
 * Posts balanced double-entry journal for an approved Sales Invoice:
 *   Debit  Accounts Receivable (Total)
 *   Credit Sales Revenue (Net Taxable Subtotal)
 *   Credit Output CGST + Output SGST (or Output IGST)
 */
export async function postJournalForSalesInvoice(params: {
  supabase: SupabaseClient;
  tenantId: string;
  orderId: string;
  orderNumber: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string;
  entryDate: string;
  totalAmount: number;
  taxAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
}) {
  const { supabase, tenantId } = params;
  await ensureTenantAccounting(supabase, tenantId);
  const sysMap = await getSystemAccountIdMap(supabase, tenantId);

  const arId = sysMap.get("accounts_receivable");
  const salesId = sysMap.get("sales_revenue");
  const cgstId = sysMap.get("gst_output_cgst");
  const sgstId = sysMap.get("gst_output_sgst");
  const igstId = sysMap.get("gst_output_igst");

  if (!arId || !salesId) {
    throw new Error("Missing system AR or Sales Revenue account.");
  }

  const totalMinor = toMinorUnits(params.totalAmount);
  if (totalMinor <= 0) return null;

  const cgstMinor = toMinorUnits(params.cgstAmount ?? 0);
  const sgstMinor = toMinorUnits(params.sgstAmount ?? 0);
  const igstMinor = toMinorUnits(params.igstAmount ?? 0);
  let taxMinor = cgstMinor + sgstMinor + igstMinor;
  if (taxMinor === 0 && (params.taxAmount ?? 0) > 0) {
    taxMinor = toMinorUnits(params.taxAmount);
  }
  const revenueMinor = Math.max(0, totalMinor - taxMinor);

  const lines: Record<string, unknown>[] = [
    {
      account_id: arId,
      description: `Invoice ${params.invoiceNumber} — ${params.customerName}`,
      debit_minor: totalMinor,
      credit_minor: 0,
      contact_type: "customer",
      contact_id: params.customerId,
    },
  ];

  if (revenueMinor > 0) {
    lines.push({
      account_id: salesId,
      description: `Sales revenue (${params.orderNumber})`,
      debit_minor: 0,
      credit_minor: revenueMinor,
      contact_type: "customer",
      contact_id: params.customerId,
    });
  }

  if (cgstMinor > 0 && sgstMinor > 0 && cgstId && sgstId) {
    lines.push(
      {
        account_id: cgstId,
        description: `Output CGST (${params.invoiceNumber})`,
        debit_minor: 0,
        credit_minor: cgstMinor,
      },
      {
        account_id: sgstId,
        description: `Output SGST (${params.invoiceNumber})`,
        debit_minor: 0,
        credit_minor: sgstMinor,
      }
    );
  } else if (igstMinor > 0 && igstId) {
    lines.push({
      account_id: igstId,
      description: `Output IGST (${params.invoiceNumber})`,
      debit_minor: 0,
      credit_minor: igstMinor,
    });
  } else if (taxMinor > 0 && cgstId && sgstId) {
    const half = Math.floor(taxMinor / 2);
    const rem = taxMinor - half;
    if (half > 0) {
      lines.push({
        account_id: cgstId,
        description: `Output CGST (${params.invoiceNumber})`,
        debit_minor: 0,
        credit_minor: half,
      });
    }
    if (rem > 0) {
      lines.push({
        account_id: sgstId,
        description: `Output SGST (${params.invoiceNumber})`,
        debit_minor: 0,
        credit_minor: rem,
      });
    }
  } else if (revenueMinor < totalMinor) {
    lines[1] = {
      account_id: salesId,
      description: `Sales revenue (${params.orderNumber})`,
      debit_minor: 0,
      credit_minor: totalMinor,
      contact_type: "customer",
      contact_id: params.customerId,
    };
  }

  const { data, error } = await supabase.rpc("post_journal_entry", {
    p_tenant_id: tenantId,
    p_entry_date: params.entryDate.slice(0, 10),
    p_source_type: "sales_invoice",
    p_source_id: params.orderId,
    p_reference: params.invoiceNumber,
    p_memo: `Auto-posted sales invoice ${params.invoiceNumber} (${params.customerName})`,
    p_lines: lines,
    p_idempotency_key: `sales_invoice:${params.orderId}`,
  });

  if (error) throw new Error(error.message);
  return data;
}

/**
 * Posts balanced double-entry journal for received Purchase Order:
 *   Debit  Inventory Asset
 *   Credit Accounts Payable
 */
export async function postJournalForPurchaseReceipt(params: {
  supabase: SupabaseClient;
  tenantId: string;
  poId: string;
  poNumber: string;
  supplierId: string | null;
  supplierName: string;
  entryDate: string;
  totalAmount: number;
}) {
  const { supabase, tenantId } = params;
  await ensureTenantAccounting(supabase, tenantId);
  const sysMap = await getSystemAccountIdMap(supabase, tenantId);

  const inventoryAcct = sysMap.get("inventory");
  const apAcct = sysMap.get("accounts_payable");
  if (!inventoryAcct || !apAcct) {
    throw new Error("Missing Inventory Asset or Accounts Payable system account.");
  }

  const totalMinor = toMinorUnits(params.totalAmount);
  if (totalMinor <= 0) return null;

  const { data, error } = await supabase.rpc("post_journal_entry", {
    p_tenant_id: tenantId,
    p_entry_date: params.entryDate.slice(0, 10),
    p_source_type: "purchase_receipt",
    p_source_id: params.poId,
    p_reference: params.poNumber,
    p_memo: `Goods received from ${params.supplierName} (${params.poNumber})`,
    p_lines: [
      {
        account_id: inventoryAcct,
        description: `Inventory inward (${params.poNumber})`,
        debit_minor: totalMinor,
        credit_minor: 0,
        contact_type: "supplier",
        contact_id: params.supplierId,
      },
      {
        account_id: apAcct,
        description: `Payable to ${params.supplierName}`,
        debit_minor: 0,
        credit_minor: totalMinor,
        contact_type: "supplier",
        contact_id: params.supplierId,
      },
    ],
    p_idempotency_key: `purchase_receipt:${params.poId}`,
  });

  if (error) throw new Error(error.message);
  return data;
}
