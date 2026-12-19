"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { Button } from "@/components/ui/button";

export interface TenantWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  industry: string;
  employeeCount: number;
  planTier: string;
  status: string;
  trialEndsAt: string;
  modules: string[];
  isOwner?: boolean;
  roleKey?: string;
}

interface WorkspaceListProps {
  supabaseConfigured: boolean;
  persistedWorkspaces: TenantWorkspaceSummary[];
}

function readLocalPreviewWorkspaces(): TenantWorkspaceSummary[] {
  if (typeof window === "undefined") return [];
  const items: TenantWorkspaceSummary[] = [];

  for (let i = 0; i < window.sessionStorage.length; i += 1) {
    const key = window.sessionStorage.key(i);
    if (!key || !key.startsWith("pegierp:preview:")) continue;
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) continue;
      const cfg = JSON.parse(raw) as ErpConfig;
      const slug = key.replace("pegierp:preview:", "");
      items.push({
        id: slug,
        name: cfg.business.name,
        slug,
        industry: cfg.business.industry,
        employeeCount: cfg.business.employeeCount,
        planTier: "trial",
        status: "preview",
        trialEndsAt: "",
        modules: cfg.modules,
        isOwner: true,
        roleKey: "owner",
      });
    } catch {
      // Ignore malformed session entries
    }
  }

  return items;
}

const emptySubscribe = () => () => {};

export function WorkspaceList({
  supabaseConfigured,
  persistedWorkspaces,
}: WorkspaceListProps) {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [deletedSlugs, setDeletedSlugs] = useState<string[]>([]);
  const [confirmingSlug, setConfirmingSlug] = useState<string | null>(null);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const localPreviews = mounted ? readLocalPreviewWorkspaces() : [];
  const baseWorkspaces =
    persistedWorkspaces.length > 0 ? persistedWorkspaces : localPreviews;
  const workspaces = baseWorkspaces.filter(
    (ws) => !deletedSlugs.includes(ws.slug)
  );

  async function handleDeleteWorkspace(ws: TenantWorkspaceSummary) {
    setError(null);
    setDeletingSlug(ws.slug);
    try {
      if (ws.status !== "preview" && supabaseConfigured) {
        const res = await fetch(`/api/erp/tenants/${encodeURIComponent(ws.slug)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error ?? "Unable to delete workspace.");
          setDeletingSlug(null);
          return;
        }
      }

      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(`pegierp:preview:${ws.slug}`);
      }

      setDeletedSlugs((prev) => [...prev, ws.slug]);
      setConfirmingSlug(null);
      router.refresh();
    } catch {
      setError("Network error while deleting workspace.");
    } finally {
      setDeletingSlug(null);
    }
  }

  if (workspaces.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 text-center">
        <h2 className="text-lg font-semibold text-foreground">
          No ERP workspaces yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          {supabaseConfigured
            ? "Describe your business in onboarding to compose and launch your first bespoke ERP workspace."
            : "Running in local preview mode. Run the AI onboarding studio to preview a custom ERP workspace."}
        </p>
        <Button className="mt-6" asChild>
          <Link href="/onboarding">Generate your first ERP</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {workspaces.map((ws) => {
          const isConfirming = confirmingSlug === ws.slug;
          const isDeleting = deletingSlug === ws.slug;
          return (
            <article
              key={ws.id}
              className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      {ws.name}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                      {ws.slug}.pegierp.com
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-foreground capitalize">
                    {ws.status}
                  </span>
                </div>

                <p className="mt-3 text-xs text-muted-foreground">
                  {ws.industry} ·{" "}
                  <span className="font-mono tabular-nums">
                    {ws.employeeCount}
                  </span>{" "}
                  employees
                </p>

                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-4">
                  {ws.modules.map((mod) => (
                    <span
                      key={mod}
                      className="rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground capitalize"
                    >
                      {mod}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-6 space-y-3 border-t border-border pt-4">
                <div className="flex items-center justify-between gap-3">
                  {ws.isOwner !== false ? (
                    <span className="text-[11px] text-muted-foreground capitalize">
                      {ws.planTier} plan
                    </span>
                  ) : (
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
                      {(ws.roleKey ?? "member").replaceAll("_", " ")}
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {ws.isOwner !== false && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => setConfirmingSlug(ws.slug)}
                        className="rounded-full px-2.5 py-1 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        Delete
                      </button>
                    )}
                    <Button size="sm" asChild>
                      <Link href={`/w/${ws.slug}`}>Open workspace</Link>
                    </Button>
                  </div>
                </div>

                {isConfirming && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs">
                    <span className="text-destructive font-medium">
                      Delete {ws.name}?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmingSlug(null)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void handleDeleteWorkspace(ws)}
                        className="rounded-full bg-destructive px-2.5 py-1 font-medium text-destructive-foreground"
                      >
                        {isDeleting ? "Deleting..." : "Confirm"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
