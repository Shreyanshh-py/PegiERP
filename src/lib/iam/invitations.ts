import { createHash, randomBytes } from "node:crypto";

export const INVITATION_TTL_DAYS = 7;

export interface GeneratedInvitationToken {
  rawToken: string;
  tokenHash: string;
  expiresAtIso: string;
}

/**
 * Creates a cryptographically secure single-use invitation token (`inv_<48 hex chars>`).
 * Only `tokenHash` (SHA-256 hex) is stored in PostgreSQL.
 */
export function generateInvitationToken(ttlDays = INVITATION_TTL_DAYS): GeneratedInvitationToken {
  const rawToken = `inv_${randomBytes(24).toString("hex")}`;
  const expiresAtIso = new Date(
    Date.now() + ttlDays * 24 * 60 * 60 * 1000
  ).toISOString();
  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
    expiresAtIso,
  };
}

export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim(), "utf8").digest("hex");
}

export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isInvitationEmailMatch(
  invitationEmail: string,
  authenticatedEmail: string | null | undefined
): boolean {
  if (!authenticatedEmail) return false;
  return (
    normalizeInviteEmail(invitationEmail) ===
    normalizeInviteEmail(authenticatedEmail)
  );
}

export function validateInvitationState(inv: {
  status: string;
  expires_at: string;
}): { ok: true } | { ok: false; status: number; error: string } {
  if (inv.status === "accepted") {
    return {
      ok: false,
      status: 409,
      error: "This invitation has already been accepted.",
    };
  }
  if (inv.status === "revoked") {
    return {
      ok: false,
      status: 410,
      error: "This invitation has been revoked by an administrator.",
    };
  }
  if (new Date(inv.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      status: 410,
      error: "This invitation has expired. Ask your workspace admin to resend it.",
    };
  }
  return { ok: true };
}
