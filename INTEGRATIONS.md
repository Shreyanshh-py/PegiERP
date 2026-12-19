# PEGIERP — External Connections & Integration Guide

This guide documents **every verified way** to connect PEGIERP to external apps, websites, BI tools, automation runners, email/WhatsApp gateways, AI providers, and databases. All endpoints, headers, scopes, webhook events, and environment variables below match the actual source code.

> **Interactive Reference:** Public portal pages are also available inside the app at `/developers` and `/docs/api` (with an ephemeral, non-persisted API Explorer).

---

## Table of Contents
1. [Architecture & Security Rules](#1-architecture--security-rules)
2. [Public REST API (`/api/v1/workspace`)](#2-public-rest-api-apiv1workspace)
3. [Connecting from External Platforms](#3-connecting-from-external-platforms)
   - [cURL](#31-curl)
   - [JavaScript / TypeScript (Node.js / Next.js)](#32-javascript--typescript-nodejs--nextjs)
   - [Python](#33-python)
   - [Android (Kotlin + OkHttp)](#34-android-kotlin--okhttp)
   - [External Websites & E-Commerce (Shopify / WooCommerce / Custom)](#35-external-websites--e-commerce)
   - [Power BI & Excel](#36-power-bi--excel)
   - [Automation Tools (Zapier / Make / n8n)](#37-automation-tools-zapier--make--n8n)
4. [Outbound Signed Webhooks](#4-outbound-signed-webhooks)
5. [Email (SMTP / Brevo) & WhatsApp Invoice Delivery](#5-email-smtp--brevo--whatsapp-invoice-delivery)
6. [AI Engine (Groq Primary + Gemini Fallback)](#6-ai-engine-groq-primary--gemini-fallback)
7. [Scheduled Background Jobs (Cron)](#7-scheduled-background-jobs-cron)
8. [Database, Auth & Health Endpoint (Supabase)](#8-database-auth--health-endpoint-supabase)
9. [Payment Gateways (Razorpay / Stripe)](#9-payment-gateways-razorpay--stripe)
10. [Data Exports, Backups & CSV](#10-data-exports-backups--csv)
11. [Multi-Tenant Subdomains & Custom Routing](#11-multi-tenant-subdomains--custom-routing)
12. [Current Integration Limitations (Honest Status)](#12-current-integration-limitations-honest-status)

---

## 1. Architecture & Security Rules

- **Base URL (Production):** `https://pegierp.vercel.app` (or your deployed `NEXT_PUBLIC_APP_URL`)
- **Workspace-scoped APIs (`/api/w/[slug]/*`):** Protected by authenticated Supabase session cookies, tenant membership, RLS, and granular IAM permissions. Intended for first-party web UI only.
- **External Machine-to-Machine API (`/api/v1/workspace`):** Authenticated via scoped **Bearer API keys** (`pgk_live_...`). Keys are SHA-256 hashed at rest (`tenant_api_keys`) and shown **once** at creation.
- **Server-side only:** Never embed `pgk_live_...` keys, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_PASS`, `GROQ_API_KEY`, or `CRON_SECRET` in client-side browser bundles, public repos, or mobile APKs.

---

## 2. Public REST API (`/api/v1/workspace`)

### Endpoint
```http
GET /api/v1/workspace?resource=<resource>
Authorization: Bearer pgk_live_<your_key>
```

### Creating & Managing API Keys
1. Sign in as the **Workspace Owner**.
2. Open your workspace → **Settings → SaaS & Billing** (`src/modules/saas/saas-admin-view.tsx`).
3. Create a key with a name, optional expiry (1–365 days), and minimal scopes.
4. Copy the `pgk_live_...` value immediately — it cannot be displayed again.
5. Rotate or revoke compromised keys anytime from the same screen.

### Supported Resources & Scopes
| `resource` query param | Required Scope (or `read:*`) | Purpose |
| --- | --- | --- |
| `summary` (default) | `read:summary` | High-level workspace KPI snapshot |
| `inventory` | `read:inventory` | Product catalog & stock levels |
| `sales` | `read:sales` | Sales orders & invoice snapshot |
| `customers` | `read:customers` | Customer directory snapshot |

### Rate Limit & Error Responses
- **Rate limit:** `60` requests per `60` seconds (`public-v1-api` distributed bucket).
- **Status codes actually returned by `src/app/api/v1/workspace/route.ts`:**
  - `200 OK` — `{ "ok": true, "tenant": {...}, "resource": "...", "data": ... }`
  - `400 Bad Request` — Invalid `resource` query param.
  - `401 Unauthorized` — Missing, malformed, revoked, expired, or invalid Bearer API key.
  - `403 Forbidden` — Valid key missing the scope required for the requested `resource` (returned from RPC).
  - `429 Too Many Requests` — Rate limit exceeded.
  - `500 Internal Server Error` — RPC/database lookup error.
  - `503 Service Unavailable` — Server is missing `SUPABASE_SERVICE_ROLE_KEY`.

---

## 3. Connecting from External Platforms

### 3.1 cURL
```bash
curl -sS "https://pegierp.vercel.app/api/v1/workspace?resource=inventory" \
  -H "Authorization: Bearer $PEGIERP_API_KEY" \
  -H "Accept: application/json"
```

### 3.2 JavaScript / TypeScript (Node.js / Next.js)
```ts
const apiKey = process.env.PEGIERP_API_KEY;
if (!apiKey) throw new Error("Missing PEGIERP_API_KEY");

export async function fetchPegiErpResource(
  resource: "summary" | "inventory" | "sales" | "customers"
) {
  const res = await fetch(
    `https://pegierp.vercel.app/api/v1/workspace?resource=${encodeURIComponent(resource)}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
    }
  );

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload?.error ?? `PEGIERP API error (${res.status})`);
  }
  return payload;
}
```

### 3.3 Python
```python
import os
import requests

API_KEY = os.environ["PEGIERP_API_KEY"]
BASE_URL = "https://pegierp.vercel.app/api/v1/workspace"

def get_resource(resource: str = "summary") -> dict:
    resp = requests.get(
        BASE_URL,
        params={"resource": resource},
        headers={"Authorization": f"Bearer {API_KEY}"},
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()

if __name__ == "__main__":
    print(get_resource("sales"))
```

### 3.4 Android (Kotlin + OkHttp)
> **Security:** Never hardcode `pgk_live_...` inside your Android app. Route calls through your own backend/BFF that validates the mobile user and forwards the Bearer key to PEGIERP.

```kotlin
// Call your own backend proxy (which injects PEGIERP_API_KEY server-side)
val request = Request.Builder()
    .url("https://api.your-company.com/erp/inventory")
    .addHeader("Authorization", "Bearer $userSessionToken")
    .build()

client.newCall(request).execute().use { response ->
    if (!response.isSuccessful) error("Unexpected HTTP ${response.code}")
    val jsonBody = response.body?.string().orEmpty()
    // Parse JSON with kotlinx.serialization or Moshi
}
```

### 3.5 External Websites & E-Commerce
To display live stock availability or order summaries on a custom storefront, Shopify app proxy, or WooCommerce middleware:
1. Create a PEGIERP API key with **only** `read:inventory` (least privilege).
2. Store `PEGIERP_API_KEY` in your storefront backend's secret manager (Vercel/Cloudflare/AWS).
3. Add a server endpoint (e.g., `/api/stock`) that fetches `GET /api/v1/workspace?resource=inventory`, caches briefly (e.g., 30–60s to stay well under `60 req/min`), and returns only public SKU availability fields (never cost price or internal supplier fields).

### 3.6 Power BI & Excel
Because `/api/v1/workspace` accepts a standard `Authorization: Bearer` header over HTTPS and returns JSON:
1. In **Power BI Desktop**, choose **Get Data → Web → Advanced**.
2. URL: `https://pegierp.vercel.app/api/v1/workspace?resource=sales`
3. Add HTTP request header: `Authorization` = `Bearer pgk_live_<your_key>`
4. Select **Anonymous** authentication inside Power BI's credential prompt (the Bearer token is supplied in the header).
5. In Power Query, expand `data` to table columns and schedule refreshes conservatively (`< 60 req/min`).
6. In **Excel**, use **Data → From Web → Advanced** with the exact same URL and header.

### 3.7 Automation Tools (Zapier / Make / n8n)
- **Reading ERP data:** Add an **HTTP Request / Webhooks** node calling `GET https://pegierp.vercel.app/api/v1/workspace?resource=sales` with header `Authorization: Bearer {{env.PEGIERP_API_KEY}}`.
- **Receiving webhook events:** Point a **PEGIERP outbound webhook** (HTTPS URL required) at your Zapier Catch Hook / Make Custom Webhook / n8n Webhook URL, and verify `X-PegiERP-Signature` before acting on payloads.

---

## 4. Outbound Signed Webhooks

Managed by the Workspace Owner under **Settings → SaaS & Billing** (`src/lib/saas/webhooks.ts`, `src/app/api/w/[slug]/saas/route.ts`).

### Registered Event Types
- `sales.order_created`
- `sales.invoice_issued`
- `inventory.low_stock`
- `purchases.po_approved`
- `saas.plan_changed`
- `saas.webhook_test` *(sent by the **Test Webhook** action)*

### Target URL Rules (SSRF Protection)
- Must use **`https://`**.
- No embedded `username:password` credentials.
- Cannot resolve to `localhost`, `127.*`, `10.*`, `169.254.*`, `192.168.*`, `172.16–31.*`, `fc00:`, `fd00:`, `fe80:`, `.local`, or `.internal`.

### Request Headers & Payload Format
```http
POST https://your-endpoint.example.com/webhooks/pegierp
Content-Type: application/json
X-PegiERP-Event: saas.webhook_test
X-PegiERP-Signature: t=1766000000,v1=<hex_hmac_sha256>
```

```json
{
  "id": "uuid",
  "event": "saas.webhook_test",
  "tenantSlug": "urban-threads",
  "sentAt": "2026-12-19T12:00:00.000Z",
  "data": { "message": "PEGIERP signed webhook verification event." }
}
```

### HMAC Signature Verification

The signature is `HMAC-SHA256(signing_secret, "${timestamp}.${rawBody}")`, encoded as hex (`v1`). Always compare using a constant-time equality check and reject stale timestamps (e.g., older than 5 minutes).

**Node.js / TypeScript:**
```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyPegiErpSignature(
  secret: string,
  header: string,
  rawBody: string
): boolean {
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((kv) => kv.split("=") as [string, string])
      .filter((pair) => pair.length === 2)
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false; // 5-min replay window

  const expected = createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1, "hex");
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
```

**Python:**
```python
import hashlib, hmac, time

def verify_pegierp_signature(secret: str, header: str, raw_body: bytes) -> bool:
    parts = dict(item.split("=", 1) for item in header.split(",") if "=" in item)
    ts_str, v1 = parts.get("t"), parts.get("v1")
    if not ts_str or not v1 or abs(time.time() - int(ts_str)) > 300:
        return False
    signed = f"{ts_str}.".encode("utf-8") + raw_body
    expected = hmac.new(secret.encode("utf-8"), signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1)
```

---

## 5. Email (SMTP / Brevo) & WhatsApp Invoice Delivery

Implemented in `src/lib/erp/invoice-delivery.ts`.

### Environment Variables
```env
# SMTP (Brevo example)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your-smtp-login
SMTP_PASS=your-smtp-key
SMTP_FROM="Your Company <billing@yourdomain.com>"

# Optional Meta WhatsApp Cloud API (Graph v21.0)
WHATSAPP_CLOUD_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
```

- **Email PDF Invoices:** Automatically attached as `<invoiceNumber>.pdf` when issuing or resending an invoice if `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are configured and the customer has an email address.
- **WhatsApp Delivery:**
  - If `WHATSAPP_CLOUD_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set, dispatches a text message via `https://graph.facebook.com/v21.0/${phoneNumberId}/messages` (auto-prefixes `91` for 10-digit Indian phone numbers).
  - If unconfigured, returns a ready-to-use `https://wa.me/<digits>?text=...` link for 1-click sharing from the Sales table.
- **Supabase Auth Emails:** Configure the same Brevo SMTP details in **Supabase Dashboard → Authentication → SMTP Settings** so signup verification, password reset, and invite emails match your sender domain.

---

## 6. AI Engine (Groq Primary + Gemini Fallback)

```env
GROQ_API_KEY=
# Optional override; defaults to openai/gpt-oss-120b -> llama-3.3-70b-versatile -> openai/gpt-oss-20b -> llama-3.1-8b-instant
GROQ_MODEL=

# Optional fallback if Groq is rate-limited/unavailable
GEMINI_API_KEY=
```

All AI actions pass through Zod schemas, server-side tenant resolution, and IAM permission checks. AI never executes arbitrary SQL.

---

## 7. Scheduled Background Jobs (Cron)

Endpoint: `GET` or `POST /api/cron/jobs` (`src/app/api/cron/jobs/route.ts`).

```env
CRON_SECRET=generate-a-long-random-secret
```

```bash
curl -X POST "https://pegierp.vercel.app/api/cron/jobs" \
  -H "Authorization: Bearer $CRON_SECRET"
```

- Protected via `timingSafeEqual` against `CRON_SECRET`.
- Returns `503` if `CRON_SECRET` is unset, `401` if bearer token does not match.
- Processes up to `20` due `queued` rows from `background_jobs` per run and logs completion to `tenant_telemetry_events`.
- Compatible with Vercel Cron, GitHub Actions scheduled workflows, cron-job.org, or Upstash QStash.

---

## 8. Database, Auth & Health Endpoint (Supabase)

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=eyJ...  # Server-only! Never prefix with NEXT_PUBLIC_
```

Check live connectivity & configured capabilities anytime (safe, returns no secrets):
```bash
curl -sS https://pegierp.vercel.app/api/health/supabase
```
Returns:
```json
{
  "ok": true,
  "connected": true,
  "rlsActive": true,
  "visibleRows": 0,
  "latencyMs": 124,
  "capabilities": {
    "groqAi": true,
    "geminiFallback": false,
    "smtpEmailInvoices": true,
    "whatsappCloudApi": false
  }
}
```

---

## 9. Payment Gateways (Razorpay / Stripe)

Environment variables inspected by `inspectBillingProviderEnv()`:
```env
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
STRIPE_SECRET_KEY=
```
**Status:** Credential detection and subscription invoice modeling (`tenant_subscriptions`, `subscription_invoices`, sandbox plan activation) are implemented. **Live Razorpay/Stripe checkout sessions and payment confirmation webhooks are NOT yet implemented.**

---

## 10. Data Exports, Backups & CSV

Authenticated **owner** or **report-export** users can export data directly:

- **Full workspace JSON backup (Owner only):**
  `GET /api/w/[slug]/backup`
  Exports configuration, warehouses, products, customers, suppliers, sales orders, purchase orders, chart of accounts, up to 500 journal entries, and employees (excluding confidential salaries). Rate-limited to `6` requests per `5` minutes.
- **CSV Reports (`reports.analytics.export` required):**
  `GET /api/w/[slug]/reports?format=csv&report=<type>&from=YYYY-MM-DD&to=YYYY-MM-DD`
  Supported `<type>` values: `sales`, `purchases`, `inventory`, `employees` (excludes `base_salary_minor`).

---

## 11. Multi-Tenant Subdomains & Custom Routing

```env
NEXT_PUBLIC_APP_URL=https://pegierp.vercel.app
NEXT_PUBLIC_ROOT_DOMAIN=pegierp.com
```

To enable wildcard tenant subdomains (`<slug>.pegierp.com`):
1. Add `*.pegierp.com` as a domain in Vercel Project Settings.
2. Add the wildcard DNS record (`CNAME * -> cname.vercel-dns.com` or Vercel's recommended record) at your DNS provider.
3. Add `https://*.pegierp.com/**` to Supabase **Authentication → URL Configuration → Redirect URLs**.

---

## 12. Current Integration Limitations (Honest Status)

| Capability | Status |
| --- | --- |
| Read-only external API (`/api/v1/workspace`) for `summary`, `inventory`, `sales`, `customers` | **Implemented** |
| Write/mutation endpoints on `/api/v1/*` (create orders/SKUs externally) | **Not implemented yet** |
| Outbound webhook registration, SSRF check, HMAC signing & `saas.webhook_test` dispatch | **Implemented** |
| Automatic event-driven outbound webhook fan-out & exponential retry queue | **Not implemented yet** |
| Brevo/SMTP PDF invoice emails & `wa.me` share links | **Implemented** |
| Meta WhatsApp Cloud API automated send (when env vars configured) | **Implemented** |
| Cron job runner (`GET|POST /api/cron/jobs` with `CRON_SECRET`) | **Implemented** |
| Live Razorpay / Stripe payment checkout & signature webhooks | **Not implemented yet** |
| Supabase Auth leaked-password protection (`auth_leaked_password_protection`) | **Manual toggle in Supabase Pro Dashboard** |
