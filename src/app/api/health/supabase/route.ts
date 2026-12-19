import { NextResponse } from "next/server";
import {
  hasGeminiApiKey,
  hasGroqApiKey,
  hasSmtpConfig,
  hasSupabaseConfig,
  hasWhatsAppCloudConfig,
} from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const startedAt = Date.now();

  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { ok: false, connected: false, reason: "Supabase env vars not set." },
      { status: 503 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, connected: false, reason: "Client unavailable." },
      { status: 500 }
    );
  }

  // Querying tenants as anon/unauthenticated must succeed cleanly via Data API
  // and return 0 rows due to Row Level Security.
  const { data, error } = await supabase.from("tenants").select("id").limit(1);

  if (error) {
    return NextResponse.json(
      {
        ok: false,
        connected: false,
        error: error.message,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    connected: true,
    rlsActive: true,
    visibleRows: data?.length ?? 0,
    latencyMs: Date.now() - startedAt,
    capabilities: {
      groqAi: hasGroqApiKey(),
      geminiFallback: hasGeminiApiKey(),
      smtpEmailInvoices: hasSmtpConfig(),
      whatsappCloudApi: hasWhatsAppCloudConfig(),
    },
  });
}
