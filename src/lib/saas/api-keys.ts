import { createHash, randomBytes } from "node:crypto";

export const API_KEY_SCOPES = [
  "read:summary",
  "read:inventory",
  "read:sales",
  "read:customers",
  "read:*",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface GeneratedApiKey {
  rawKey: string;
  prefix: string;
  hash: string;
}

/**
 * Generates an opaque workspace API key (`pgk_live_<32 hex chars>`), a non-secret display
 * prefix (`pgk_live_xxxxxx`), and a SHA-256 hex digest suitable for database storage.
 */
export function generateWorkspaceApiKey(): GeneratedApiKey {
  const token = randomBytes(20).toString("hex");
  const rawKey = `pgk_live_${token}`;
  return {
    rawKey,
    prefix: rawKey.slice(0, 15),
    hash: hashApiKey(rawKey),
  };
}

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey.trim(), "utf8").digest("hex");
}

export function parseBearerApiKey(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const trimmed = authorizationHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bearer ")) return null;
  const token = trimmed.slice(7).trim();
  if (!token.startsWith("pgk_live_") || token.length < 24 || token.length > 128) {
    return null;
  }
  return token;
}
