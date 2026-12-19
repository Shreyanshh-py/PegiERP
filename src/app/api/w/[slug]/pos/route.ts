import { NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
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
  const auth = await requireTenantModuleAccess(slug, "pos", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [sessionsRes, txnsRes, productsRes] = await Promise.all([
    supabase
      .from("pos_sessions")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("opened_at", { ascending: false })
      .limit(20),
    supabase
      .from("pos_transactions")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(40),
    supabase
      .from("products")
      .select("id, sku, name, barcode, selling_price, stock_quantity, unit")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  if (sessionsRes.error) return jsonError(sessionsRes.error.message, 500);

  return NextResponse.json({
    sessions: sessionsRes.data ?? [],
    transactions: txnsRes.data ?? [],
    products: productsRes.data ?? [],
  });
}

const PosPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("open_session"),
    branchName: z.string().trim().min(1).max(80).default("Main Counter"),
    cashierName: z.string().trim().min(1).max(100),
    openingCash: z.coerce.number().min(0).default(0),
  }),
  z.object({
    action: z.literal("close_session"),
    sessionId: z.string().uuid(),
    closingCash: z.coerce.number().min(0).default(0),
  }),
  z.object({
    action: z.literal("checkout"),
    sessionId: z.string().uuid(),
    customerName: z.string().trim().max(120).default("Walk-in Customer"),
    paymentMethod: z.enum(["cash", "upi", "card", "split"]),
    discount: z.coerce.number().min(0).default(0),
    gstRate: z.coerce.number().min(0).max(28).default(0),
    items: z
      .array(
        z.object({
          productId: z.string().uuid(),
          qty: z.coerce.number().int().min(1),
        })
      )
      .min(1)
      .max(50),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:pos:write", limit: 120, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "pos", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, PosPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = auth.context;
  const payload = parsed.data;

  if (payload.action === "open_session") {
    const { data, error } = await supabase
      .from("pos_sessions")
      .insert({
        tenant_id: tenant.id,
        session_number: generateDocNumber("POS-REG"),
        branch_name: payload.branchName,
        cashier_name: payload.cashierName,
        opening_cash_minor: toMinorUnits(payload.openingCash),
        status: "open",
        opened_by: user.id,
      })
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ session: data }, { status: 201 });
  }

  if (payload.action === "close_session") {
    const { data, error } = await supabase
      .from("pos_sessions")
      .update({
        status: "closed",
        closing_cash_minor: toMinorUnits(payload.closingCash),
        closed_at: new Date().toISOString(),
      })
      .eq("id", payload.sessionId)
      .eq("tenant_id", tenant.id)
      .eq("status", "open")
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ session: data });
  }

  const { data, error } = await supabase.rpc("complete_pos_checkout", {
    p_tenant_id: tenant.id,
    p_session_id: payload.sessionId,
    p_customer_name: payload.customerName,
    p_payment_method: payload.paymentMethod,
    p_discount_minor: toMinorUnits(payload.discount),
    p_gst_rate: payload.gstRate,
    p_items: payload.items,
  });

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ checkout: data }, { status: 201 });
}
