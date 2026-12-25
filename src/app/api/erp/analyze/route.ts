import { NextResponse } from "next/server";
import { z } from "zod";
import { analyzeBusinessRequirements } from "@/lib/ai/erp-generator";
import { enforceDistributedRateLimit } from "@/lib/erp/api-helpers";
import { logEvent } from "@/lib/observability/logger";

import { BUSINESS_CATEGORIES } from "@/lib/validation/erp-config";

const AnalyzePayloadSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  industry: z.string().trim().min(2).max(80),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string().trim().min(5).max(3000),
  employeeCount: z.coerce.number().int().min(1).max(100000),
  branchCount: z.coerce.number().int().min(1).max(1000).default(1),
  departments: z.array(z.string().trim().min(1).max(50)).default([]),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  requestedFeatures: z.string().max(1500).optional(),
  clarificationAnswers: z.record(z.string(), z.string()).optional(),
});

export async function POST(request: Request) {
  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:erp:analyze",
    limit: 20,
    windowMs: 60_000,
  });
  if (rl) return rl;

  try {
    const body = await request.json();
    const parsed = AnalyzePayloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid business onboarding details.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const analysis = analyzeBusinessRequirements(parsed.data);
    return NextResponse.json(analysis);
  } catch (err) {
    logEvent({
      level: "error",
      event: "erp.analyze.failed",
      route: "/api/erp/analyze",
      error: err,
    });
    return NextResponse.json(
      { error: "Unable to parse analysis request." },
      { status: 400 }
    );
  }
}
