import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { enforceDistributedRateLimit, jsonError } from "@/lib/erp/api-helpers";
import { hashApiKey, parseBearerApiKey } from "@/lib/saas/api-keys";

const ALLOWED_RESOURCES = new Set(["summary", "inventory", "sales", "customers"]);

export async function GET(request: Request) {
  const limited = await enforceDistributedRateLimit(request, {
    bucket: "public-v1-api",
    limit: 60,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const rawKey = parseBearerApiKey(request.headers.get("authorization"));
  if (!rawKey) {
    return jsonError(
      "Missing or invalid Bearer API key (expected Authorization: Bearer pgk_live_...).",
      401
    );
  }

  const url = new URL(request.url);
  const resource = (url.searchParams.get("resource") ?? "summary").trim().toLowerCase();
  if (!ALLOWED_RESOURCES.has(resource)) {
    return jsonError(
      "Invalid resource parameter. Use summary, inventory, sales, or customers.",
      400
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError(
      "External API gateway requires server service-role configuration (SUPABASE_SERVICE_ROLE_KEY).",
      503
    );
  }

  const keyHash = hashApiKey(rawKey);
  const { data, error } = await admin.rpc("read_workspace_v1_snapshot", {
    p_key_hash: keyHash,
    p_resource: resource,
  });

  if (error || !data || typeof data !== "object") {
    return jsonError("Unable to verify API key or fetch workspace resource.", 500);
  }

  const result = data as {
    ok?: boolean;
    status?: number;
    error?: string;
    tenant?: Record<string, unknown>;
    resource?: string;
    data?: unknown;
  };

  if (!result.ok) {
    return jsonError(result.error ?? "API authorization failed.", result.status ?? 401);
  }

  return NextResponse.json({
    ok: true,
    tenant: result.tenant,
    resource: result.resource,
    data: result.data,
  });
}
