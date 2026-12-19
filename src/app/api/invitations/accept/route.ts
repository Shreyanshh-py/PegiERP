import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { enforceDistributedRateLimit, jsonError, parseJsonBody } from "@/lib/erp/api-helpers";
import {
  hashInvitationToken,
  isInvitationEmailMatch,
  validateInvitationState,
} from "@/lib/iam/invitations";

const AcceptSchema = z.object({
  token: z.string().trim().min(16).max(200),
});

export async function GET(request: Request) {
  const limited = await enforceDistributedRateLimit(request, {
    bucket: "api:invitations:preview",
    limit: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
  if (token.length < 16) {
    return jsonError("Invalid invitation token.", 400);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError(
      "Invitation lookup requires SUPABASE_SERVICE_ROLE_KEY configuration.",
      503
    );
  }

  const tokenHash = hashInvitationToken(token);
  const { data: inv } = await admin
    .from("tenant_invitations")
    .select("email, role_key, department, status, expires_at, tenant_id")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!inv) {
    return jsonError("Invitation link is invalid or was not found.", 404);
  }

  const state = validateInvitationState(inv);
  if (!state.ok) {
    return jsonError(state.error, state.status);
  }

  const { data: tenant } = await admin
    .from("tenants")
    .select("name, slug, industry")
    .eq("id", inv.tenant_id)
    .maybeSingle();

  return NextResponse.json({
    valid: true,
    email: inv.email,
    roleKey: inv.role_key,
    department: inv.department,
    expiresAt: inv.expires_at,
    workspaceName: tenant?.name ?? "PEGIERP Workspace",
    workspaceSlug: tenant?.slug ?? "",
    industry: tenant?.industry ?? "",
  });
}

export async function POST(request: Request) {
  const limited = await enforceDistributedRateLimit(request, {
    bucket: "api:invitations:accept",
    limit: 15,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const bodyRes = await parseJsonBody(request, AcceptSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Authentication service unavailable.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email) {
    return jsonError("Please sign in or create an account first to accept this invitation.", 401);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return jsonError(
      "Invitation acceptance requires SUPABASE_SERVICE_ROLE_KEY configuration.",
      503
    );
  }

  const tokenHash = hashInvitationToken(bodyRes.data.token);
  const { data: invCheck } = await admin
    .from("tenant_invitations")
    .select("email, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!invCheck) {
    return jsonError("Invitation link not found.", 404);
  }

  const state = validateInvitationState(invCheck);
  if (!state.ok) return jsonError(state.error, state.status);

  if (!isInvitationEmailMatch(invCheck.email, user.email)) {
    return jsonError(
      `This invitation belongs to ${invCheck.email}, but you are signed in as ${user.email}. Switch accounts to accept.`,
      403
    );
  }

  const { data, error } = await admin.rpc("accept_tenant_invitation_atomic", {
    p_token_hash: tokenHash,
    p_user_id: user.id,
    p_user_email: user.email,
  });

  if (error || !data || !(data as { ok?: boolean }).ok) {
    const res = data as { status?: number; error?: string } | null;
    return jsonError(
      res?.error ?? error?.message ?? "Could not accept invitation.",
      res?.status ?? 400
    );
  }

  const okData = data as {
    tenantSlug: string;
    tenantName: string;
    roleKey: string;
  };

  return NextResponse.json({
    accepted: true,
    tenantSlug: okData.tenantSlug,
    tenantName: okData.tenantName,
    roleKey: okData.roleKey,
  });
}
