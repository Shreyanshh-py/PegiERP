# PEGIERP — Implementation Plan & Architecture Status

> **Tagline:** Describe your business. Get your ERP.  
> **Live Production:** [https://pegierp.vercel.app](https://pegierp.vercel.app)  
> **Architecture:** Configuration-driven, multi-tenant universal ERP engine built with Next.js `16.5.2` (App Router, Turbopack), React `19.3.1`, TypeScript, Tailwind CSS `4.3.3`, Radix UI / shadcn/ui, Supabase (PostgreSQL + Auth + Storage + RLS — `19` additive migrations), **Groq AI** (primary) + **Google Gemini** (fallback).

---

## 1. Core Architecture & Engineering Principles

1. **Configuration over Codegen:** AI never generates arbitrary application code or raw SQL. It outputs a **versioned, Zod-validated `ErpConfig` JSON blueprint** defining enabled modules, roles, permissions, custom fields, custom entities, dashboard widgets, workflows, and branding.
2. **Deterministic Transactional Core:** All real business operations (accounting journals, stock movements, transfers, sales orders, invoices, partial GRNs, payroll runs, IAM updates) execute on server-side Route Handlers backed by PostgreSQL transactions, row locking, and audit logs.
3. **Minor-Unit Financial Integrity:** All monetary calculations use integer minor units (`src/lib/erp/money.ts`) with exact CGST/SGST/IGST splits—no IEEE-754 floating-point totals. Double-entry postings enforce `Total Debits = Total Credits` and immutable posted journals.
4. **Strict Multi-Tenancy & Enterprise IAM:**
   - Every tenant-owned table enforces `tenant_id` isolation via non-recursive PostgreSQL Row Level Security (`private.is_tenant_owner`, `private.is_tenant_member`, `private.has_tenant_permission`).
   - Full relational IAM separates Auth identity, `profiles`, `tenant_members`, `tenant_roles`, `tenant_invitations`, and `employees`.
   - Delegated admins cannot tamper with protected roles, grant wildcards (`*`, `all:*`), invite/assign `owner`, or exceed their own authority—enforced in **both** API handlers and PostgreSQL RLS.
   - Suspended/revoked members are invalidated immediately via `session_revoked_before` + `service_role`-only `public.revoke_user_auth_sessions`.
5. **Hybrid Data Model:**
   - **Core Relational Tables:** `tenants`, `profiles`, `tenant_members`, `tenant_roles`, `tenant_invitations`, `erp_configs`, `warehouses`, `products`, `warehouse_stock`, `stock_movements`, `customers`, `suppliers`, `employees`, `employee_attendance`, `leave_requests`, `hr_expense_claims`, `payroll_runs`, `payslips`, `sales_leads`, `sales_quotations`, `sales_orders`, `sales_returns`, `purchase_orders`, `goods_receipts`, `chart_of_accounts`, `fiscal_periods`, `journal_entries`, `journal_lines`, `payments`, `bank_accounts`, `boms`, `work_orders`, `work_centers`, `projects`, `project_tasks`, `timesheets`, `pos_sessions`, `pos_receipts`, `workspace_documents`, `tenant_api_keys`, `tenant_webhooks`, `webhook_deliveries`, `background_jobs`, `audit_logs`, `ai_action_logs`, `ai_document_extractions`.
   - **JSONB Custom Fields:** `custom_fields JSONB` on core records, validated at write time against `ErpConfig`.
   - **Custom Entities:** Generic `custom_entity_records` table keyed by `(tenant_id, entity_slug)` without dynamic DDL.
6. **Dual Workspace Routing:** Supports `/w/[slug]` in local/preview environments and `[slug].pegierp.com` wildcard subdomain rewriting via `src/proxy.ts` (`extractTenantSubdomain`).

---

## 2. Design System & UX Direction

Documented in [`DESIGN.md`](./DESIGN.md) around a **Bright Editorial Product Canvas** (adaptive light/dark themes):

- **Core Palette:** White / `#F8F9FA` / `#DADCE0` (light), `#0F1115` / `#161920` / `#2A2F3A` (dark), primary near-black pill `#202124` (`#F1F3F4` dark), signal accents `#F9AB00`, `#20BEFF`, `#188038`.
- **Typography:** `DM Sans` (display & UI) + `JetBrains Mono` (`tabular-nums` for SKUs, ledgers, amounts, and API references).
- **Onboarding & Trial:** Every owner workspace begins with a **14-day free trial** with configurable modules, optional prompt-driven team creation (`src/lib/iam/prompt-staff.ts`), and guided first-visit walkthroughs (`src/components/erp/workspace-walkthrough.tsx`) that wait for data loading to settle and stay strictly scoped per module.

---

## 3. Repository Structure

```text
PegiERP/
├── src/
│   ├── app/
│   │   ├── page.tsx                  # SaaS landing page
│   │   ├── developers/               # Public Developer Portal
│   │   ├── docs/ & docs/api/         # Searchable docs & interactive API Reference
│   │   ├── faq/                      # Interactive FAQ
│   │   ├── login/, signup/, profile/ # Auth & profile management
│   │   ├── forgot-password/, reset-password/, auth/callback/, auth/confirm/
│   │   ├── invite/[token]/           # Single-use employee invitation acceptance
│   │   ├── onboarding/               # Multi-step AI onboarding wizard
│   │   ├── dashboard/                # Workspace switcher (role-aware ERP creation guard)
│   │   ├── w/[slug]/                 # Dynamic multi-tenant ERP workspace + settings/ai
│   │   └── api/
│   │       ├── erp/                  # analyze, generate, provision, tenants/[slug]
│   │       ├── invitations/accept/   # Invitation preview & atomic acceptance
│   │       ├── onboarding/upload-logo/
│   │       ├── health/supabase/      # Live DB/RLS/capability diagnostics
│   │       ├── v1/workspace/         # Scoped Bearer API key REST endpoint (GET)
│   │       ├── cron/jobs/            # CRON_SECRET-protected background job runner
│   │       └── w/[slug]/             # accounting, assistant, backup, custom-entities,
│   │                                 # customers, customize, documents, employees, iam,
│   │                                 # inventory, overview, pos, production, projects,
│   │                                 # purchases, reports, saas, sales (+ invoice PDF)
│   ├── components/                   # ui/, layout/, landing/, docs/, onboarding/, erp/
│   ├── modules/                      # 15 modules: accounting, custom, customers, dashboard,
│   │                                 # documents, employees, iam, inventory, pos, production,
│   │                                 # projects, purchases, reports, saas, sales
│   └── lib/                          # accounting/, ai/, auth/, billing/, docs/, erp/, iam/,
│                                     # observability/, saas/, security/, supabase/, tenant/,
│                                     # validation/, __tests__/ (15 test files)
├── supabase/
│   ├── migrations/                   # 19 additive hardened PostgreSQL migrations
│   └── templates/                    # Branded auth email HTML templates
├── DESIGN.md
├── DEPLOYMENT.md
├── INTEGRATIONS.md                   # External connections & integration guide
├── PEGIERP_COMPLETE_SYSTEM_GUIDE.txt
├── implementation.md
├── readme.md
└── package.json
```

---

## 4. Phased Implementation Status

### Phase 0 — Existing System & Security Audit ✅
- [x] Audited database schema, RLS policies, API routes, transaction boundaries, AI security, and environment hygiene.

### Phase 1 — Security, Integrity & Reliability Hardening ✅
- [x] Non-recursive RLS helpers (`private.is_tenant_owner`, `private.is_tenant_member`) eliminating infinite recursion.
- [x] Distributed PostgreSQL sliding-window rate limiting on sensitive APIs, AI endpoints, onboarding, backups, and `/api/v1/workspace`.
- [x] Minor-unit integer monetary math (`src/lib/erp/money.ts`), atomic provisioning RPCs, open-redirect blocking, and structured secret-redacting logger (`src/lib/observability/logger.ts`).
- [x] `npm run lint`, `next.config.ts` security headers, SVG upload XSS checks, and `/api/health/supabase` capability endpoint.

### Phase 2 — Double-Entry Accounting Core ✅
- [x] Chart of Accounts, fiscal periods, immutable general ledger (`journal_entries`, `journal_lines`), payment allocations, bank reconciliation, GST ledgers (CGST/SGST/IGST & HSN/SAC).
- [x] Trial Balance, P&L, Balance Sheet, AR/AP aging reports, and automated balanced posting from Sales invoices & Purchase receipts.

### Phase 3 — Advanced Operations (Inventory, CRM, Sales, Procurement) ✅
- [x] Multi-warehouse stock matrix (`warehouse_stock`), deadlock-safe stock transfers, batch/lot & expiry tracking, cycle audits.
- [x] CRM leads pipeline, quotations → sales orders, delivery challans, classic GST PDF invoices (`pdf-lib`), Brevo SMTP email + WhatsApp Cloud / `wa.me` sharing, sales returns.
- [x] Partial GRNs, goods receipt notes, purchase approval thresholds, and SQL KPI summary RPC.

### Phase 4 — Modular Applications Ecosystem ✅
- [x] **Manufacturing & Production:** BOMs, work centers, work orders, QC checks.
- [x] **HR & Payroll:** Directory, standardized departments & curated 32 job titles (`src/lib/iam/hr-catalog.ts`), attendance, leave requests, expense claims, payroll runs & payslips (restricted to payroll permissions).
- [x] **Projects & Timesheets:** Projects, tasks, hours logging.
- [x] **POS & Retail:** Cash register sessions, receipts, retail checkout.
- [x] **Documents Hub:** Versioned workspace documents & linked records.
- [x] **AI Customization Assistant & App Launcher:** Natural-language diff preview, approval, versioning, and one-click rollback (owner-only).

### Phase 5 — Universal AI Assistant & Document Intelligence ✅
- [x] Persistent `⌘K` AI Assistant Drawer (`UniversalAiDrawer`) with Zod-validated `AI_TOOL_REGISTRY`, per-tool RBAC, and approval gating (`ai_action_logs`).
- [x] Prompt-injection-safe Document Intelligence extraction (`ai_document_extractions`).
- [x] Provider-agnostic AI pipeline: **Groq** (`openai/gpt-oss-120b` → `llama-3.3-70b-versatile` → `openai/gpt-oss-20b` → `llama-3.1-8b-instant`) primary, **Gemini** fallback, deterministic blueprint synthesizer fallback.

### Phase 6 — SaaS Ecosystem & Developer Documentation ✅
- [x] Subscription plans & live quota metering (`tenant_subscriptions`, `subscription_invoices`, sandbox plan activation).
- [x] SHA-256 scoped REST API keys (`pgk_live_...`) powering `GET /api/v1/workspace?resource=summary|inventory|sales|customers`.
- [x] Outbound signed webhooks (`tenant_webhooks`, `webhook_deliveries`) with HTTPS-only SSRF blocking & HMAC-SHA256 signing (`X-PegiERP-Signature`).
- [x] Durable background cron runner (`GET|POST /api/cron/jobs`, `CRON_SECRET`), telemetry events, and owner JSON workspace backup (`GET /api/w/[slug]/backup`).
- [x] Public **Developer Portal** (`/developers`), **API Reference** (`/docs/api`) with ephemeral Playground, searchable `/docs`, `/faq`, and [`INTEGRATIONS.md`](./INTEGRATIONS.md).

### Phase 7 — Enterprise IAM, Audit Fixes & Production Hardening ✅
- [x] **Full Multi-Tenant IAM (`20261219080148`–`20261219122659`):**
  - 13 default roles (`owner` protected + 12 assignable roles) + custom role CRUD, duplication, reassignment, and centralized `module.resource.action` permission registry (`src/lib/iam/permissions.ts`).
  - Cryptographically secure, single-use, SHA-256 hashed, expiring employee invitations (`/invite/[token]`, `/api/invitations/accept`), resend/revoke, and prompt-based staff auto-provisioning.
  - **Settings → Users & Access** (`src/modules/iam/users-access-view.tsx`) managing members, roles, permission matrix, invitations, ownership transfer, and access logs.
  - **Security Audit Fixes (P1-1..P1-4, P2-1..P2-3):** Protected role tamper protection & wildcard grant blocking in RLS; non-owner `owner` invitation blocking; delegated admin boundaries; tamper-proof audit logs; module enablement enforcement in `private.has_tenant_permission`; Auth session revocation (`session_revoked_before` + `revoke_user_auth_sessions`); department/warehouse scoping; `hr_manager` → `employee` invite permissions; owner-only AI Customizer & ERP creation guard (`canUserCreateErpWorkspace`).
- [x] **Live Testing & API Audit Fixes (Dec 2026):**
  - Fixed silent empty employee export in `GET /api/w/[slug]/backup` (`rbac_role_key`, `job_role`, `joined_at` + error reporting).
  - Enforced ESS & department horizontal privacy on `GET/POST /api/w/[slug]/employees` (employees only view/submit their own linked attendance, leaves, and claims) and blocked deleting the owner's employee record.
  - Closed granular permission gaps in `sales` (`sales.orders.cancel`), `purchases` (`approve` for cancel), `customers` (`customers.records.update` for delete), and `overview` (`dashboard.alerts.manage` for dismissing alerts).
  - Added HTML escaping in `src/lib/erp/invoice-delivery.ts` outbound invoice emails.
  - Standardized Employees form dropdowns (removed noise words like `"Determine"` / `"General"`, 32 curated job titles + custom option, 12 non-owner IAM roles).
  - Fixed `WorkspaceWalkthrough` loading-state race condition and eliminated fallback to Dashboard tour on non-dashboard tabs.

---

## 5. Applied Database Migrations (`19` total)

1. `20261216000001_phase2_multitenant_core.sql`
2. `20261216154156_fix_set_updated_at_search_path.sql`
3. `20261216175945_fix_rls_recursion_tenants.sql`
4. `20261216190527_phase4_5_erp_core_modules.sql`
5. `20261217000001_tenants_delete_policy.sql`
6. `20261217120001_phase7_hardening_indexes.sql`
7. `20261217120501_drop_duplicate_audit_index.sql`
8. `20261218070957_phase1_security_integrity_hardening.sql`
9. `20261218073240_phase2_double_entry_accounting.sql`
10. `20261218074536_split_accounting_write_rls_policies.sql`
11. `20261218084700_phase3_advanced_operations.sql`
12. `20261218091701_phase4_modular_applications.sql`
13. `20261218095358_phase5_ai_assistant_and_docs.sql`
14. `20261218100334_phase6_saas_ecosystem.sql`
15. `20261218101012_tighten_v1_api_rpc_privileges.sql`
16. `20261219080148_enterprise_iam_system.sql`
17. `20261219092430_harden_iam_rls_policies.sql`
18. `20261219093107_iam_session_revocation_scoping_and_hr_fix.sql`
19. `20261219122659_fix_granular_permission_leaks.sql`

---

## 6. Verification & Remaining Future Work

### Verified Baseline (Latest Production Deploy)
- **Automated Tests:** `npm test` — **78/78 passing** across **15** test files (**23** suites).
- **Lint:** `npm run lint` — **0 errors, 0 warnings**.
- **Production Build:** `npm run build` — **28/28 routes** compiled cleanly.
- **Live Smoke Check:** `GET https://pegierp.vercel.app/api/health/supabase` → **HTTP 200** (`ok: true, rlsActive: true, groqAi: true, geminiFallback: true, smtpEmailInvoices: true, whatsappCloudApi: false`); `GET /api/v1/workspace` unauthenticated → **HTTP 401**.

### Open / Future Roadmap Items (Not Yet Implemented)
- **P2-4 (Manual):** Enable `auth_leaked_password_protection` toggle in Supabase Pro Dashboard → Authentication settings.
- **WhatsApp Cloud API:** Add `WHATSAPP_CLOUD_ACCESS_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` in Vercel when ready (`wa.me` 1-click links already work).
- **Write External APIs:** `POST` / `PATCH` endpoints on `/api/v1/*` (currently read-only `GET /api/v1/workspace`).
- **Event-Driven Webhook Fan-Out:** Automatic background dispatch with exponential backoff retries (currently `saas.webhook_test` dispatch & registration/signing are live).
- **Live Payment Gateway Checkout:** Razorpay & Stripe checkout sessions + signature webhooks (currently plan modeling, env detection, and sandbox activation exist).
