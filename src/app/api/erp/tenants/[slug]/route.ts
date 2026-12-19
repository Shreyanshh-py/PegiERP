import { NextResponse } from "next/server";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;

  if (!hasSupabaseConfig()) {
    return NextResponse.json({ ok: true, previewOnly: true });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable." },
      { status: 500 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const { data: tenant, error: lookupError } = await supabase
    .from("tenants")
    .select("id, slug, owner_user_id")
    .eq("slug", slug)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json({ error: lookupError.message }, { status: 400 });
  }

  if (!tenant) {
    return NextResponse.json(
      { error: "Workspace not found." },
      { status: 404 }
    );
  }

  if (tenant.owner_user_id !== user.id) {
    return NextResponse.json(
      { error: "Only the workspace owner can delete this ERP." },
      { status: 403 }
    );
  }

  const { error: deleteError } = await supabase
    .from("tenants")
    .delete()
    .eq("id", tenant.id)
    .eq("owner_user_id", user.id);

  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, slug });
}
