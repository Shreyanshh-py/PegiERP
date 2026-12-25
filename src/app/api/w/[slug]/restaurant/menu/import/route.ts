import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { toMinorUnits } from "@/lib/erp/money";
import { logEvent } from "@/lib/observability/logger";
import {
  ALLOWED_MENU_SCAN_MIMES,
  MAX_MENU_SCAN_BYTES,
  normalizeScannedMenu,
  ScannedMenuItemSchema,
} from "@/lib/restaurant/menu-scanner-rules";
import { extractMenuFromUploadedFile } from "@/lib/restaurant/menu-scanner";

export const maxDuration = 30;

const CommitImportSchema = z.object({
  action: z.literal("commit"),
  skipDuplicates: z.boolean().optional().default(true),
  items: z.array(ScannedMenuItemSchema).min(1).max(200),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:menu:import", limit: 15, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  if (
    resolved.context.roleKey !== "owner" &&
    !hasContextPermission(
      resolved.context,
      "restaurant_menu.items.manage",
      "restaurant_menu",
      "write"
    )
  ) {
    return jsonError("Permission denied to scan or import menu items.", 403);
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

  // Branch 1: Scan uploaded PDF or Image via multipart/form-data
  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return jsonError("Could not parse uploaded file.", 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonError("Please attach a menu PDF or image (PNG, JPG, WebP).", 400);
    }

    if (!(ALLOWED_MENU_SCAN_MIMES as readonly string[]).includes(file.type)) {
      return jsonError(
        "Unsupported file type. Upload a PDF, PNG, JPG, or WebP menu.",
        400
      );
    }

    if (file.size === 0) {
      return jsonError("Uploaded file is empty.", 400);
    }

    if (file.size > MAX_MENU_SCAN_BYTES) {
      return jsonError(
        "Menu file must be 4 MB or smaller. Try compressing the PDF or uploading clear JPG photos.",
        400
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extracted = await extractMenuFromUploadedFile({
      buffer,
      mimeType: file.type,
    });

    if (!extracted.ok) {
      return jsonError(extracted.error, extracted.status);
    }

    logEvent({
      level: "info",
      event: "restaurant.menu_scan.completed",
      route: "/api/w/[slug]/restaurant/menu/import",
      metadata: {
        mimeType: file.type,
        categoriesCount: extracted.data.categories.length,
        itemsCount: extracted.data.items.length,
        provider: extracted.data.provider,
        model: extracted.data.model,
      },
    });

    return NextResponse.json({
      ok: true,
      fileName: file.name,
      ...extracted.data,
    });
  }

  // Branch 2: Commit reviewed items to database (bulk create categories + items)
  const parsed = await parseJsonBody(request, CommitImportSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = resolved.context;
  const normalized = normalizeScannedMenu(parsed.data.items);
  if (normalized.items.length === 0) {
    return jsonError("No valid items provided for import.", 400);
  }

  // 1. Load existing categories & items for idempotent deduplication
  const [{ data: existingCats }, { data: existingItems }] = await Promise.all([
    supabase
      .from("restaurant_menu_categories")
      .select("id, name, sort_order")
      .eq("tenant_id", tenant.id),
    supabase
      .from("restaurant_menu_items")
      .select("id, category_id, name")
      .eq("tenant_id", tenant.id),
  ]);

  const catIdByLower = new Map<string, string>();
  let nextSort = 0;
  for (const c of existingCats ?? []) {
    catIdByLower.set(c.name.trim().toLowerCase(), c.id);
    if (Number(c.sort_order ?? 0) >= nextSort) {
      nextSort = Number(c.sort_order ?? 0) + 1;
    }
  }

  let createdCategories = 0;
  for (const catName of normalized.categories) {
    const key = catName.trim().toLowerCase();
    if (catIdByLower.has(key)) continue;

    const { data: created, error: catErr } = await supabase
      .from("restaurant_menu_categories")
      .insert({
        tenant_id: tenant.id,
        name: catName,
        description: "",
        sort_order: nextSort,
        is_active: true,
      })
      .select("id, name")
      .single();

    if (catErr) {
      // Handle race/case conflict gracefully
      const { data: retry } = await supabase
        .from("restaurant_menu_categories")
        .select("id")
        .eq("tenant_id", tenant.id)
        .ilike("name", catName)
        .maybeSingle();
      if (retry?.id) {
        catIdByLower.set(key, retry.id);
      } else {
        return jsonError(`Could not create category "${catName}": ${catErr.message}`, 400);
      }
    } else if (created) {
      catIdByLower.set(key, created.id);
      createdCategories += 1;
      nextSort += 1;
    }
  }

  const existingItemKeys = new Set(
    (existingItems ?? []).map(
      (i) => `${i.category_id}::${i.name.trim().toLowerCase()}`
    )
  );

  const rowsToInsert: Array<Record<string, unknown>> = [];
  let skippedDuplicates = 0;

  for (const item of normalized.items) {
    const catId = catIdByLower.get(item.category.trim().toLowerCase());
    if (!catId) continue;

    const itemKey = `${catId}::${item.name.trim().toLowerCase()}`;
    if (parsed.data.skipDuplicates && existingItemKeys.has(itemKey)) {
      skippedDuplicates += 1;
      continue;
    }
    existingItemKeys.add(itemKey);

    rowsToInsert.push({
      tenant_id: tenant.id,
      category_id: catId,
      name: item.name,
      description: item.description,
      price_minor: toMinorUnits(item.price),
      image_url: null,
      is_veg: item.is_veg,
      is_available: true,
      in_stock: true,
      gst_rate_pct: item.gst_rate_pct,
      hsn_sac_code: "996331",
      prep_time_mins: item.prep_time_mins,
      variants: item.variants.map((v) => ({
        name: v.name,
        price_minor: toMinorUnits(v.price),
      })),
      addons: item.addons.map((a) => ({
        name: a.name,
        price_minor: toMinorUnits(a.price),
        is_veg: a.is_veg,
      })),
    });
  }

  if (rowsToInsert.length > 0) {
    const { error: insErr } = await supabase
      .from("restaurant_menu_items")
      .insert(rowsToInsert);
    if (insErr) {
      return jsonError(`Menu import failed: ${insErr.message}`, 400);
    }
  }

  await supabase.from("audit_logs").insert({
    tenant_id: tenant.id,
    actor_user_id: user.id,
    action: "restaurant.menu_bulk_imported",
    resource_type: "restaurant_menu",
    resource_id: tenant.slug,
    metadata: {
      createdCategories,
      createdItems: rowsToInsert.length,
      skippedDuplicates,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      createdCategories,
      createdItems: rowsToInsert.length,
      skippedDuplicates,
    },
    { status: 201 }
  );
}
