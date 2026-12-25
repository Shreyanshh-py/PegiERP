import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildDeterministicConfig } from "@/lib/ai/blueprint-rules";
import { generateErpBlueprint } from "@/lib/ai/erp-generator";
import { enforceDistributedRateLimit } from "@/lib/erp/api-helpers";
import { logEvent } from "@/lib/observability/logger";

import { BUSINESS_CATEGORIES } from "@/lib/validation/erp-config";

const GeneratePayloadSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  industry: z.string().trim().min(2).max(80),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string().trim().min(5).max(3000),
  employeeCount: z.coerce.number().int().min(1).max(100000),
  branchCount: z.coerce.number().int().min(1).max(1000).default(1),
  departments: z.array(z.string().trim().min(1).max(50)).default([]),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  requestedFeatures: z.string().max(1500).optional(),
  logoUrl: z.string().nullable().optional(),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  importedHeaders: z
    .array(
      z.object({
        entityType: z.string(),
        headers: z.array(z.string()),
      })
    )
    .optional(),
  clarificationAnswers: z.record(z.string(), z.string()).optional(),
});

export async function POST(request: Request) {
  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:erp:generate",
    limit: 10,
    windowMs: 60_000,
  });
  if (rl) return rl;

  const startedAt = Date.now();
  try {
    const body = await request.json();
    const parsed = GeneratePayloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid generation payload.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    // Only authenticated sessions may invoke paid LLM providers; unauthenticated previews
    // use the zero-cost deterministic blueprint synthesizer to prevent credit exhaustion.
    let isAuthenticated = !hasSupabaseConfig();
    if (hasSupabaseConfig()) {
      const supabase = await createSupabaseServerClient();
      const { data } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
      isAuthenticated = Boolean(data?.user);
    }

    const result = isAuthenticated
      ? await generateErpBlueprint(parsed.data)
      : {
          config: buildDeterministicConfig(parsed.data),
          warnings: [
            "Signed-out preview generated with deterministic blueprint engine. Sign in for personalized AI synthesis.",
          ],
          provider: "deterministic" as const,
          model: "pegi-blueprint-rules-v1",
        };

    logEvent({
      level: "info",
      event: "erp.generate.completed",
      route: "/api/erp/generate",
      durationMs: Date.now() - startedAt,
      metadata: {
        provider: result.provider,
        model: result.model,
        authenticated: isAuthenticated,
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    logEvent({
      level: "error",
      event: "erp.generate.failed",
      route: "/api/erp/generate",
      durationMs: Date.now() - startedAt,
      error: err,
    });
    return NextResponse.json(
      { error: "Failed to generate ERP configuration." },
      { status: 500 }
    );
  }
}
