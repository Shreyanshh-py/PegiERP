"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Webhook,
} from "lucide-react";

interface UsageMeterItem {
  key: string;
  label: string;
  used: number;
  limit: number;
  percent: number;
  nearLimit: boolean;
  exceeded: boolean;
}

interface SubscriptionInvoiceRow {
  id: string;
  invoice_number: string;
  plan_tier: string;
  billing_cycle: string;
  amount_minor: number;
  currency: string;
  status: string;
  provider: string;
  period_start: string;
  period_end: string;
  created_at: string;
}

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface WebhookRow {
  id: string;
  name: string;
  target_url: string;
  events: string[];
  enabled: boolean;
  last_status: number | null;
  last_triggered_at: string | null;
  signing_secret_preview: string;
}

interface WebhookDeliveryRow {
  id: string;
  webhook_id: string;
  event_name: string;
  response_status: number | null;
  success: boolean;
  error_message: string | null;
  delivered_at: string;
}

interface BackgroundJobRow {
  id: string;
  job_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  completed_at: string | null;
  created_at: string;
}

interface TelemetryRow {
  id: string;
  event_type: string;
  severity: string;
  source: string;
  message: string;
  created_at: string;
}

interface SaasStateResponse {
  tenant: {
    id: string;
    slug: string;
    name: string;
    planTier: string;
    trialEndsAt: string;
    currency: string;
  };
  providerStatus: {
    configured: boolean;
    activeProvider: string;
    modeLabel: string;
  };
  subscription: {
    plan_tier: string;
    billing_cycle: string;
    billing_status: string;
    current_period_end: string;
  } | null;
  usageMeters: UsageMeterItem[];
  invoices: SubscriptionInvoiceRow[];
  apiKeys: ApiKeyRow[];
  webhooks: WebhookRow[];
  deliveries: WebhookDeliveryRow[];
  jobs: BackgroundJobRow[];
  telemetry: TelemetryRow[];
}

const PLAN_OPTIONS = [
  { tier: "starter", name: "Starter", priceInr: 999, summary: "5 seats · 30 AI ops · 2 hubs" },
  { tier: "professional", name: "Professional", priceInr: 2999, summary: "25 seats · 150 AI ops · 10 hubs" },
  { tier: "business", name: "Business", priceInr: 5999, summary: "100 seats · 500 AI ops · 50 hubs" },
  { tier: "enterprise", name: "Enterprise", priceInr: null, summary: "Custom seats, SLA & dedicated limits" },
] as const;

const ALL_SCOPES = [
  "read:summary",
  "read:inventory",
  "read:sales",
  "read:customers",
  "read:*",
] as const;

const ALL_WEBHOOK_EVENTS = [
  "sales.order_created",
  "sales.invoice_issued",
  "inventory.low_stock",
  "purchases.po_approved",
  "saas.plan_changed",
] as const;

export function SaasAdminView({
  slug,
  onPlanUpdated,
}: {
  slug: string;
  onPlanUpdated?: () => void;
}) {
  const [tab, setTab] = useState<"billing" | "api" | "webhooks" | "observability">("billing");
  const [data, setData] = useState<SaasStateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Billing controls
  const [selectedCycle, setSelectedCycle] = useState<"monthly" | "annual">("monthly");

  // API key form
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["read:summary", "read:inventory"]);
  const [rawKeyBanner, setRawKeyBanner] = useState<string | null>(null);

  // Webhook form
  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>([
    "sales.order_created",
    "inventory.low_stock",
  ]);
  const [rawSecretBanner, setRawSecretBanner] = useState<string | null>(null);

  // Background job form
  const [jobType, setJobType] = useState<"usage_snapshot" | "scheduled_report" | "retention_cleanup">(
    "usage_snapshot"
  );

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/saas`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to load SaaS administration.");
        return;
      }
      setData(json as SaasStateResponse);
    } catch {
      setError("Network error while loading SaaS administration.");
    }
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/w/${encodeURIComponent(slug)}/saas`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? "Unable to load SaaS administration.");
          return;
        }
        setData(json as SaasStateResponse);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading SaaS administration.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function postSaas(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/saas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Action failed.");
        return null;
      }
      await reload();
      return json;
    } catch {
      setError("Network error while performing SaaS action.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanRequest(tier: string) {
    const res = await postSaas({
      action: "request_plan_change",
      planTier: tier,
      billingCycle: selectedCycle,
    });
    if (res?.message) setNotice(String(res.message));
  }

  async function handleSandboxActivate(invoiceId: string) {
    const res = await postSaas({ action: "activate_sandbox_plan", invoiceId });
    if (res?.message) {
      setNotice(String(res.message));
      onPlanUpdated?.();
    }
  }

  async function handleCreateApiKey(e: React.FormEvent) {
    e.preventDefault();
    if (!keyName.trim() || keyScopes.length === 0) return;
    const res = await postSaas({
      action: "create_api_key",
      name: keyName.trim(),
      scopes: keyScopes,
      expiresInDays: 90,
    });
    if (res?.rawKeyOnce) {
      setRawKeyBanner(String(res.rawKeyOnce));
      setKeyName("");
      setNotice("API key generated. Copy it now—it will not be shown again.");
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!hookName.trim() || !hookUrl.trim() || hookEvents.length === 0) return;
    const res = await postSaas({
      action: "create_webhook",
      name: hookName.trim(),
      targetUrl: hookUrl.trim(),
      events: hookEvents,
    });
    if (res?.signingSecretOnce) {
      setRawSecretBanner(String(res.signingSecretOnce));
      setHookName("");
      setHookUrl("");
      setNotice("Webhook registered. Save the HMAC signing secret shown below.");
    }
  }

  function toggleScope(scope: string) {
    setKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  function toggleEvent(ev: string) {
    setHookEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
            Platform Administration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            SaaS Billing, API Ecosystem & Operations
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage workspace plan quotas, scoped REST API keys, signed webhooks, background workers,
            and full data backups.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`/api/w/${encodeURIComponent(slug)}/backup`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON Backup
          </a>
          <button
            type="button"
            onClick={() => void reload()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "billing", label: "Plans & Metering", icon: CreditCard },
            { id: "api", label: "API Keys & v1 REST", icon: KeyRound },
            { id: "webhooks", label: "Webhooks & Jobs", icon: Webhook },
            { id: "observability", label: "Telemetry & Backups", icon: Activity },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                tab === item.id
                  ? "bg-[#202124] text-white"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {!data ? (
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading workspace SaaS administration...
        </div>
      ) : tab === "billing" ? (
        <div className="space-y-6">
          {/* Active Subscription & Provider Honesty Card */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-5 lg:col-span-1 space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Current Workspace Plan
              </p>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-semibold capitalize text-foreground">
                  {data.tenant.planTier}
                </span>
                <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
                  {data.subscription?.billing_status.replaceAll("_", " ") ?? "trialing"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Gateway Status:{" "}
                <span className="font-medium text-foreground">{data.providerStatus.modeLabel}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Current Period Ends:{" "}
                {new Date(
                  data.subscription?.current_period_end ?? data.tenant.trialEndsAt
                ).toLocaleDateString()}
              </p>
            </div>

            {/* Usage Metering */}
            <div className="rounded-2xl border border-border bg-card p-5 lg:col-span-2">
              <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Live Quota Metering
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {data.usageMeters.map((m) => (
                  <div key={m.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{m.label}</span>
                      <span className="font-mono text-muted-foreground">
                        {m.used} / {m.limit} ({m.percent}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full transition-all ${
                          m.exceeded
                            ? "bg-rose-500"
                            : m.nearLimit
                              ? "bg-amber-500"
                              : "bg-[#202124] dark:bg-white"
                        }`}
                        style={{ width: `${m.percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Plan Selection */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  Subscription Tiers & Upgrade Invoices
                </h2>
                <p className="text-xs text-muted-foreground">
                  Annual cycle saves 2 months (10× monthly price).
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-border bg-background p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedCycle("monthly")}
                  className={`rounded-lg px-3 py-1 font-medium ${
                    selectedCycle === "monthly" ? "bg-[#202124] text-white" : "text-muted-foreground"
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCycle("annual")}
                  className={`rounded-lg px-3 py-1 font-medium ${
                    selectedCycle === "annual" ? "bg-[#202124] text-white" : "text-muted-foreground"
                  }`}
                >
                  Annual (2 months free)
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {PLAN_OPTIONS.map((plan) => {
                const isCurrent = data.tenant.planTier === plan.tier;
                const priceDisplay =
                  plan.priceInr === null
                    ? "Custom"
                    : selectedCycle === "annual"
                      ? `₹${(plan.priceInr * 10).toLocaleString()}/yr`
                      : `₹${plan.priceInr.toLocaleString()}/mo`;

                return (
                  <div
                    key={plan.tier}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      isCurrent ? "border-[#202124] bg-muted/30" : "border-border bg-background"
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-foreground">{plan.name}</p>
                      <p className="mt-1 text-xl font-bold text-foreground">{priceDisplay}</p>
                      <p className="mt-1.5 text-xs text-muted-foreground">{plan.summary}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || isCurrent}
                      onClick={() => void handlePlanRequest(plan.tier)}
                      className="mt-4 w-full rounded-lg bg-[#202124] px-3 py-2 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
                    >
                      {isCurrent ? "Current Plan" : `Issue ${plan.name} Invoice`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Invoices Table */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">Platform Invoices</h2>
            {data.invoices.length === 0 ? (
              <p className="text-xs text-muted-foreground">No subscription invoices issued yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Invoice #</th>
                      <th className="px-3 py-2">Plan</th>
                      <th className="px-3 py-2">Amount</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-3 py-2 font-mono">{inv.invoice_number}</td>
                        <td className="px-3 py-2 capitalize">
                          {inv.plan_tier} ({inv.billing_cycle})
                        </td>
                        <td className="px-3 py-2">
                          ₹{(inv.amount_minor / 100).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 capitalize">{inv.status}</td>
                        <td className="px-3 py-2">
                          {inv.status === "open" && !data.providerStatus.configured ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSandboxActivate(inv.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Sandbox Activate
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === "api" ? (
        <div className="space-y-6">
          {rawKeyBanner && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
              <p className="text-xs font-semibold text-foreground">
                One-Time Secret API Key (Copy now — never shown again):
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-foreground">
                  {rawKeyBanner}
                </code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(rawKeyBanner)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#202124] px-3 py-2 text-xs font-medium text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleCreateApiKey(e)}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-foreground">Create Scoped API Key</h2>
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground">Key Label</span>
                <input
                  type="text"
                  required
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="e.g. Tally Sync / BI Connector"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>

              <div className="space-y-2">
                <span className="text-xs text-muted-foreground">Allowed Scopes</span>
                <div className="flex flex-wrap gap-2">
                  {ALL_SCOPES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleScope(s)}
                      className={`rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                        keyScopes.includes(s)
                          ? "border-[#202124] bg-[#202124] text-white"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#2f3136] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Generate Key
              </button>
            </form>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <h2 className="text-base font-semibold text-foreground">External REST Endpoint</h2>
              </div>
              <p className="text-xs text-muted-foreground">
                Query your workspace securely via SHA-256 verified Bearer tokens (`resource`:
                `summary`, `inventory`, `sales`, `customers`).
              </p>
              <pre className="overflow-x-auto rounded-xl border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                {`curl -H "Authorization: Bearer pgk_live_..." \\\n  "https://pegierp.vercel.app/api/v1/workspace?resource=summary"`}
              </pre>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">Issued API Keys</h2>
            {data.apiKeys.length === 0 ? (
              <p className="text-xs text-muted-foreground">No API keys created yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Prefix</th>
                      <th className="px-3 py-2">Scopes</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.apiKeys.map((k) => (
                      <tr key={k.id}>
                        <td className="px-3 py-2 font-medium">{k.name}</td>
                        <td className="px-3 py-2 font-mono">{k.key_prefix}••••</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{k.scopes.join(", ")}</td>
                        <td className="px-3 py-2">
                          {k.revoked_at ? (
                            <span className="text-rose-600">Revoked</span>
                          ) : (
                            <span className="text-emerald-600">Active</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {!k.revoked_at && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void postSaas({ action: "revoke_api_key", keyId: k.id })
                              }
                              className="text-xs font-medium text-rose-600 hover:underline"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === "webhooks" ? (
        <div className="space-y-6">
          {rawSecretBanner && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
              <p className="text-xs font-semibold text-foreground">
                Webhook HMAC-SHA256 Signing Secret (Store securely now):
              </p>
              <code className="block overflow-x-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-foreground">
                {rawSecretBanner}
              </code>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleCreateWebhook(e)}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-foreground">Register Outbound Webhook</h2>
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground">Endpoint Name</span>
                <input
                  type="text"
                  required
                  value={hookName}
                  onChange={(e) => setHookName(e.target.value)}
                  placeholder="e.g. Order Sync Listener"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground">Target HTTPS URL</span>
                <input
                  type="url"
                  required
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  placeholder="https://hooks.example.com/pegierp"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {ALL_WEBHOOK_EVENTS.map((ev) => (
                  <button
                    key={ev}
                    type="button"
                    onClick={() => toggleEvent(ev)}
                    className={`rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                      hookEvents.includes(ev)
                        ? "border-[#202124] bg-[#202124] text-white"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {ev}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#2f3136]"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Webhook
              </button>
            </form>

            {/* Background Job Queue */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-foreground">Background Jobs Queue</h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void postSaas({ action: "run_queued_jobs" })}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#202124] px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Play className="h-3 w-3" />
                  Run Queue Now
                </button>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={jobType}
                  onChange={(e) =>
                    setJobType(
                      e.target.value as "usage_snapshot" | "scheduled_report" | "retention_cleanup"
                    )
                  }
                  className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground"
                >
                  <option value="usage_snapshot">Usage Metering Snapshot</option>
                  <option value="scheduled_report">Scheduled Financial Summary</option>
                  <option value="retention_cleanup">Retention Policy Audit</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postSaas({
                      action: "enqueue_job",
                      jobType,
                      notes: "Manual owner enqueue",
                    })
                  }
                  className="rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
                >
                  Enqueue
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {data.jobs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No jobs enqueued yet.</p>
                ) : (
                  data.jobs.map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-xs"
                    >
                      <span className="font-mono">{job.job_type}</span>
                      <span className="capitalize text-muted-foreground">{job.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Registered Webhooks & Deliveries */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">Registered Webhooks</h2>
            {data.webhooks.length === 0 ? (
              <p className="text-xs text-muted-foreground">No outbound webhooks registered yet.</p>
            ) : (
              <div className="space-y-2">
                {data.webhooks.map((wh) => (
                  <div
                    key={wh.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{wh.name}</p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {wh.target_url} · Secret: {wh.signing_secret_preview}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void postSaas({ action: "test_webhook", webhookId: wh.id })}
                        className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-muted/60"
                      >
                        Send Test Ping
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void postSaas({
                            action: "toggle_webhook",
                            webhookId: wh.id,
                            enabled: !wh.enabled,
                          })
                        }
                        className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium"
                      >
                        {wh.enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void postSaas({ action: "delete_webhook", webhookId: wh.id })
                        }
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-600 hover:bg-rose-500/10"
                        aria-label="Delete webhook"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">
              Tenant Observability & Security Telemetry
            </h2>
            {data.telemetry.length === 0 ? (
              <p className="text-xs text-muted-foreground">No telemetry events logged yet.</p>
            ) : (
              <div className="space-y-2">
                {data.telemetry.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-medium text-foreground">{ev.message}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {ev.event_type} · {ev.source}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {new Date(ev.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
