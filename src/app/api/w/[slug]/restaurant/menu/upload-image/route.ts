import { NextResponse } from "next/server";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";
import { enforceDistributedRateLimit, jsonError } from "@/lib/erp/api-helpers";

const ALLOWED_MIMES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:restaurant:menu:upload", limit: 20, windowMs: 60_000 },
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
    return jsonError("Permission denied to upload menu images.", 403);
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return jsonError("Please attach a food image (PNG, JPG, or WebP).", 400);
  }

  const ext = ALLOWED_MIMES[file.type];
  if (!ext) {
    return jsonError("Supported formats: PNG, JPG, or WebP.", 400);
  }
  if (file.size > MAX_BYTES) {
    return jsonError("Image must be 2 MB or smaller.", 400);
  }

  const { supabase, tenant, user } = resolved.context;
  const objectPath = `user/${user.id}/menu-${tenant.slug}-${Date.now()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await supabase.storage
    .from("tenant-assets")
    .upload(objectPath, buffer, {
      contentType: file.type,
      upsert: true,
    });

  if (uploadError) {
    return jsonError(uploadError.message, 500);
  }

  // Long-lived signed URL (1 year) for customer menu rendering without making bucket public
  const { data: signedData } = await supabase.storage
    .from("tenant-assets")
    .createSignedUrl(objectPath, 60 * 60 * 24 * 365);

  return NextResponse.json({
    uploaded: true,
    storagePath: objectPath,
    imageUrl: signedData?.signedUrl ?? null,
  });
}
