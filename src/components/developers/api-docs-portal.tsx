"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Code2,
  KeyRound,
  Search,
  ShieldCheck,
  Terminal,
  Webhook,
  X,
} from "lucide-react";
import {
  API_CAPABILITY_GAPS,
  API_CHANGELOG,
  PEGIERP_API_BASE_URL,
  PEGIERP_API_VERSION,
  SHARED_V1_ERRORS,
  V1_ENDPOINTS,
  WEBHOOK_EVENTS_DOC,
  buildCurlExample,
  buildJsFetchExample,
  buildPythonExample,
} from "@/lib/docs/api-reference-data";
import { CodeBlock } from "@/components/developers/code-block";
import { ApiPlayground } from "@/components/developers/api-playground";

const SECTIONS = [
  { id: "introduction", label: "Introduction", icon: BookOpen },
  { id: "getting-started", label: "Getting Started", icon: Terminal },
  { id: "authentication", label: "Authentication & Security", icon: ShieldCheck },
  { id: "endpoints", label: "API Reference (v1)", icon: Code2 },
  { id: "playground", label: "API Playground", icon: KeyRound },
  { id: "errors", label: "Error Handling", icon: AlertTriangle },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
  { id: "guides", label: "Integration Guides", icon: BookOpen },
  { id: "limitations", label: "Current Gaps & Roadmap", icon: AlertTriangle },
  { id: "changelog", label: "Changelog", icon: BookOpen },
] as const;

const HMAC_NODE_EXAMPLE = `import crypto from "node:crypto";

export function verifyPegiErpWebhook(
  signingSecret: string,
  signatureHeader: string, // X-PegiERP-Signature: t=...,v1=...
  rawBody: string
): boolean {
  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((pair) => pair.split("=") as [string, string])
      .filter((p) => p.length === 2)
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1) return false;

  const expected = crypto
    .createHmac("sha256", signingSecret)
    .update(\`\${ts}.\${rawBody}\`, "utf8")
    .digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1, "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}`;

const ANDROID_KOTLIN_EXAMPLE = `// Adapt baseUrl and inject token from encrypted storage (e.g. Android Keystore)
val request = okhttp3.Request.Builder()
    .url("https://pegierp.vercel.app/api/v1/workspace?resource=summary")
    .addHeader("Authorization", "Bearer $apiKey")
    .addHeader("Accept", "application/json")
    .build()

client.newCall(request).execute().use { response ->
    if (!response.isSuccessful) error("HTTP \${response.code}")
    println(response.body?.string())
}`;

interface ApiDocsPortalProps {
  mode: "portal" | "reference";
}

export function ApiDocsPortal({ mode }: ApiDocsPortalProps) {
  const [query, setQuery] = useState("");
  const [activeGuide, setActiveGuide] = useState<"js" | "python" | "android" | "web" | "powerbi">(
    "js"
  );

  const normalizedQuery = query.trim().toLowerCase();
  const visibleSections = useMemo(() => {
    if (!normalizedQuery) return SECTIONS;
    return SECTIONS.filter(
      (s) =>
        s.label.toLowerCase().includes(normalizedQuery) ||
        s.id.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const filteredEndpoints = useMemo(() => {
    if (!normalizedQuery) return V1_ENDPOINTS;
    return V1_ENDPOINTS.filter(
      (ep) =>
        ep.title.toLowerCase().includes(normalizedQuery) ||
        ep.path.toLowerCase().includes(normalizedQuery) ||
        ep.summary.toLowerCase().includes(normalizedQuery) ||
        ep.requiredScope.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      {/* Header Banner */}
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 border-b border-border pb-8">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              {mode === "portal" ? "PEGIERP Developer Portal" : "PEGIERP REST API Reference"}
            </span>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
              {PEGIERP_API_VERSION} · Verified Against Source
            </span>
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            {mode === "portal"
              ? "Build reliable integrations on PEGIERP"
              : "API v1 Endpoint Reference"}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">
            Every endpoint, scope, payload field, signature format, and error code on this page reflects the exact production implementation of{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-sm">
              {PEGIERP_API_BASE_URL}
            </code>
            . Features not yet implemented are labeled explicitly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === "portal" ? (
            <Link
              href="/docs/api"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#3c4043]"
            >
              Open API Reference
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <Link
              href="/developers"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              Developer Portal Home
            </Link>
          )}
          <Link
            href="/docs"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
          >
            Operator Docs
          </Link>
        </div>
      </div>

      <div className="grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Sticky Sidebar */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search docs or scopes..."
              className="w-full rounded-xl border border-border bg-card py-2 pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <nav aria-label="Developer documentation sections" className="space-y-1">
            {visibleSections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted/70 hover:text-foreground"
              >
                <section.icon className="h-3.5 w-3.5 shrink-0" />
                {section.label}
              </a>
            ))}
          </nav>

          <div className="mt-6 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
            <p className="font-semibold text-foreground">Base URL</p>
            <code className="mt-1 block break-all font-mono text-[11px] text-muted-foreground">
              {PEGIERP_API_BASE_URL}/api/v1
            </code>
            <p className="mt-2.5 font-semibold text-foreground">Rate Limit</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              60 requests / 60s per IP (`public-v1-api`).
            </p>
          </div>
        </aside>

        {/* Main Content */}
        <div className="min-w-0 space-y-14">
          {/* Introduction */}
          <section id="introduction" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Introduction
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              The PEGIERP REST API lets external applications, BI dashboards, and partner integrations securely pull read-only operational snapshots from a single tenant workspace using scoped Bearer API keys. Internally, keys are verified via SHA-256 hash inside a `service_role`-restricted PostgreSQL RPC (`public.read_workspace_v1_snapshot`), isolating every tenant strictly at the database layer.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { label: "API Version", value: "v1 (read-only snapshot)" },
                { label: "Authentication", value: "Bearer pgk_live_... (SHA-256)" },
                { label: "Format", value: "HTTPS + JSON (UTF-8)" },
              ].map((card) => (
                <div key={card.label} className="rounded-xl border border-border bg-card p-4">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    {card.label}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{card.value}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Getting Started */}
          <section id="getting-started" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Getting Started
            </h2>
            <ol className="space-y-3 text-sm text-muted-foreground">
              {[
                "Create a PEGIERP account at /signup and provision your workspace via /onboarding.",
                "Open your workspace (/w/<slug>) as the Owner and go to Settings → SaaS & Billing → API Keys & v1 REST.",
                "Create a scoped key (for example: read:summary and read:inventory). Copy the generated pgk_live_... key immediately — it is shown only once and stored strictly as a SHA-256 hash.",
                "Call GET /api/v1/workspace?resource=summary with Authorization: Bearer pgk_live_YOUR_API_KEY.",
              ].map((step, i) => (
                <li
                  key={step}
                  className="flex items-start gap-3 rounded-xl border border-border bg-card p-3.5"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#202124] font-mono text-xs font-semibold text-white">
                    {i + 1}
                  </span>
                  <span className="pt-0.5 text-foreground">{step}</span>
                </li>
              ))}
            </ol>
            <CodeBlock
              code={buildCurlExample(PEGIERP_API_BASE_URL, "summary")}
              label="First Request (cURL)"
              language="bash"
            />
          </section>

          {/* Auth & Security */}
          <section id="authentication" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Authentication & Security
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-4 space-y-2 text-xs">
                <h3 className="text-sm font-semibold text-foreground">Available Scopes</h3>
                <ul className="space-y-1.5 font-mono text-muted-foreground">
                  <li>`read:summary` — workspace KPI counts &amp; open invoice total</li>
                  <li>`read:inventory` — up to 100 product rows</li>
                  <li>`read:sales` — up to 100 recent sales orders</li>
                  <li>`read:customers` — up to 100 customer records</li>
                  <li>`read:*` — wildcard read access across all 4 resources above</li>
                </ul>
              </div>
              <div className="rounded-xl border border-border bg-card p-4 space-y-2 text-xs text-muted-foreground">
                <h3 className="text-sm font-semibold text-foreground">Security Controls</h3>
                <ul className="list-disc space-y-1 pl-4">
                  <li>Keys are formatted `pgk_live_&lt;40 hex&gt;` and parsed case-insensitively on `Bearer `.</li>
                  <li>Only SHA-256 digests (`key_hash`) and 15-char prefixes (`key_prefix`) are persisted.</li>
                  <li>Keys can be revoked instantaneously or given a 1–365 day expiration.</li>
                  <li>Rate limited to 60 req / 60s per client IP via distributed PostgreSQL RPC (with in-memory fallback).</li>
                  <li>Suspended workspaces reject all API requests with HTTP 403.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* API Reference */}
          <section id="endpoints" className="scroll-mt-24 space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                API Reference (v1)
              </h2>
              <span className="text-xs text-muted-foreground">
                Showing {filteredEndpoints.length} of {V1_ENDPOINTS.length} verified endpoints
              </span>
            </div>

            {filteredEndpoints.map((ep) => (
              <article
                key={ep.id}
                id={ep.id}
                className="space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        {ep.method}
                      </span>
                      <code className="break-all font-mono text-sm font-semibold text-foreground">
                        {ep.path}
                      </code>
                    </div>
                    <h3 className="mt-2 text-lg font-semibold text-foreground">{ep.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{ep.summary}</p>
                  </div>
                  <span className="rounded-full border border-border bg-muted/50 px-3 py-1 font-mono text-[11px] font-medium text-foreground">
                    Scope: {ep.requiredScope}
                  </span>
                </div>

                {/* Parameters */}
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Headers &amp; Query Parameters
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">In</th>
                          <th className="px-3 py-2">Required</th>
                          <th className="px-3 py-2">Description</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {ep.parameters.map((p) => (
                          <tr key={`${ep.id}-${p.name}`}>
                            <td className="px-3 py-2 font-mono font-medium text-foreground">
                              {p.name}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{p.in}</td>
                            <td className="px-3 py-2">
                              {p.required ? (
                                <span className="text-amber-600 dark:text-amber-400">Yes</span>
                              ) : (
                                <span className="text-muted-foreground">No ({p.defaultValue})</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{p.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Response Fields */}
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    200 OK Response Fields
                  </h4>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ep.responseFields.map((f) => (
                      <div
                        key={`${ep.id}-${f.name}`}
                        className="rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono font-medium text-foreground">{f.name}</code>
                          <span className="font-mono text-[10px] text-muted-foreground">{f.type}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{f.description}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <CodeBlock
                    code={buildCurlExample(PEGIERP_API_BASE_URL, ep.resource ?? "summary")}
                    label="cURL"
                    language="bash"
                  />
                  <CodeBlock
                    code={buildJsFetchExample(PEGIERP_API_BASE_URL, ep.resource ?? "summary")}
                    label="JavaScript (fetch)"
                    language="js"
                  />
                </div>

                <CodeBlock
                  code={JSON.stringify(ep.successExample, null, 2)}
                  label="200 OK Example Response"
                  language="json"
                />
              </article>
            ))}
          </section>

          {/* Interactive Playground */}
          <section id="playground" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Interactive API Playground
            </h2>
            <ApiPlayground />
          </section>

          {/* Error Handling */}
          <section id="errors" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Error Handling
            </h2>
            <p className="text-sm text-muted-foreground">
              All error responses return JSON with an `error` message. The statuses below are the exact codes returned by `GET /api/v1/workspace`. Note: invalid resources return `400 Bad Request` (not `404`).
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {SHARED_V1_ERRORS.map((err) => (
                <div key={err.status} className="space-y-2 rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {err.status}
                    </span>
                    <span className="text-sm font-semibold text-foreground">{err.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{err.when}</p>
                  <CodeBlock code={JSON.stringify(err.body, null, 2)} language="json" />
                </div>
              ))}
            </div>
          </section>

          {/* Webhooks */}
          <section id="webhooks" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Webhooks &amp; Signature Verification
            </h2>
            <p className="text-sm text-muted-foreground">
              Owners register HTTPS webhook URLs in <strong>SaaS &amp; Billing → Webhooks &amp; Jobs</strong>. Localhost, HTTP, credentials-in-URL, and private IPv4/IPv6 ranges are blocked to prevent SSRF. Test deliveries (`saas.webhook_test`) execute 1 attempt with a 5-second timeout and log status codes in `webhook_deliveries`.
            </p>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Event</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Implementation Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {WEBHOOK_EVENTS_DOC.map((ev) => (
                    <tr key={ev.event}>
                      <td className="px-3 py-2 font-mono font-medium text-foreground">{ev.event}</td>
                      <td className="px-3 py-2">
                        {ev.dispatchStatus === "active_test_ping" ? (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Active (Test Ping)
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            Subscription Only
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{ev.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <CodeBlock
              code={HMAC_NODE_EXAMPLE}
              label="Verify X-PegiERP-Signature (HMAC-SHA256, Node.js)"
              language="ts"
            />
          </section>

          {/* Integration Guides */}
          <section id="guides" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Integration Guides
            </h2>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "js", label: "JavaScript / TypeScript" },
                  { id: "python", label: "Python" },
                  { id: "android", label: "Android (Kotlin)" },
                  { id: "web", label: "External Websites" },
                  { id: "powerbi", label: "Power BI (Adapted)" },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGuide(g.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${
                    activeGuide === g.id
                      ? "bg-[#202124] text-white"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            {activeGuide === "js" && (
              <CodeBlock
                code={buildJsFetchExample(PEGIERP_API_BASE_URL, "inventory")}
                label="Server-side TypeScript / Node.js fetch (keep key in server env)"
                language="ts"
              />
            )}
            {activeGuide === "python" && (
              <CodeBlock
                code={buildPythonExample(PEGIERP_API_BASE_URL, "sales")}
                label="Python requests (adapt with PEGIERP_API_KEY env var)"
                language="python"
              />
            )}
            {activeGuide === "android" && (
              <CodeBlock
                code={ANDROID_KOTLIN_EXAMPLE}
                label="Android OkHttp example (adapt — never hardcode production keys in APKs)"
                language="kotlin"
              />
            )}
            {activeGuide === "web" && (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  Proxy through your website backend — do not call PEGIERP directly from client-side HTML/JS with a workspace API key.
                </p>
                <p>
                  Because workspace API keys (`pgk_live_...`) grant tenant-wide read access for their assigned scopes, store the key on your website server, fetch `/api/v1/workspace?resource=inventory` server-side, and cache results before rendering public pages.
                </p>
              </div>
            )}
            {activeGuide === "powerbi" && (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  Power BI Web Connector (requires adaptation — returns JSON snapshot up to 100 rows per call)
                </p>
                <p>
                  In Power BI Desktop: <strong>Get Data → Web → Advanced</strong>, set URL to{" "}
                  <code>{PEGIERP_API_BASE_URL}/api/v1/workspace?resource=sales</code>, add HTTP header{" "}
                  <code>Authorization</code> = <code>Bearer pgk_live_YOUR_KEY</code>, then expand{" "}
                  <code>data</code> into a table in Power Query. Note: datasets exceeding 100 rows are not yet paginated.
                </p>
              </div>
            )}
          </section>

          {/* Gaps */}
          <section id="limitations" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Verified Gaps &amp; Planned Capabilities
            </h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Capability</th>
                    <th className="px-3 py-2">Actual Status</th>
                    <th className="px-3 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {API_CAPABILITY_GAPS.map((gap) => (
                    <tr key={gap.capability}>
                      <td className="px-3 py-2 font-medium text-foreground">{gap.capability}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-amber-600 dark:text-amber-400">
                        {gap.status}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{gap.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Changelog */}
          <section id="changelog" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              API Changelog
            </h2>
            {API_CHANGELOG.map((entry) => (
              <div key={entry.version} className="rounded-xl border border-border bg-card p-5 space-y-2">
                <div className="flex items-center gap-3">
                  <span className="rounded-md bg-[#202124] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                    {entry.version}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{entry.date}</span>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  {entry.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
