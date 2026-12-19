"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  FileSearch,
  FileSpreadsheet,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
  XCircle,
} from "lucide-react";

type AiRiskTier = "read_only" | "reversible_draft" | "approval_required" | "restricted";
type AiApprovalStatus =
  | "auto_executed"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "executed"
  | "failed";

type ExtractedDocumentKind =
  | "supplier_bill"
  | "purchase_order"
  | "sales_quote"
  | "product_catalog"
  | "receipt";

interface AiMetric {
  label: string;
  value: string;
}

interface AiResultPayload {
  narrative?: string;
  metrics?: AiMetric[];
  rows?: Record<string, unknown>[];
  error?: string;
}

interface AiActionLogRow {
  id: string;
  tenant_id: string;
  actor_user_id: string;
  role_key: string;
  active_module: string;
  user_prompt: string;
  intent_summary: string;
  tool_name: string;
  risk_tier: AiRiskTier;
  tool_args: Record<string, unknown>;
  approval_status: AiApprovalStatus;
  execution_result: AiResultPayload | null;
  records_affected: number;
  created_at: string;
}

interface ExtractedLineItem {
  name: string;
  sku?: string;
  qty: number;
  unitPrice: number;
}

interface ExtractedDataShape {
  partyName?: string;
  documentNumber?: string;
  gstin?: string;
  currency?: string;
  lineItems?: ExtractedLineItem[];
  taxAmount?: number;
  totalAmount?: number;
  confidenceNotes?: string;
}

interface AiDocExtractionRow {
  id: string;
  document_kind: ExtractedDocumentKind;
  file_name: string;
  raw_excerpt: string;
  extracted_data: ExtractedDataShape;
  confidence_notes: string | null;
  status: "draft_review" | "approved_imported" | "discarded";
  created_at: string;
}

interface AssistantGetResponse {
  roleKey: string;
  userId: string;
  actionLogs: AiActionLogRow[];
  documentExtractions: AiDocExtractionRow[];
}

interface UniversalAiDrawerProps {
  slug: string;
  companyName: string;
  currency: string;
  activeModule: string;
  open: boolean;
  onClose: () => void;
  onActionExecuted: () => void;
}

const SUGGESTED_PROMPTS = [
  "Show this month's revenue and profitability",
  "Which products are low on stock?",
  "Find customers with unpaid invoices",
  "Compare our suppliers",
  "Show employee attendance summary",
  "Create a new warehouse in Surat",
  "Build an approval workflow for purchases above ₹50,000",
];

const DOC_KINDS: { value: ExtractedDocumentKind; label: string }[] = [
  { value: "supplier_bill", label: "Supplier Bill / Invoice" },
  { value: "purchase_order", label: "Purchase Order" },
  { value: "sales_quote", label: "Sales Quotation" },
  { value: "product_catalog", label: "Product Catalog (CSV/Text)" },
  { value: "receipt", label: "Expense Receipt" },
];

const RISK_BADGE: Record<AiRiskTier, string> = {
  read_only: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  reversible_draft: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  approval_required: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  restricted: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
};

const STATUS_BADGE: Record<AiApprovalStatus, string> = {
  auto_executed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  executed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  approved: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  pending_approval: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  rejected: "bg-muted text-muted-foreground",
  failed: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

export function UniversalAiDrawer({
  slug,
  companyName,
  currency,
  activeModule,
  open,
  onClose,
  onActionExecuted,
}: UniversalAiDrawerProps) {
  const [drawerTab, setDrawerTab] = useState<"assistant" | "documents">("assistant");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [roleKey, setRoleKey] = useState<string>("viewer");
  const [actionLogs, setActionLogs] = useState<AiActionLogRow[]>([]);
  const [extractions, setExtractions] = useState<AiDocExtractionRow[]>([]);

  const [prompt, setPrompt] = useState("");
  const [latestResult, setLatestResult] = useState<AiActionLogRow | null>(null);

  const [docKind, setDocKind] = useState<ExtractedDocumentKind>("supplier_bill");
  const [fileName, setFileName] = useState("vendor-bill-sample.txt");
  const [rawText, setRawText] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchAssistantState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
        method: "GET",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to load AI assistant history.");
        return;
      }
      const typed = json as AssistantGetResponse;
      setRoleKey(typed.roleKey);
      setActionLogs(typed.actionLogs ?? []);
      setExtractions(typed.documentExtractions ?? []);
    } catch {
      setError("Network error while contacting AI assistant.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
      method: "GET",
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? "Unable to load AI assistant history.");
          return;
        }
        const typed = json as AssistantGetResponse;
        setRoleKey(typed.roleKey);
        setActionLogs(typed.actionLogs ?? []);
        setExtractions(typed.documentExtractions ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Network error while contacting AI assistant.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, slug]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  async function handleAskSubmit(nextPrompt?: string) {
    const clean = (nextPrompt ?? prompt).trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "chat",
          prompt: clean,
          activeModule,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Assistant request failed.");
        return;
      }
      if (json.log) {
        setLatestResult(json.log as AiActionLogRow);
      }
      if (!nextPrompt) {
        setPrompt("");
      }
      await fetchAssistantState();
      if (json.mode === "executed") {
        onActionExecuted();
      }
    } catch {
      setError("Unable to reach AI assistant right now.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprovalDecision(logId: string, decision: "approve_action" | "reject_action") {
    setBusyId(logId);
    setError(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: decision, logId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to process approval action.");
        return;
      }
      if (json.log) {
        setLatestResult(json.log as AiActionLogRow);
      }
      await fetchAssistantState();
      onActionExecuted();
    } catch {
      setError("Network error while processing approval.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDocumentExtract() {
    if (!rawText.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "extract_document",
          kind: docKind,
          fileName: fileName.trim() || "uploaded-document.txt",
          rawText,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Document extraction failed.");
        return;
      }
      setRawText("");
      await fetchAssistantState();
    } catch {
      setError("Network error during document extraction.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDocumentDecision(
    extractionId: string,
    action: "import_extracted_draft" | "discard_extracted_draft"
  ) {
    setBusyId(extractionId);
    setError(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, extractionId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Document draft update failed.");
        return;
      }
      await fetchAssistantState();
      if (action === "import_extracted_draft") {
        onActionExecuted();
      }
    } catch {
      setError("Network error while updating document draft.");
    } finally {
      setBusyId(null);
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setRawText(reader.result.slice(0, 20000));
      }
    };
    reader.readAsText(file);
  }

  if (!open) return null;

  const pendingApprovals = actionLogs.filter((l) => l.approval_status === "pending_approval");
  const historyLogs = actionLogs.filter((l) => l.approval_status !== "pending_approval");

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Universal AI Assistant"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card text-foreground shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#202124] text-white">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="truncate text-base font-semibold tracking-tight">
                PEGIERP Intelligence
              </h2>
              <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium capitalize text-muted-foreground">
                {activeModule.replaceAll("-", " ")}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {companyName} · Role: <span className="capitalize">{roleKey}</span> · Currency:{" "}
              {currency} · Verified actions only
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            aria-label="Close AI Assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setDrawerTab("assistant")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              drawerTab === "assistant"
                ? "bg-[#202124] text-white"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask & Execute
            {pendingApprovals.length > 0 && (
              <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {pendingApprovals.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab("documents")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              drawerTab === "documents"
                ? "bg-[#202124] text-white"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <FileSearch className="h-3.5 w-3.5" />
            Document Intelligence
            {extractions.filter((d) => d.status === "draft_review").length > 0 && (
              <span className="ml-1 rounded-full bg-sky-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {extractions.filter((d) => d.status === "draft_review").length}
              </span>
            )}
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {drawerTab === "assistant" ? (
            <>
              {/* Prompt Form */}
              <div className="rounded-xl border border-border bg-background p-3.5 space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAskSubmit();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Ask about revenue, stockouts, unpaid invoices, or draft an action..."
                    className="flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[#202124]/25"
                    disabled={submitting}
                  />
                  <button
                    type="submit"
                    disabled={submitting || !prompt.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#202124] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Run
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_PROMPTS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAskSubmit(item)}
                      className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              {/* Latest Output Card */}
              {latestResult && latestResult.execution_result && (
                <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Latest Verified Output · {latestResult.tool_name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        STATUS_BADGE[latestResult.approval_status]
                      }`}
                    >
                      {latestResult.approval_status.replaceAll("_", " ")}
                    </span>
                  </div>

                  {latestResult.execution_result.narrative && (
                    <p className="text-sm leading-relaxed text-foreground">
                      {latestResult.execution_result.narrative}
                    </p>
                  )}

                  {latestResult.execution_result.metrics &&
                    latestResult.execution_result.metrics.length > 0 && (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {latestResult.execution_result.metrics.map((m) => (
                          <div
                            key={m.label}
                            className="rounded-lg border border-border bg-card px-3 py-2"
                          >
                            <p className="text-[11px] text-muted-foreground">{m.label}</p>
                            <p className="mt-0.5 text-sm font-semibold text-foreground">
                              {m.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                  {latestResult.execution_result.rows &&
                    latestResult.execution_result.rows.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                            <tr>
                              {Object.keys(latestResult.execution_result.rows[0]).map((col) => (
                                <th key={col} className="px-2.5 py-2 font-medium capitalize">
                                  {col.replaceAll("_", " ")}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {latestResult.execution_result.rows.slice(0, 8).map((row, idx) => (
                              <tr key={idx}>
                                {Object.keys(latestResult.execution_result?.rows?.[0] ?? {}).map(
                                  (col) => (
                                    <td key={col} className="px-2.5 py-1.5 text-foreground">
                                      {String(row[col] ?? "—")}
                                    </td>
                                  )
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                </div>
              )}

              {/* Pending Approval Queue */}
              {pendingApprovals.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Pending Human Approval ({pendingApprovals.length})
                  </h3>
                  {pendingApprovals.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            {item.intent_summary || item.tool_name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Prompt: “{item.user_prompt}”
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            RISK_BADGE[item.risk_tier]
                          }`}
                        >
                          {item.risk_tier.replaceAll("_", " ")}
                        </span>
                      </div>

                      <pre className="overflow-x-auto rounded-lg border border-border bg-card p-2 text-[11px] text-muted-foreground">
                        {JSON.stringify(item.tool_args, null, 2)}
                      </pre>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleApprovalDecision(item.id, "approve_action")}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#202124] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve & Execute
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleApprovalDecision(item.id, "reject_action")}
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/60 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* AI Action Audit History */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    AI Action Audit Trail
                  </h3>
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                </div>
                {historyLogs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    No AI actions recorded yet in this workspace.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {historyLogs.slice(0, 12).map((log) => (
                      <button
                        key={log.id}
                        type="button"
                        onClick={() => setLatestResult(log)}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-left hover:bg-muted/35"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-foreground">
                            {log.user_prompt}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              STATUS_BADGE[log.approval_status]
                            }`}
                          >
                            {log.approval_status.replaceAll("_", " ")}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <span>{log.tool_name}</span>
                          <span>·</span>
                          <span>{log.active_module}</span>
                          <span>·</span>
                          <span>{new Date(log.created_at).toLocaleString()}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Document Intelligence Upload & Paste */}
              <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Extract Business Documents Safely
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Parses vendor bills, purchase orders, or CSV catalogs into draft records for
                      review before saving.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Load File (.txt / .csv)
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.csv,.tsv,.md"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Document Type</span>
                    <select
                      value={docKind}
                      onChange={(e) => setDocKind(e.target.value as ExtractedDocumentKind)}
                      className="w-full rounded-lg border border-border bg-card px-2.5 py-2 text-xs text-foreground"
                    >
                      {DOC_KINDS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Reference Filename</span>
                    <input
                      type="text"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                      className="w-full rounded-lg border border-border bg-card px-2.5 py-2 text-xs text-foreground"
                    />
                  </label>
                </div>

                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={6}
                  placeholder="Paste supplier invoice text, quote lines, or CSV rows (e.g. Cotton Yarn 40s, YRN-40, 25, 420)..."
                  className="w-full rounded-lg border border-border bg-card p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[#202124]/25"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submitting || !rawText.trim()}
                    onClick={() => void handleDocumentExtract()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#202124] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    )}
                    Extract Structured Draft
                  </button>
                </div>
              </div>

              {/* Extracted Drafts Queue */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Extracted Document Drafts ({extractions.length})
                </h3>
                {extractions.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    No extracted documents yet. Paste or upload a supplier bill or catalog above.
                  </p>
                ) : (
                  extractions.map((doc) => {
                    const data = doc.extracted_data ?? {};
                    const items = data.lineItems ?? [];
                    return (
                      <div
                        key={doc.id}
                        className="rounded-xl border border-border bg-background p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-foreground">
                              {doc.file_name} ·{" "}
                              <span className="capitalize">
                                {doc.document_kind.replaceAll("_", " ")}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Party: {data.partyName || "Unspecified"} · GSTIN:{" "}
                              {data.gstin || "Not detected"} · Total:{" "}
                              {data.currency || currency}{" "}
                              {Number(data.totalAmount ?? 0).toLocaleString()}
                            </p>
                          </div>
                          <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium capitalize text-foreground">
                            {doc.status.replaceAll("_", " ")}
                          </span>
                        </div>

                        {items.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-border">
                            <table className="w-full text-left text-[11px]">
                              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                                <tr>
                                  <th className="px-2 py-1.5">Item</th>
                                  <th className="px-2 py-1.5">Qty</th>
                                  <th className="px-2 py-1.5">Unit Price</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {items.slice(0, 6).map((line, i) => (
                                  <tr key={i}>
                                    <td className="px-2 py-1">{line.name}</td>
                                    <td className="px-2 py-1">{line.qty}</td>
                                    <td className="px-2 py-1">{line.unitPrice}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {doc.confidence_notes && (
                          <p className="text-[11px] text-muted-foreground">{doc.confidence_notes}</p>
                        )}

                        {doc.status === "draft_review" && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={busyId === doc.id}
                              onClick={() =>
                                void handleDocumentDecision(doc.id, "import_extracted_draft")
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#202124] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Import as Draft
                            </button>
                            <button
                              type="button"
                              disabled={busyId === doc.id}
                              onClick={() =>
                                void handleDocumentDecision(doc.id, "discard_extracted_draft")
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/60 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Discard
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
