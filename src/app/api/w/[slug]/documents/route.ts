import { NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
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
  const auth = await requireTenantModuleAccess(slug, "documents", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { data, error } = await auth.context.supabase
    .from("workspace_documents")
    .select("*")
    .eq("tenant_id", auth.context.tenant.id)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ documents: data ?? [] });
}

const DocumentsPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_document"),
    title: z.string().trim().min(2).max(160),
    category: z.string().trim().max(60).default("Policy"),
    linkedModule: z.string().trim().max(40).default("general"),
    linkedRef: z.string().trim().max(80).default(""),
    contentNotes: z.string().trim().max(4000).default(""),
  }),
  z.object({
    action: z.literal("bump_version"),
    documentId: z.string().uuid(),
    contentNotes: z.string().trim().max(4000),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:documents:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "documents", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, DocumentsPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = auth.context;
  const payload = parsed.data;

  if (payload.action === "bump_version") {
    const { data: existing, error: fetchErr } = await supabase
      .from("workspace_documents")
      .select("id, version")
      .eq("id", payload.documentId)
      .eq("tenant_id", tenant.id)
      .single();
    if (fetchErr || !existing) return jsonError("Document not found.", 404);

    const { data, error } = await supabase
      .from("workspace_documents")
      .update({
        version: Number(existing.version) + 1,
        content_notes: payload.contentNotes,
      })
      .eq("id", existing.id)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ document: data });
  }

  const { data, error } = await supabase
    .from("workspace_documents")
    .insert({
      tenant_id: tenant.id,
      doc_number: generateDocNumber("DOC"),
      title: payload.title,
      category: payload.category,
      linked_module: payload.linkedModule,
      linked_ref: payload.linkedRef,
      version: 1,
      content_notes: payload.contentNotes,
      uploaded_by: user.id,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ document: data }, { status: 201 });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "documents", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Missing document id.", 400);

  const { error } = await auth.context.supabase
    .from("workspace_documents")
    .delete()
    .eq("id", id)
    .eq("tenant_id", auth.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
