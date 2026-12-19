import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
} from "@/lib/tenant/context";
import { validateCustomFieldValues } from "@/lib/tenant/permissions";
import { emitWorkflowEvent } from "@/lib/erp/workflow-engine";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { toMinorUnits } from "@/lib/erp/money";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "customers", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [custRes, ordersRes, leadsRes] = await Promise.all([
    supabase
      .from("customers")
      .select(
        "id, name, email, phone, category, city, gstin, credit_limit_minor, notes, custom_fields, created_at"
      )
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("sales_orders")
      .select("customer_id, total_amount, status")
      .eq("tenant_id", tenant.id)
      .neq("status", "cancelled"),
    supabase
      .from("crm_leads")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
  ]);

  if (custRes.error) return jsonError(custRes.error.message, 500);

  const totals = new Map<string, { orders: number; spent: number; outstanding: number }>();
  for (const row of ordersRes.data ?? []) {
    if (!row.customer_id) continue;
    const prev = totals.get(row.customer_id) ?? { orders: 0, spent: 0, outstanding: 0 };
    const amt = Number(row.total_amount || 0);
    totals.set(row.customer_id, {
      orders: prev.orders + 1,
      spent: prev.spent + amt,
      outstanding:
        prev.outstanding + (row.status === "invoiced" ? amt : 0),
    });
  }

  const customers = (custRes.data ?? []).map((c) => {
    const agg = totals.get(c.id) ?? { orders: 0, spent: 0, outstanding: 0 };
    return {
      ...c,
      order_count: agg.orders,
      total_spent: agg.spent,
      outstanding_amount: agg.outstanding,
    };
  });

  return NextResponse.json({
    customers,
    leads: leadsRes.data ?? [],
  });
}

const CreateCustomerSchema = z.object({
  action: z.literal("create_customer").optional(),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(140).default(""),
  phone: z.string().trim().max(40).default(""),
  category: z.string().trim().max(60).default("Standard"),
  city: z.string().trim().max(80).default(""),
  gstin: z.string().trim().max(20).default(""),
  creditLimit: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(500).default(""),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

const CreateLeadSchema = z.object({
  action: z.literal("create_lead"),
  title: z.string().trim().min(2).max(140),
  contactName: z.string().trim().min(1).max(120),
  companyName: z.string().trim().max(120).default(""),
  email: z.string().trim().max(140).default(""),
  phone: z.string().trim().max(40).default(""),
  city: z.string().trim().max(80).default(""),
  source: z.string().trim().max(60).default("inbound"),
  estimatedValue: z.coerce.number().min(0).default(0),
  nextFollowUp: z.string().nullable().optional(),
  notes: z.string().trim().max(500).default(""),
});

const AdvanceLeadSchema = z.object({
  action: z.literal("update_lead_stage"),
  leadId: z.string().uuid(),
  stage: z.enum(["new", "qualified", "proposal", "negotiation", "won", "lost"]),
});

const ConvertLeadSchema = z.object({
  action: z.literal("convert_lead"),
  leadId: z.string().uuid(),
});

const CustomersPostSchema = z.union([
  CreateLeadSchema,
  AdvanceLeadSchema,
  ConvertLeadSchema,
  CreateCustomerSchema,
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:customers:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "customers", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, CustomersPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, config, user } = auth.context;
  const payload = parsed.data;

  if (payload.action === "create_lead") {
    const { data, error } = await supabase
      .from("crm_leads")
      .insert({
        tenant_id: tenant.id,
        lead_number: generateDocNumber("LEAD"),
        title: payload.title,
        contact_name: payload.contactName,
        company_name: payload.companyName,
        email: payload.email,
        phone: payload.phone,
        city: payload.city,
        source: payload.source,
        estimated_value_minor: toMinorUnits(payload.estimatedValue),
        next_follow_up: payload.nextFollowUp || null,
        notes: payload.notes,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ lead: data }, { status: 201 });
  }

  if (payload.action === "update_lead_stage") {
    const { data, error } = await supabase
      .from("crm_leads")
      .update({ stage: payload.stage })
      .eq("id", payload.leadId)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ lead: data });
  }

  if (payload.action === "convert_lead") {
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads")
      .select("*")
      .eq("id", payload.leadId)
      .eq("tenant_id", tenant.id)
      .single();

    if (leadErr || !lead) return jsonError("CRM lead not found.", 404);
    if (lead.converted_customer_id) {
      return jsonError("Lead has already been converted to a customer.", 409);
    }

    const { data: cust, error: custErr } = await supabase
      .from("customers")
      .insert({
        tenant_id: tenant.id,
        name: lead.company_name || lead.contact_name,
        email: lead.email,
        phone: lead.phone,
        category: "CRM Converted",
        city: lead.city,
        notes: `Converted from ${lead.lead_number}: ${lead.title}`,
      })
      .select("*")
      .single();

    if (custErr) return jsonError(custErr.message, 400);

    await supabase
      .from("crm_leads")
      .update({ stage: "won", converted_customer_id: cust.id })
      .eq("id", lead.id)
      .eq("tenant_id", tenant.id);

    return NextResponse.json({ customer: cust }, { status: 201 });
  }

  const cf = validateCustomFieldValues(
    config,
    "customers",
    payload.customFields
  );
  if (!cf.valid) return jsonError(cf.errors[0], 400);

  const { data, error } = await supabase
    .from("customers")
    .insert({
      tenant_id: tenant.id,
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      category: payload.category,
      city: payload.city,
      gstin: payload.gstin.toUpperCase(),
      credit_limit_minor: toMinorUnits(payload.creditLimit),
      notes: payload.notes,
      custom_fields: cf.data,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  await emitWorkflowEvent({
    supabase,
    tenantId: tenant.id,
    config,
    trigger: "customer.created",
    actorUserId: user.id,
    title: `New customer: ${data.name}`,
    message: `${data.name} (${data.category}) added to customer directory.`,
    severity: "info",
    metadata: { customer_id: data.id },
  });

  return NextResponse.json({ customer: data }, { status: 201 });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "customers", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (
    !hasContextPermission(
      auth.context,
      "customers.records.update",
      "customers",
      "approve"
    )
  ) {
    return jsonError("You do not have permission to delete customer records.", 403);
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Missing customer id.", 400);

  const { error } = await auth.context.supabase
    .from("customers")
    .delete()
    .eq("id", id)
    .eq("tenant_id", auth.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
