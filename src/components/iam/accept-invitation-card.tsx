"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, ShieldAlert, UserPlus } from "lucide-react";

interface InvitePreview {
  valid: true;
  email: string;
  roleKey: string;
  department: string;
  expiresAt: string;
  workspaceName: string;
  workspaceSlug: string;
  industry: string;
}

export function AcceptInvitationCard({ token }: { token: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [acceptedSlug, setAcceptedSlug] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/invitations/accept?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? "Invitation is invalid or expired.");
        } else {
          setPreview(json as InvitePreview);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Network error while verifying invitation.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleAccept() {
    setAccepting(true);
    setError(null);
    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not accept invitation.");
        return;
      }
      setAcceptedSlug(String(json.tenantSlug));
      window.setTimeout(() => {
        router.push(`/w/${json.tenantSlug}`);
        router.refresh();
      }, 900);
    } catch {
      setError("Network error while accepting invitation.");
    } finally {
      setAccepting(false);
    }
  }

  const returnPath = `/invite/${encodeURIComponent(token)}`;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card p-10 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Verifying secure invitation link...
      </div>
    );
  }

  if (acceptedSlug) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-card p-8 text-center space-y-3">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
        <h1 className="text-xl font-semibold text-foreground">Invitation Accepted</h1>
        <p className="text-sm text-muted-foreground">
          Redirecting you to your workspace...
        </p>
        <Link
          href={`/w/${acceptedSlug}`}
          className="inline-flex rounded-full bg-[#202124] px-5 py-2 text-xs font-medium text-white"
        >
          Open Workspace
        </Link>
      </div>
    );
  }

  if (error && !preview) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-card p-8 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h1 className="text-xl font-semibold text-foreground">Invitation Unavailable</h1>
        <p className="text-sm text-muted-foreground">{error}</p>
        <Link
          href="/dashboard"
          className="inline-flex rounded-full border border-border px-4 py-2 text-xs font-medium text-foreground"
        >
          Go to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-8 space-y-5">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#202124] text-white">
          <UserPlus className="h-5 w-5" />
        </span>
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Workspace Invitation
          </p>
          <h1 className="text-xl font-semibold text-foreground">
            Join {preview?.workspaceName}
          </h1>
        </div>
      </div>

      {preview && (
        <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-4 text-xs">
          <p>
            <span className="text-muted-foreground">Invited email:</span>{" "}
            <strong className="text-foreground">{preview.email}</strong>
          </p>
          <p>
            <span className="text-muted-foreground">Assigned role:</span>{" "}
            <strong className="capitalize text-foreground">
              {preview.roleKey.replaceAll("_", " ")}
            </strong>
          </p>
          {preview.department && (
            <p>
              <span className="text-muted-foreground">Department:</span>{" "}
              <strong className="text-foreground">{preview.department}</strong>
            </p>
          )}
          <p>
            <span className="text-muted-foreground">Expires:</span>{" "}
            <span className="text-foreground">
              {new Date(preview.expiresAt).toLocaleDateString()}
            </span>
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          disabled={accepting}
          onClick={() => void handleAccept()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#202124] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#3c4043] disabled:opacity-50"
        >
          {accepting && <Loader2 className="h-4 w-4 animate-spin" />}
          Accept Invitation
        </button>
        <Link
          href={`/login?next=${encodeURIComponent(returnPath)}`}
          className="inline-flex items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted/60"
        >
          Sign In
        </Link>
        <Link
          href={`/signup?next=${encodeURIComponent(returnPath)}`}
          className="inline-flex items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted/60"
        >
          Create Account
        </Link>
      </div>
    </div>
  );
}
