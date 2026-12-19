"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2, Play, ShieldCheck, Trash2 } from "lucide-react";
import {
  PEGIERP_API_BASE_URL,
  V1_ENDPOINTS,
  buildCurlExample,
  buildJsFetchExample,
} from "@/lib/docs/api-reference-data";
import { CodeBlock } from "@/components/developers/code-block";

export function ApiPlayground() {
  const [resource, setResource] = useState<"summary" | "inventory" | "sales" | "customers">(
    "summary"
  );
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<string | null>(null);
  const [snippetLang, setSnippetLang] = useState<"curl" | "js">("curl");

  const activeOrigin =
    typeof window !== "undefined" ? window.location.origin : PEGIERP_API_BASE_URL;

  async function handleSendRequest() {
    setSending(true);
    setStatusCode(null);
    setResponseBody(null);
    const start = performance.now();
    try {
      const res = await fetch(`/api/v1/workspace?resource=${encodeURIComponent(resource)}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
        },
        cache: "no-store",
      });
      setStatusCode(res.status);
      setLatencyMs(Math.round(performance.now() - start));
      const text = await res.text();
      try {
        setResponseBody(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponseBody(text);
      }
    } catch (err) {
      setStatusCode(0);
      setLatencyMs(Math.round(performance.now() - start));
      setResponseBody(
        JSON.stringify(
          { error: err instanceof Error ? err.message : "Network error." },
          null,
          2
        )
      );
    } finally {
      setSending(false);
    }
  }

  const displayKey = apiKey.trim() ? "pgk_live_YOUR_API_KEY" : "pgk_live_YOUR_API_KEY";

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              GET
            </span>
            <h3 className="text-base font-semibold text-foreground">
              Interactive API Explorer
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Test requests directly from your browser. Your key stays strictly in component memory — never logged, stored in localStorage, or sent to analytics.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Ephemeral Key Handling
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1.5 text-xs">
          <span className="font-medium text-foreground">Endpoint Resource</span>
          <select
            value={resource}
            onChange={(e) =>
              setResource(
                e.target.value as "summary" | "inventory" | "sales" | "customers"
              )
            }
            className="w-full rounded-xl border border-border bg-background px-3 py-2.5 font-mono text-xs text-foreground"
          >
            {V1_ENDPOINTS.map((ep) => (
              <option key={ep.id} value={ep.resource}>
                GET /api/v1/workspace?resource={ep.resource} ({ep.requiredScope})
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1.5 text-xs">
          <span className="font-medium text-foreground">Bearer API Key (memory only)</span>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="pgk_live_..."
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 pr-9 font-mono text-xs text-foreground"
              />
              <button
                type="button"
                aria-label={showKey ? "Hide API key" : "Show API key"}
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {apiKey && (
              <button
                type="button"
                aria-label="Clear API key"
                onClick={() => setApiKey("")}
                className="rounded-xl border border-border p-2.5 text-muted-foreground hover:text-foreground"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
        <code className="truncate font-mono text-xs text-foreground">
          {activeOrigin}/api/v1/workspace?resource={resource}
        </code>
        <button
          type="button"
          disabled={sending}
          onClick={() => void handleSendRequest()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#202124] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#3c4043] disabled:opacity-50"
        >
          {sending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          Send Request
        </button>
      </div>

      {statusCode !== null && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono font-semibold ${
                statusCode >= 200 && statusCode < 300
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : statusCode >= 400
                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              HTTP {statusCode || "ERR"}
            </span>
            {latencyMs !== null && (
              <span className="font-mono text-muted-foreground">{latencyMs} ms</span>
            )}
          </div>
          {responseBody && (
            <CodeBlock code={responseBody} label="Response Body" language="json" />
          )}
        </div>
      )}

      <div className="space-y-2 pt-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSnippetLang("curl")}
            className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium ${
              snippetLang === "curl"
                ? "bg-[#202124] text-white"
                : "border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            cURL
          </button>
          <button
            type="button"
            onClick={() => setSnippetLang("js")}
            className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium ${
              snippetLang === "js"
                ? "bg-[#202124] text-white"
                : "border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            JavaScript
          </button>
        </div>
        <CodeBlock
          code={
            snippetLang === "curl"
              ? buildCurlExample(PEGIERP_API_BASE_URL, resource, displayKey)
              : buildJsFetchExample(PEGIERP_API_BASE_URL, resource, displayKey)
          }
          label={`Snippet (${displayKey} placeholder — never embeds your secret)`}
          language={snippetLang === "curl" ? "bash" : "js"}
        />
      </div>
    </div>
  );
}
