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
  const auth = await requireTenantModuleAccess(slug, "production", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [bomsRes, wcRes, woRes, prodRes, whRes] = await Promise.all([
    supabase
      .from("boms")
      .select("*, bom_lines(id, raw_product_id, qty_per_batch, scrap_pct)")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("work_centers")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("code", { ascending: true }),
    supabase
      .from("work_orders")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("products")
      .select("id, sku, name, stock_quantity, unit")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("warehouses")
      .select("id, name, code")
      .eq("tenant_id", tenant.id)
      .eq("is_active", true),
  ]);

  if (bomsRes.error) return jsonError(bomsRes.error.message, 500);

  return NextResponse.json({
    boms: bomsRes.data ?? [],
    workCenters: wcRes.data ?? [],
    workOrders: woRes.data ?? [],
    products: prodRes.data ?? [],
    warehouses: whRes.data ?? [],
  });
}

const ProductionPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_work_center"),
    code: z.string().trim().min(1).max(30),
    name: z.string().trim().min(1).max(100),
    capacityPerDay: z.coerce.number().int().min(1).default(100),
    hourlyCost: z.coerce.number().min(0).default(0),
  }),
  z.object({
    action: z.literal("create_bom"),
    code: z.string().trim().min(1).max(30),
    name: z.string().trim().min(1).max(120),
    finishedProductId: z.string().uuid(),
    outputQty: z.coerce.number().int().min(1).default(1),
    notes: z.string().trim().max(300).default(""),
    lines: z
      .array(
        z.object({
          rawProductId: z.string().uuid(),
          qtyPerBatch: z.coerce.number().int().min(1),
          scrapPct: z.coerce.number().min(0).max(100).default(0),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal("create_work_order"),
    bomId: z.string().uuid(),
    warehouseId: z.string().uuid().nullable().optional(),
    workCenterId: z.string().uuid().nullable().optional(),
    plannedQty: z.coerce.number().int().min(1),
    scheduledDate: z.string().nullable().optional(),
    notes: z.string().trim().max(300).default(""),
  }),
  z.object({
    action: z.literal("start_work_order"),
    workOrderId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("complete_work_order"),
    workOrderId: z.string().uuid(),
    producedQty: z.coerce.number().int().min(1),
    scrapQty: z.coerce.number().int().min(0).default(0),
    qcStatus: z.enum(["passed", "rework"]).default("passed"),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:production:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, ProductionPostSchema);
  if (!parsed.ok) return parsed.response;

  const needsApprove = parsed.data.action === "complete_work_order";
  const auth = await requireTenantModuleAccess(
    slug,
    "production",
    needsApprove ? "approve" : "write"
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, user } = auth.context;
  const payload = parsed.data;

  switch (payload.action) {
    case "create_work_center": {
      const { data, error } = await supabase
        .from("work_centers")
        .insert({
          tenant_id: tenant.id,
          code: payload.code.toUpperCase(),
          name: payload.name,
          capacity_per_day: payload.capacityPerDay,
          hourly_cost_minor: toMinorUnits(payload.hourlyCost),
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ workCenter: data }, { status: 201 });
    }

    case "create_bom": {
      const { data: bom, error: bomErr } = await supabase
        .from("boms")
        .insert({
          tenant_id: tenant.id,
          code: payload.code.toUpperCase(),
          name: payload.name,
          finished_product_id: payload.finishedProductId,
          output_qty: payload.outputQty,
          notes: payload.notes,
        })
        .select("*")
        .single();
      if (bomErr || !bom) return jsonError(bomErr?.message ?? "Failed to create BOM.", 400);

      const { error: lineErr } = await supabase.from("bom_lines").insert(
        payload.lines.map((l) => ({
          tenant_id: tenant.id,
          bom_id: bom.id,
          raw_product_id: l.rawProductId,
          qty_per_batch: l.qtyPerBatch,
          scrap_pct: l.scrapPct,
        }))
      );
      if (lineErr) return jsonError(lineErr.message, 400);
      return NextResponse.json({ bom }, { status: 201 });
    }

    case "create_work_order": {
      const { data: bom, error: bomErr } = await supabase
        .from("boms")
        .select("id, finished_product_id")
        .eq("id", payload.bomId)
        .eq("tenant_id", tenant.id)
        .single();
      if (bomErr || !bom) return jsonError("Selected BOM not found.", 404);

      const { data: wo, error: woErr } = await supabase
        .from("work_orders")
        .insert({
          tenant_id: tenant.id,
          wo_number: generateDocNumber("WO"),
          bom_id: bom.id,
          finished_product_id: bom.finished_product_id,
          warehouse_id: payload.warehouseId ?? null,
          work_center_id: payload.workCenterId ?? null,
          planned_qty: payload.plannedQty,
          scheduled_date: payload.scheduledDate || null,
          notes: payload.notes,
          created_by: user.id,
        })
        .select("*")
        .single();
      if (woErr) return jsonError(woErr.message, 400);
      return NextResponse.json({ workOrder: wo }, { status: 201 });
    }

    case "start_work_order": {
      const { data, error } = await supabase
        .from("work_orders")
        .update({ status: "in_progress" })
        .eq("id", payload.workOrderId)
        .eq("tenant_id", tenant.id)
        .eq("status", "planned")
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ workOrder: data });
    }

    case "complete_work_order": {
      const { data, error } = await supabase.rpc("complete_work_order", {
        p_tenant_id: tenant.id,
        p_wo_id: payload.workOrderId,
        p_produced_qty: payload.producedQty,
        p_scrap_qty: payload.scrapQty,
        p_qc_status: payload.qcStatus,
      });
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ result: data });
    }
  }
}
