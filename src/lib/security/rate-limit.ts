export interface RateLimitConfig {
  bucket: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

const store = new Map<string, BucketEntry>();
let lastPruneMs = 0;

function pruneExpired(now: number) {
  if (now - lastPruneMs < 60_000) return;
  lastPruneMs = now;
  for (const [key, entry] of store) {
    if (
      entry.timestamps.length === 0 ||
      now - entry.timestamps[entry.timestamps.length - 1] > 300_000
    ) {
      store.delete(key);
    }
  }
}

export function getClientIpFromHeaders(headers: Headers): string {
  // Prefer Vercel/Cloudflare edge-verified client IP headers over spoofable XFF chains
  const vercelIp = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "anonymous";
}

export function checkRateLimit(
  identifier: string,
  config: RateLimitConfig,
  nowMs = Date.now()
): RateLimitDecision {
  pruneExpired(nowMs);

  const key = `${config.bucket}:${identifier}`;
  const cutoff = nowMs - config.windowMs;
  const entry = store.get(key) ?? { timestamps: [] };
  const active = entry.timestamps.filter((t) => t > cutoff);

  if (active.length >= config.limit) {
    const oldest = active[0] ?? nowMs;
    const resetAtMs = oldest + config.windowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((resetAtMs - nowMs) / 1000)
    );
    store.set(key, { timestamps: active });
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      resetAtMs,
      retryAfterSeconds,
    };
  }

  active.push(nowMs);
  store.set(key, { timestamps: active });
  const resetAtMs = (active[0] ?? nowMs) + config.windowMs;

  return {
    allowed: true,
    limit: config.limit,
    remaining: Math.max(0, config.limit - active.length),
    resetAtMs,
    retryAfterSeconds: 0,
  };
}

export function clearRateLimitBuckets() {
  store.clear();
}
