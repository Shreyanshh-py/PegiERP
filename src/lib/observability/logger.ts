const SENSITIVE_KEY_PATTERN =
  /(password|pass|secret|token|api[-_]?key|authorization|cookie|smtp[-_]?pass|service[-_]?role)/i;

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth-limit]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message.slice(0, 300) };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k)
        ? "[REDACTED]"
        : sanitizeLogValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

export interface LogEventPayload {
  level: "info" | "warn" | "error";
  event: string;
  route?: string;
  tenantId?: string;
  userId?: string;
  durationMs?: number;
  error?: unknown;
  metadata?: Record<string, unknown>;
}

export function formatStructuredLog(payload: LogEventPayload): string {
  const record = {
    ts: new Date().toISOString(),
    service: "pegierp",
    level: payload.level,
    event: payload.event,
    ...(payload.route ? { route: payload.route } : {}),
    ...(payload.tenantId ? { tenantId: payload.tenantId } : {}),
    ...(payload.userId ? { userId: payload.userId } : {}),
    ...(payload.durationMs !== undefined
      ? { durationMs: payload.durationMs }
      : {}),
    ...(payload.error !== undefined
      ? { error: sanitizeLogValue(payload.error) }
      : {}),
    ...(payload.metadata
      ? { metadata: sanitizeLogValue(payload.metadata) }
      : {}),
  };
  return JSON.stringify(record);
}

export function logEvent(payload: LogEventPayload) {
  const line = formatStructuredLog(payload);
  if (payload.level === "error") {
    console.error(line);
  } else if (payload.level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}
