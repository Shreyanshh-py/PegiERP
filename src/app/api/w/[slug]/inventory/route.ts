import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
  resolveTenantContext,
} from "@/lib/tenant/context";
import {
  hasModulePermission,
  validateCustomFieldValues,
} from "@/lib/tenant/permissions";
import { emitWorkflowEvent } from "@/lib/erp/workflow-engine";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const { supabase, tenant, config, roleKey, warehouseScope } = resolved.context;
  const canReadInventory =
    config.modules.includes("inventory") &&
    hasModulePermission(config, roleKey, "inventory", "read");
  const canReadWarehouses =
    (config.modules.includes("warehouses") &&
      hasModulePermission(config, roleKey, "warehouses", "read")) ||
    canReadInventory;

  if (!canReadInventory && !canReadWarehouses) {
    return jsonError(
      `Role '${roleKey}' does not have read access to inventory or warehouses.`,
      403
    );
  }

  let productsQ = supabase
    .from("products")
    .select(
      "id, sku, name, category, unit, barcode, hsn_code, track_batches, warehouse_id, cost_price, selling_price, stock_quantity, reorder_level, custom_fields, created_at"
    )
    .eq("tenant_id", tenant.id);
  let warehousesQ = supabase
    .from("warehouses")
    .select("id, name, code, location, is_default, is_active, custom_fields")
    .eq("tenant_id", tenant.id);
  let movementsQ = supabase
    .from("stock_movements")
    .select(
      "id, product_id, warehouse_id, movement_type, quantity, previous_stock, new_stock, reference_type, reference_id, notes, created_at"
    )
    .eq("tenant_id", tenant.id);
  let whStockQ = supabase
    .from("warehouse_stock")
    .select("id, warehouse_id, product_id, on_hand_qty, reserved_qty, bin_location")
    .eq("tenant_id", tenant.id);
  let batchesQ = supabase
    .from("stock_batches")
    .select("id, product_id, warehouse_id, lot_number, serial_number, manufacture_date, expiry_date, quantity, notes, created_at")
    .eq("tenant_id", tenant.id);
  let transfersQ = supabase
    .from("stock_transfers")
    .select("id, transfer_number, from_warehouse_id, to_warehouse_id, status, items, notes, completed_at, created_at")
    .eq("tenant_id", tenant.id);
  let auditsQ = supabase
    .from("stock_audits")
    .select("id, audit_number, warehouse_id, product_id, expected_qty, counted_qty, variance_qty, reason, created_at")
    .eq("tenant_id", tenant.id);

  // P2-3: Enforce warehouse-level restriction when member is scoped to a single branch/warehouse
  if (warehouseScope) {
    productsQ = productsQ.or(`warehouse_id.eq.${warehouseScope},warehouse_id.is.null`);
    warehousesQ = warehousesQ.eq("id", warehouseScope);
    movementsQ = movementsQ.eq("warehouse_id", warehouseScope);
    whStockQ = whStockQ.eq("warehouse_id", warehouseScope);
    batchesQ = batchesQ.eq("warehouse_id", warehouseScope);
    transfersQ = transfersQ.or(
      `from_warehouse_id.eq.${warehouseScope},to_warehouse_id.eq.${warehouseScope}`
    );
    auditsQ = auditsQ.eq("warehouse_id", warehouseScope);
  }

  const [
    productsRes,
    warehousesRes,
    movementsRes,
    whStockRes,
    batchesRes,
    transfersRes,
    auditsRes,
  ] = await Promise.all([
    productsQ.order("created_at", { ascending: false }),
    warehousesQ.order("created_at", { ascending: true }),
    movementsQ.order("created_at", { ascending: false }).limit(30),
    whStockQ,
    batchesQ.order("expiry_date", { ascending: true }),
    transfersQ.order("created_at", { ascending: false }).limit(25),
    auditsQ.order("created_at", { ascending: false }).limit(25),
  ]);

  if (productsRes.error) return jsonError(productsRes.error.message, 500);

  const products = productsRes.data ?? [];
  const reorderSuggestions = products
    .filter((p) => Number(p.stock_quantity) <= Number(p.reorder_level))
    .map((p) => ({
      productId: p.id,
      sku: p.sku,
      name: p.name,
      currentStock: Number(p.stock_quantity),
      reorderLevel: Number(p.reorder_level),
      suggestedOrderQty: Math.max(
        10,
        Number(p.reorder_level) * 2 - Number(p.stock_quantity)
      ),
    }));

  return NextResponse.json({
    products,
    warehouses: warehousesRes.data ?? [],
    movements: movementsRes.data ?? [],
    warehouseStock: whStockRes.data ?? [],
    batches: batchesRes.data ?? [],
    transfers: transfersRes.data ?? [],
    audits: auditsRes.data ?? [],
    reorderSuggestions,
  });
}

const CreateProductSchema = z.object({
  action: z.literal("create_product").optional(),
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(140),
  category: z.string().trim().max(80).default("General"),
  unit: z.string().trim().max(24).default("pcs"),
  barcode: z.string().trim().max(64).default(""),
  hsnCode: z.string().trim().max(24).default(""),
  trackBatches: z.boolean().optional().default(false),
  warehouseId: z.string().uuid().nullable().optional(),
  costPrice: z.coerce.number().min(0).default(0),
  sellingPrice: z.coerce.number().min(0).default(0),
  stockQuantity: z.coerce.number().int().min(0).default(0),
  reorderLevel: z.coerce.number().int().min(0).default(10),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

const CreateWarehouseSchema = z.object({
  action: z.literal("create_warehouse"),
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().min(1).max(32),
  location: z.string().trim().max(160).default(""),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

const AdjustStockSchema = z.object({
  action: z.literal("adjust_stock"),
  productId: z.string().uuid(),
  movementType: z.enum(["in", "out", "adjustment"]),
  quantity: z.coerce.number().int().min(1),
  notes: z.string().trim().max(240).default(""),
});

const TransferStockSchema = z.object({
  action: z.literal("transfer_stock"),
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.coerce.number().int().min(1),
  notes: z.string().trim().max(240).default(""),
});

const CreateBatchSchema = z.object({
  action: z.literal("create_batch"),
  productId: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  lotNumber: z.string().trim().min(1).max(60),
  serialNumber: z.string().trim().max(80).default(""),
  manufactureDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  quantity: z.coerce.number().int().min(0),
  notes: z.string().trim().max(240).default(""),
});

const RecordAuditSchema = z.object({
  action: z.literal("record_audit"),
  warehouseId: z.string().uuid().nullable().optional(),
  productId: z.string().uuid(),
  countedQty: z.coerce.number().int().min(0),
  reason: z.string().trim().max(240).default("Physical cycle count"),
});

const InventoryPostSchema = z.union([
  CreateWarehouseSchema,
  AdjustStockSchema,
  TransferStockSchema,
  CreateBatchSchema,
  RecordAuditSchema,
  CreateProductSchema,
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:inventory:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, InventoryPostSchema);
  if (!parsed.ok) return parsed.response;

  const payload = parsed.data;
  const requiredModule =
    payload.action === "create_warehouse" || payload.action === "transfer_stock"
      ? "warehouses"
      : "inventory";
  const auth = await requireTenantModuleAccess(
    slug,
    requiredModule,
    payload.action === "transfer_stock" ? "read" : "write"
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, config, user, warehouseScope } = auth.context;

  // Enforce exact granular IAM permissions per inventory action
  if (
    (payload.action === undefined || payload.action === "create_product") &&
    !hasContextPermission(auth.context, "inventory.products.create", "inventory", "write")
  ) {
    return jsonError("You do not have permission to create products.", 403);
  }
  if (
    (payload.action === "adjust_stock" || payload.action === "record_audit") &&
    !hasContextPermission(auth.context, "inventory.stock.adjust", "inventory", "write")
  ) {
    return jsonError("You do not have permission to adjust stock or record cycle counts.", 403);
  }
  if (
    payload.action === "transfer_stock" &&
    !hasContextPermission(auth.context, "inventory.stock.transfer", "warehouses", "write")
  ) {
    return jsonError("You do not have permission to transfer warehouse stock.", 403);
  }
  if (
    payload.action === "create_warehouse" &&
    !hasContextPermission(auth.context, "warehouses.locations.manage", "warehouses", "write")
  ) {
    return jsonError("You do not have permission to create warehouses.", 403);
  }

  // P2-3: Block warehouse-scoped members from mutating outside their assigned warehouse
  if (warehouseScope) {
    if (payload.action === "create_warehouse") {
      return jsonError("Warehouse-scoped accounts cannot create new warehouses.", 403);
    }
    if (
      "warehouseId" in payload &&
      payload.warehouseId &&
      payload.warehouseId !== warehouseScope
    ) {
      return jsonError("Action denied: target warehouse is outside your assigned branch.", 403);
    }
    if (
      payload.action === "transfer_stock" &&
      payload.fromWarehouseId !== warehouseScope
    ) {
      return jsonError("You can only initiate stock transfers out of your assigned warehouse.", 403);
    }
  }

  if (payload.action === "create_warehouse") {
    const cf = validateCustomFieldValues(config, "warehouses", payload.customFields);
    if (!cf.valid) return jsonError(cf.errors[0], 400);

    const { data, error } = await supabase
      .from("warehouses")
      .insert({
        tenant_id: tenant.id,
        name: payload.name,
        code: payload.code.toUpperCase(),
        location: payload.location,
        custom_fields: cf.data,
      })
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ warehouse: data }, { status: 201 });
  }

  if (payload.action === "transfer_stock") {
    const { data, error } = await supabase.rpc("execute_stock_transfer", {
      p_tenant_id: tenant.id,
      p_from_warehouse_id: payload.fromWarehouseId,
      p_to_warehouse_id: payload.toWarehouseId,
      p_product_id: payload.productId,
      p_quantity: payload.quantity,
      p_notes: payload.notes,
    });
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ transfer: data }, { status: 201 });
  }

  if (payload.action === "create_batch") {
    const { data, error } = await supabase
      .from("stock_batches")
      .upsert(
        {
          tenant_id: tenant.id,
          product_id: payload.productId,
          warehouse_id: payload.warehouseId ?? null,
          lot_number: payload.lotNumber.toUpperCase(),
          serial_number: payload.serialNumber,
          manufacture_date: payload.manufactureDate || null,
          expiry_date: payload.expiryDate || null,
          quantity: payload.quantity,
          notes: payload.notes,
        },
        { onConflict: "tenant_id,product_id,lot_number" }
      )
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ batch: data }, { status: 201 });
  }

  if (payload.action === "record_audit") {
    const { data: product, error: prodErr } = await supabase
      .from("products")
      .select("id, name, stock_quantity")
      .eq("id", payload.productId)
      .eq("tenant_id", tenant.id)
      .single();

    if (prodErr || !product) return jsonError("Product not found.", 404);

    const expected = Number(product.stock_quantity ?? 0);
    const variance = payload.countedQty - expected;

    if (variance !== 0) {
      const { error: adjErr } = await supabase.rpc("adjust_product_stock", {
        p_tenant_id: tenant.id,
        p_product_id: payload.productId,
        p_movement_type: "adjustment",
        p_quantity: payload.countedQty,
        p_notes: `Audit variance (${variance >= 0 ? "+" : ""}${variance}): ${payload.reason}`,
      });
      if (adjErr) return jsonError(adjErr.message, 400);
    }

    const { data: audit, error: auditErr } = await supabase
      .from("stock_audits")
      .insert({
        tenant_id: tenant.id,
        audit_number: generateDocNumber("AUD"),
        warehouse_id: payload.warehouseId ?? null,
        product_id: payload.productId,
        expected_qty: expected,
        counted_qty: payload.countedQty,
        variance_qty: variance,
        reason: payload.reason,
        audited_by: user.id,
      })
      .select("*")
      .single();

    if (auditErr) return jsonError(auditErr.message, 400);
    return NextResponse.json({ audit }, { status: 201 });
  }

  if (payload.action === "adjust_stock") {
    const { data, error } = await supabase.rpc("adjust_product_stock", {
      p_tenant_id: tenant.id,
      p_product_id: payload.productId,
      p_movement_type: payload.movementType,
      p_quantity: payload.quantity,
      p_notes: payload.notes,
    });

    if (error) return jsonError(error.message, 400);

    const result = data as {
      product_id: string;
      name: string;
      new_stock: number;
      reorder_level: number;
      below_threshold: boolean;
    };

    if (result.below_threshold) {
      await emitWorkflowEvent({
        supabase,
        tenantId: tenant.id,
        config,
        trigger: "inventory.below_threshold",
        actorUserId: user.id,
        title: `Low stock: ${result.name}`,
        message: `Stock is at ${result.new_stock} (reorder level ${result.reorder_level}).`,
        severity: "warning",
        metadata: result,
      });
    }

    return NextResponse.json({ adjustment: result });
  }

  const cf = validateCustomFieldValues(config, "products", payload.customFields);
  if (!cf.valid) return jsonError(cf.errors[0], 400);

  const { data: product, error } = await supabase
    .from("products")
    .insert({
      tenant_id: tenant.id,
      sku: payload.sku.toUpperCase(),
      name: payload.name,
      category: payload.category,
      unit: payload.unit,
      barcode: payload.barcode,
      hsn_code: payload.hsnCode,
      track_batches: payload.trackBatches,
      warehouse_id: payload.warehouseId ?? null,
      cost_price: payload.costPrice,
      selling_price: payload.sellingPrice,
      stock_quantity: payload.stockQuantity,
      reorder_level: payload.reorderLevel,
      custom_fields: cf.data,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);

  if (product.warehouse_id) {
    await supabase.from("warehouse_stock").upsert(
      {
        tenant_id: tenant.id,
        warehouse_id: product.warehouse_id,
        product_id: product.id,
        on_hand_qty: product.stock_quantity,
      },
      { onConflict: "tenant_id,warehouse_id,product_id" }
    );
  }

  if (product.stock_quantity > 0) {
    await supabase.from("stock_movements").insert({
      tenant_id: tenant.id,
      product_id: product.id,
      warehouse_id: product.warehouse_id,
      movement_type: "in",
      quantity: product.stock_quantity,
      previous_stock: 0,
      new_stock: product.stock_quantity,
      reference_type: "opening_balance",
      notes: "Initial stock on product creation",
      created_by: user.id,
    });
  }

  if (product.stock_quantity <= product.reorder_level) {
    await emitWorkflowEvent({
      supabase,
      tenantId: tenant.id,
      config,
      trigger: "inventory.below_threshold",
      actorUserId: user.id,
      title: `Low stock: ${product.name}`,
      message: `Opening stock (${product.stock_quantity}) is at or below reorder level (${product.reorder_level}).`,
      severity: "warning",
      metadata: { product_id: product.id, sku: product.sku },
    });
  }

  return NextResponse.json({ product }, { status: 201 });
}

const UpdateProductSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(140).optional(),
  category: z.string().trim().max(80).optional(),
  barcode: z.string().trim().max(64).optional(),
  hsnCode: z.string().trim().max(24).optional(),
  costPrice: z.coerce.number().min(0).optional(),
  sellingPrice: z.coerce.number().min(0).optional(),
  reorderLevel: z.coerce.number().int().min(0).optional(),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "inventory", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (!hasContextPermission(auth.context, "inventory.products.update", "inventory", "write")) {
    return jsonError("You do not have permission to update products.", 403);
  }

  const parsed = await parseJsonBody(request, UpdateProductSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, config } = auth.context;
  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.category !== undefined) patch.category = parsed.data.category;
  if (parsed.data.barcode !== undefined) patch.barcode = parsed.data.barcode;
  if (parsed.data.hsnCode !== undefined) patch.hsn_code = parsed.data.hsnCode;
  if (parsed.data.costPrice !== undefined) patch.cost_price = parsed.data.costPrice;
  if (parsed.data.sellingPrice !== undefined)
    patch.selling_price = parsed.data.sellingPrice;
  if (parsed.data.reorderLevel !== undefined)
    patch.reorder_level = parsed.data.reorderLevel;

  if (parsed.data.customFields !== undefined) {
    const cf = validateCustomFieldValues(
      config,
      "products",
      parsed.data.customFields
    );
    if (!cf.valid) return jsonError(cf.errors[0], 400);
    patch.custom_fields = cf.data;
  }

  const { data, error } = await supabase
    .from("products")
    .update(patch)
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ product: data });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "inventory", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (!hasContextPermission(auth.context, "inventory.products.delete", "inventory", "write")) {
    return jsonError("You do not have permission to delete products.", 403);
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Missing product id.", 400);

  const { error } = await auth.context.supabase
    .from("products")
    .delete()
    .eq("id", id)
    .eq("tenant_id", auth.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
