import { NextResponse } from "next/server";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { enforceDistributedRateLimit } from "@/lib/erp/api-helpers";

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(request: Request) {
  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:onboarding:upload-logo",
    limit: 10,
    windowMs: 60_000,
  });
  if (rl) return rl;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please attach a logo image file." },
        { status: 400 }
      );
    }

    const ext = ALLOWED_MIME_TYPES[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Supported formats: PNG, JPG, WebP, or SVG." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Logo file must be 2 MB or smaller." },
        { status: 400 }
      );
    }

    if (!hasSupabaseConfig()) {
      return NextResponse.json({
        uploaded: false,
        clientPreviewOnly: true,
        message: "Using local browser preview until Supabase Storage is configured.",
      });
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Storage client unavailable." },
        { status: 500 }
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sign in to upload logos to Supabase Storage." },
        { status: 401 }
      );
    }

    const objectPath = `user/${user.id}/logo-${Date.now()}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    if (ext === "svg") {
      const svgText = buffer.toString("utf8");
      if (/<script[\s>]|on\w+\s*=|javascript:/i.test(svgText)) {
        return NextResponse.json(
          { error: "SVG contains disallowed executable content." },
          { status: 400 }
        );
      }
    }

    const { error: uploadError } = await supabase.storage
      .from("tenant-assets")
      .upload(objectPath, buffer, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: uploadError.message },
        { status: 500 }
      );
    }

    const { data: signedData } = await supabase.storage
      .from("tenant-assets")
      .createSignedUrl(objectPath, 60 * 60 * 24 * 7);

    return NextResponse.json({
      uploaded: true,
      storagePath: objectPath,
      signedUrl: signedData?.signedUrl ?? null,
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to upload logo." },
      { status: 500 }
    );
  }
}
