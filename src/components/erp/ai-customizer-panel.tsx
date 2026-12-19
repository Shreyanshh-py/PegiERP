"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import type { ConfigDiffItem, WarehouseAddition } from "@/lib/erp/config-diff";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface ConfigVersionRow {
  version: number;
  status: string;
  ai_provider: string | null;
  ai_model: string | null;
  created_at: string;
  approved_at: string | null;
}

interface PreviewDraftState {
  draftVersion: number;
  currentVersion: number;
  summary: string;
  diff: ConfigDiffItem[];
  proposedConfig: ErpConfig;
  warehouseAdditions: WarehouseAddition[];
  provider: string;
  model: string;
  warnings: string[];
}

const EXAMPLE_PROMPTS = [
  "Add a warehouse in Surat",
  "Add a discount reason field on sales orders",
  "Add Buyer GSTIN custom field on customers",
  "Enable production module for factory batches",
  "Alert manager when inventory drops below reorder level",
];

export function AiCustomizerPanel({
  slug,
  companyName,
  onConfigUpdated,
}: {
  slug: string;
  companyName: string;
  onConfigUpdated?: (next: ErpConfig) => void;
}) {
  const {
    data,
    loading,
    error: loadError,
    reload,
  } = useErpResource<{
    currentVersion: number;
    currentConfig: ErpConfig;
    history: ConfigVersionRow[];
    planQuota?: {
      tier: string;
      label: string;
      maxEmployees: number;
      maxMonthlyAiOps: number;
      usedMonthlyAiOps: number;
    };
  }>(`/api/w/${slug}/customize`);

  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<PreviewDraftState | null>(null);
  const [showJson, setShowJson] = useState(false);

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (prompt.trim().length < 3) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview",
          prompt: prompt.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to generate customization preview.");
        return;
      }

      setDraft({
        draftVersion: json.draftVersion,
        currentVersion: json.currentVersion,
        summary: json.summary,
        diff: json.diff ?? [],
        proposedConfig: json.proposedConfig,
        warehouseAdditions: json.warehouseAdditions ?? [],
        provider: json.provider,
        model: json.model,
        warnings: json.warnings ?? [],
      });
      setShowJson(false);
      reload();
    } catch {
      setError("Network error while analyzing customization request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove() {
    if (!draft) return;
    setApplying(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          draftVersion: draft.draftVersion,
          proposedConfig: draft.proposedConfig,
          warehouseAdditions: draft.warehouseAdditions,
          promptSummary: draft.summary,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to apply customization.");
        return;
      }

      setNotice(
        `Applied configuration v${json.approvedVersion}${
          json.warehousesCreated > 0
            ? ` and added ${json.warehousesCreated} warehouse(s) to your live workspace.`
            : "."
        }`
      );
      if (json.config) {
        onConfigUpdated?.(json.config as ErpConfig);
      }
      setDraft(null);
      setPrompt("");
      reload();
    } catch {
      setError("Network error while approving configuration.");
    } finally {
      setApplying(false);
    }
  }

  async function handleDiscard() {
    if (!draft) return;
    const versionToDiscard = draft.draftVersion;
    setDraft(null);
    await fetch(`/api/w/${slug}/customize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "discard",
        draftVersion: versionToDiscard,
      }),
    });
    reload();
  }

  async function handleRollback(targetVersion: number) {
    setApplying(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rollback",
          targetVersion,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to restore version.");
        return;
      }
      setNotice(
        `Restored configuration from v${targetVersion} as active v${json.approvedVersion}.`
      );
      if (json.config) {
        onConfigUpdated?.(json.config as ErpConfig);
      }
      setDraft(null);
      reload();
    } catch {
      setError("Network error while restoring configuration version.");
    } finally {
      setApplying(false);
    }
  }

  const history = data?.history ?? [];
  const activeVersion = data?.currentVersion ?? 1;
  const planQuota = data?.planQuota;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            AI Customization Assistant · {companyName}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Modify {companyName} in plain language
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Every change generates a validated schema diff preview first—nothing
            updates until you explicitly approve.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {planQuota && (
            <span className="rounded-full border border-border bg-muted/50 px-3 py-1 font-mono text-xs text-muted-foreground">
              {planQuota.label}: {planQuota.usedMonthlyAiOps}/
              {planQuota.maxMonthlyAiOps} AI ops · {planQuota.maxEmployees} seats
            </span>
          )}
          <span className="rounded-full border border-border bg-card px-3 py-1 font-mono text-xs text-foreground">
            Active Edition: v{activeVersion}
          </span>
        </div>
      </div>

      {(error || loadError) && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          {error ?? loadError}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-xs font-medium text-foreground">
          {notice}
        </div>
      )}

      <form
        onSubmit={handlePreview}
        className="space-y-4 rounded-2xl border border-border bg-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`ai-customize-${slug}`}
            className="text-sm font-semibold text-foreground"
          >
            Describe the change you want
          </label>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            AI Verified · Owner approval required
          </span>
        </div>

        <Textarea
          id={`ai-customize-${slug}`}
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='e.g., "Add a warehouse in Surat and add a discount reason field on sales orders"'
          className="resize-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          {EXAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setPrompt(sample)}
              className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
            >
              {sample}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
          <Button
            type="submit"
            disabled={submitting || prompt.trim().length < 3}
            className="rounded-full"
          >
            {submitting ? "Generating diff preview..." : "Preview change"}
          </Button>
        </div>
      </form>

      {/* Diff Preview & Explicit Approval Gate */}
      {draft && (
        <div className="space-y-4 rounded-2xl border-2 border-[#F9AB00]/60 bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#F9AB00]/20 px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                  Draft v{draft.draftVersion} · Pending Approval
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {draft.provider} · {draft.model}
                </span>
              </div>
              <h2 className="mt-2 text-base font-semibold text-foreground">
                Proposed Changes Summary
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {draft.summary}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="rounded-full border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              {showJson ? "Hide Details" : "Inspect Details"}
            </button>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Configuration Diff (v{draft.currentVersion} → v{draft.draftVersion})
            </p>
            {draft.diff.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No structural schema difference detected compared to v{draft.currentVersion}. Try specifying a module, warehouse, custom field, workflow, or color change.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {draft.diff.map((item, idx) => (
                  <li
                    key={`${item.category}-${item.label}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase",
                          item.kind === "added"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : item.kind === "removed"
                              ? "bg-destructive/15 text-destructive"
                              : "bg-[#F9AB00]/20 text-foreground"
                        )}
                      >
                        {item.kind}
                      </span>
                      <span className="font-medium text-foreground">
                        {item.label}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {item.detail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {showJson && (
            <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-muted/50 p-4 font-mono text-[11px] text-foreground">
              {JSON.stringify(draft.proposedConfig, null, 2)}
            </pre>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={applying}
              onClick={() => void handleDiscard()}
              className="rounded-full"
            >
              Discard Draft
            </Button>
            <Button
              type="button"
              disabled={applying}
              onClick={() => void handleApprove()}
              className="rounded-full"
            >
              {applying
                ? "Applying..."
                : `Approve & Apply v${draft.draftVersion}`}
            </Button>
          </div>
        </div>
      )}

      {/* Configuration Version History & Safe Rollback */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-sm font-semibold text-foreground">
            Configuration Version History
          </h2>
          <span className="font-mono text-[11px] text-muted-foreground">
            {loading ? "Loading..." : `${history.length} snapshot(s)`}
          </span>
        </div>

        {history.length === 0 ? (
          <p className="p-5 text-xs text-muted-foreground">
            No saved configuration snapshots yet.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {history.map((row) => (
              <li
                key={row.version}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-foreground">
                    v{row.version}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize",
                      row.status === "approved"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {row.status}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {row.ai_provider ?? "system"} · {row.ai_model ?? "-"}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {row.created_at ? row.created_at.slice(0, 10) : "-"}
                  </span>
                  {row.status === "archived" && (
                    <button
                      type="button"
                      disabled={applying}
                      onClick={() => void handleRollback(row.version)}
                      className="text-xs font-medium text-foreground underline underline-offset-4"
                    >
                      Restore
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
