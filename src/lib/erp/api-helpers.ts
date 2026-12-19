import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import type { z } from "zod";
import {
  checkRateLimit,
  getClientIpFromHeaders,
  type RateLimitConfig,
} from "@/lib/security/rate-limit";
import { logEvent } from "@/lib/observability/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

function buildRateLimitResponse(limit: number, retryAfterSeconds: number) {
  return NextResponse.json(
    {
      error: "Too many requests. Please wait a moment and try again.",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Limit": String(limit),
        "X-RateLimit-Remaining": "0",
      },
    }
  );
}

/**
 * Distributed-first rate limiter: uses Supabase atomic Postgres RPC when
 * service-role credentials are available (survives Vercel cold starts & parallel lambdas),
 * with in-memory sliding-window fallback for local dev / unconfigured environments.
 */
export async function enforceDistributedRateLimit(
  request: Request,
  config: RateLimitConfig,
  extraIdentifier?: string
): Promise<NextResponse | null> {
  const ip = getClientIpFromHeaders(request.headers);
  const identifier = extraIdentifier ? `${ip}:${extraIdentifier}` : ip;

  const admin = createSupabaseAdminClient();
  if (admin) {
    try {
      const windowSeconds = Math.max(1, Math.ceil(config.windowMs / 1000));
      const { data, error } = await admin.rpc("consume_api_rate_limit", {
        p_bucket: config.bucket,
        p_identifier: identifier,
        p_limit: config.limit,
        p_window_seconds: windowSeconds,
      });

      if (!error && data && typeof data === "object") {
        const res = data as {
          allowed?: boolean;
          retry_after_seconds?: number;
        };
        if (res.allowed === false) {
          const retryAfter = Math.max(1, Number(res.retry_after_seconds ?? 1));
          logEvent({
            level: "warn",
            event: "rate_limit.exceeded",
            route: config.bucket,
            metadata: {
              store: "postgres",
              limit: config.limit,
              retryAfterSeconds: retryAfter,
            },
          });
          return buildRateLimitResponse(config.limit, retryAfter);
        }
        return null;
      }
    } catch {
      // Fall through cleanly to local memory limiter if RPC isn't migrated yet
    }
  }

  return enforceRateLimit(request, config, extraIdentifier);
}

export function enforceRateLimit(
  request: Request,
  config: RateLimitConfig,
  extraIdentifier?: string
): NextResponse | null {
  const ip = getClientIpFromHeaders(request.headers);
  const identifier = extraIdentifier ? `${ip}:${extraIdentifier}` : ip;
  const decision = checkRateLimit(identifier, config);
  if (!decision.allowed) {
    logEvent({
      level: "warn",
      event: "rate_limit.exceeded",
      route: config.bucket,
      metadata: {
        store: "memory",
        limit: decision.limit,
        retryAfterSeconds: decision.retryAfterSeconds,
      },
    });
    return buildRateLimitResponse(decision.limit, decision.retryAfterSeconds);
  }
  return null;
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T
): Promise<
  | { ok: true; data: z.infer<T> }
  | { ok: false; response: NextResponse }
> {
  try {
    const raw = await request.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        response: jsonError(
          parsed.error.issues[0]?.message ?? "Invalid request payload.",
          400
        ),
      };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return {
      ok: false,
      response: jsonError("Invalid JSON request body.", 400),
    };
  }
}

export function generateDocNumber(prefix: string): string {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = randomInt(100000, 999999);
  return `${prefix}-${stamp}-${rand}`;
}
