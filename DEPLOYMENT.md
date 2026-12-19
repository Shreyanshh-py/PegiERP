# PEGIERP Production Launch & Wildcard Domain Guide

## 1. Vercel Deployment (`*.pegierp.com`)
1. Import the Git repository into Vercel (`Framework: Next.js`, Root Directory `.`).
2. Configure **Domains** inside Vercel Project Settings:
   - `pegierp.com` (apex)
   - `www.pegierp.com` (redirect to apex)
   - `*.pegierp.com` (wildcard subdomain routed automatically by `src/proxy.ts` via `extractTenantSubdomain` -> `/w/[slug]`)
3. Configure DNS at your registrar / Cloudflare:
   - `A` record `@` -> `76.76.21.21`
   - `CNAME` record `*` -> `cname.vercel-dns.com`
4. Set Vercel Environment Variables (never commit secrets):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GROQ_API_KEY` (optional `GROQ_MODEL`)
   - `GEMINI_API_KEY` (optional fallback)
   - `NEXT_PUBLIC_APP_URL=https://pegierp.com`
   - `NEXT_PUBLIC_ROOT_DOMAIN=pegierp.com`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (for classic PDF invoice email attachments)
   - Optional: `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`

## 2. Supabase Production Auth & Backups
1. In **Supabase → Authentication → URL Configuration**:
   - Site URL: `https://pegierp.com`
   - Additional Redirect URLs:
     - `https://pegierp.com/auth/callback`
     - `https://*.pegierp.com/auth/callback`
2. Verify **Backups & PITR**:
   - Run `npx supabase migration list --remote` to ensure all local and remote migrations match.
   - Verify automated daily backups (or Point-in-Time Recovery on Pro) in Supabase Dashboard → Database → Backups.
   - Export a manual snapshot check when needed via `npx supabase db dump --remote -f backup.sql`.

## 3. Health & Monitoring Verification
- Endpoint: `GET /api/health/supabase` returns `{ ok: true, connected: true, rlsActive: true, visibleRows: 0, latencyMs, capabilities }`.
- Structured JSON logs from AI routes, provisioning, and rate limiting write directly to stdout/stderr via `src/lib/observability/logger.ts` with automatic secret/PII key redaction.
