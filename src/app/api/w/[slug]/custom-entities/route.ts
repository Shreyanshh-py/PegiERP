import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveTenantContext } from "@/lib/tenant/context";
import {
  hasCustomEntityPermission,
  validateCustomEntityRecordData,
} from "@/lib/tenant/permissions";
import { jsonError, parseJsonBody } from "@/lib/erp/api-helpers";

const UuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const entitySlug = new URL(request.url).searchParams.get("entity");
  const { supabase, tenant, config, roleKey } = resolved.context;

  if (
    entitySlug &&
    !hasCustomEntityPermission(config, roleKey, entitySlug, "read")
  ) {
    return jsonError("You do not have read access to this custom object.", 403);
  }

  let query = supabase
    .from("custom_entity_records")
    .select("id, entity_slug, title, status, data, created_at")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false });

  if (entitySlug) {
    query = query.eq("entity_slug", entitySlug);
  } else {
    const allowedSlugs = config.customEntities
      .filter((e) => hasCustomEntityPermission(config, roleKey, e.slug, "read"))
      .map((e) => e.slug);
    if (allowedSlugs.length === 0) {
      return NextResponse.json({ records: [] });
    }
    query = query.in("entity_slug", allowedSlugs);
  }

  const { data, error } = await query;
  if (error) return jsonError(error.message, 500);

  return NextResponse.json({ records: data ?? [] });
}

const CreateEntityRecordSchema = z.object({
  entitySlug: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  title: z.string().trim().min(1).max(160),
  status: z.string().trim().min(1).max(40).default("open"),
  data: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const { supabase, tenant, config, user, roleKey, trialExpired } =
    resolved.context;

  if (trialExpired) {
    return jsonError(
      "Your 14-day free trial has expired. Upgrade your plan to continue creating records.",
      402
    );
  }

  const parsed = await parseJsonBody(request, CreateEntityRecordSchema);
  if (!parsed.ok) return parsed.response;

  const entityDef = config.customEntities.find(
    (e) => e.slug === parsed.data.entitySlug
  );
  if (!entityDef) {
    return jsonError("Custom entity is not configured in this workspace.", 404);
  }

  if (
    !hasCustomEntityPermission(config, roleKey, parsed.data.entitySlug, "write")
  ) {
    return jsonError(
      `Role '${roleKey}' does not have write access to '${entityDef.name}'.`,
      403
    );
  }

  const validatedFields = validateCustomEntityRecordData(
    entityDef.fields,
    parsed.data.data
  );
  if (!validatedFields.valid) {
    return jsonError(validatedFields.errors[0], 400);
  }

  const { data, error } = await supabase
    .from("custom_entity_records")
    .insert({
      tenant_id: tenant.id,
      entity_slug: parsed.data.entitySlug,
      title: parsed.data.title,
      status: parsed.data.status,
      data: validatedFields.data,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ record: data }, { status: 201 });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) return jsonError(resolved.error, resolved.status);

  const { supabase, tenant, config, roleKey, trialExpired } = resolved.context;

  if (trialExpired) {
    return jsonError(
      "Your 14-day free trial has expired. Upgrade your plan to modify records.",
      402
    );
  }

  const rawId = new URL(request.url).searchParams.get("id");
  const parsedId = UuidSchema.safeParse(rawId);
  if (!parsedId.success) {
    return jsonError("Valid record id is required.", 400);
  }

  const { data: existing, error: lookupError } = await supabase
    .from("custom_entity_records")
    .select("id, entity_slug")
    .eq("id", parsedId.data)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (lookupError) return jsonError(lookupError.message, 400);
  if (!existing) return jsonError("Record not found.", 404);

  if (
    !hasCustomEntityPermission(config, roleKey, existing.entity_slug, "write")
  ) {
    return jsonError(
      `Role '${roleKey}' does not have delete access to '${existing.entity_slug}'.`,
      403
    );
  }

  const { error } = await supabase
    .from("custom_entity_records")
    .delete()
    .eq("id", existing.id)
    .eq("tenant_id", tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
