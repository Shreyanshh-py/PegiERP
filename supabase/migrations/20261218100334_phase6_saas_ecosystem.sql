-- Phase 6: SaaS Ecosystem (Billing, API Keys, Webhooks, Background Jobs & Observability)

-- ---------------------------------------------------------------------------
-- 1. Tenant Subscriptions & Platform Invoices
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  plan_tier text not null default 'trial' check (
    plan_tier in ('trial', 'starter', 'professional', 'business', 'enterprise')
  ),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'annual')),
  billing_status text not null default 'trialing' check (
    billing_status in ('trialing', 'active', 'pending_checkout', 'past_due', 'canceled')
  ),
  provider text not null default 'none' check (provider in ('none', 'razorpay', 'stripe')),
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null default (now() + interval '14 days'),
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tenant_subscriptions enable row level security;

drop policy if exists "tenant_subscriptions_select" on public.tenant_subscriptions;
create policy "tenant_subscriptions_select"
  on public.tenant_subscriptions
  for select
  to authenticated
  using ((select private.is_tenant_member(tenant_id)) or (select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_subscriptions_insert" on public.tenant_subscriptions;
create policy "tenant_subscriptions_insert"
  on public.tenant_subscriptions
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_subscriptions_update" on public.tenant_subscriptions;
create policy "tenant_subscriptions_update"
  on public.tenant_subscriptions
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop trigger if exists tenant_subscriptions_set_updated_at on public.tenant_subscriptions;
create trigger tenant_subscriptions_set_updated_at
  before update on public.tenant_subscriptions
  for each row execute function private.set_updated_at();

create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_number text not null,
  plan_tier text not null check (
    plan_tier in ('trial', 'starter', 'professional', 'business', 'enterprise')
  ),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'annual')),
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  currency text not null default 'INR',
  status text not null default 'open' check (status in ('draft', 'open', 'paid', 'void')),
  provider text not null default 'none',
  provider_reference text,
  period_start timestamptz not null default now(),
  period_end timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  unique (tenant_id, invoice_number)
);

create index if not exists subscription_invoices_tenant_created_idx
  on public.subscription_invoices (tenant_id, created_at desc);

alter table public.subscription_invoices enable row level security;

drop policy if exists "subscription_invoices_select" on public.subscription_invoices;
create policy "subscription_invoices_select"
  on public.subscription_invoices
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "subscription_invoices_insert" on public.subscription_invoices;
create policy "subscription_invoices_insert"
  on public.subscription_invoices
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "subscription_invoices_update" on public.subscription_invoices;
create policy "subscription_invoices_update"
  on public.subscription_invoices
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

-- ---------------------------------------------------------------------------
-- 2. Scoped API Keys (SHA-256 hashed secrets only, never plain text)
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_api_keys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read:summary']::text[],
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists tenant_api_keys_tenant_idx
  on public.tenant_api_keys (tenant_id, created_at desc);

alter table public.tenant_api_keys enable row level security;

drop policy if exists "tenant_api_keys_select" on public.tenant_api_keys;
create policy "tenant_api_keys_select"
  on public.tenant_api_keys
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_api_keys_insert" on public.tenant_api_keys;
create policy "tenant_api_keys_insert"
  on public.tenant_api_keys
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_api_keys_update" on public.tenant_api_keys;
create policy "tenant_api_keys_update"
  on public.tenant_api_keys
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_api_keys_delete" on public.tenant_api_keys;
create policy "tenant_api_keys_delete"
  on public.tenant_api_keys
  for delete
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

-- ---------------------------------------------------------------------------
-- 3. Outbound Webhooks & Delivery Logs
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_webhooks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  target_url text not null,
  events text[] not null default array['sales.order_created', 'inventory.low_stock']::text[],
  signing_secret text not null,
  enabled boolean not null default true,
  last_status integer,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tenant_webhooks_tenant_idx
  on public.tenant_webhooks (tenant_id, created_at desc);

alter table public.tenant_webhooks enable row level security;

drop policy if exists "tenant_webhooks_select" on public.tenant_webhooks;
create policy "tenant_webhooks_select"
  on public.tenant_webhooks
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_webhooks_insert" on public.tenant_webhooks;
create policy "tenant_webhooks_insert"
  on public.tenant_webhooks
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_webhooks_update" on public.tenant_webhooks;
create policy "tenant_webhooks_update"
  on public.tenant_webhooks
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_webhooks_delete" on public.tenant_webhooks;
create policy "tenant_webhooks_delete"
  on public.tenant_webhooks
  for delete
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop trigger if exists tenant_webhooks_set_updated_at on public.tenant_webhooks;
create trigger tenant_webhooks_set_updated_at
  before update on public.tenant_webhooks
  for each row execute function private.set_updated_at();

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  webhook_id uuid not null references public.tenant_webhooks(id) on delete cascade,
  event_name text not null,
  payload jsonb not null default '{}'::jsonb,
  response_status integer,
  success boolean not null default false,
  error_message text,
  attempt_count integer not null default 1,
  delivered_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_tenant_idx
  on public.webhook_deliveries (tenant_id, delivered_at desc);

create index if not exists webhook_deliveries_webhook_idx
  on public.webhook_deliveries (webhook_id, delivered_at desc);

alter table public.webhook_deliveries enable row level security;

drop policy if exists "webhook_deliveries_select" on public.webhook_deliveries;
create policy "webhook_deliveries_select"
  on public.webhook_deliveries
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "webhook_deliveries_insert" on public.webhook_deliveries;
create policy "webhook_deliveries_insert"
  on public.webhook_deliveries
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

-- ---------------------------------------------------------------------------
-- 4. Durable Background Jobs & Tenant Observability Events
-- ---------------------------------------------------------------------------
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  job_type text not null check (
    job_type in ('webhook_dispatch', 'usage_snapshot', 'scheduled_report', 'retention_cleanup')
  ),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (
    status in ('queued', 'running', 'completed', 'failed')
  ),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  last_error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists background_jobs_tenant_status_idx
  on public.background_jobs (tenant_id, status, run_after);

create index if not exists background_jobs_queue_idx
  on public.background_jobs (status, run_after)
  where status = 'queued';

alter table public.background_jobs enable row level security;

drop policy if exists "background_jobs_select" on public.background_jobs;
create policy "background_jobs_select"
  on public.background_jobs
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "background_jobs_insert" on public.background_jobs;
create policy "background_jobs_insert"
  on public.background_jobs
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "background_jobs_update" on public.background_jobs;
create policy "background_jobs_update"
  on public.background_jobs
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop trigger if exists background_jobs_set_updated_at on public.background_jobs;
create trigger background_jobs_set_updated_at
  before update on public.background_jobs
  for each row execute function private.set_updated_at();

create table if not exists public.tenant_telemetry_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_type text not null,
  severity text not null default 'info' check (severity in ('info', 'warn', 'error')),
  source text not null default 'workspace',
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists tenant_telemetry_events_tenant_idx
  on public.tenant_telemetry_events (tenant_id, created_at desc);

alter table public.tenant_telemetry_events enable row level security;

drop policy if exists "tenant_telemetry_events_select" on public.tenant_telemetry_events;
create policy "tenant_telemetry_events_select"
  on public.tenant_telemetry_events
  for select
  to authenticated
  using ((select private.is_tenant_member(tenant_id)) or (select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_telemetry_events_insert" on public.tenant_telemetry_events;
create policy "tenant_telemetry_events_insert"
  on public.tenant_telemetry_events
  for insert
  to authenticated
  with check ((select private.is_tenant_member(tenant_id)) or (select private.is_tenant_owner(tenant_id)));

-- ---------------------------------------------------------------------------
-- 5. Safe External v1 API Key Verification & Scoped Snapshot RPC
-- ---------------------------------------------------------------------------
create or replace function public.read_workspace_v1_snapshot(
  p_key_hash text,
  p_resource text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key record;
  v_tenant record;
  v_required_scope text;
  v_result jsonb;
begin
  if p_key_hash is null or length(trim(p_key_hash)) <> 64 then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'Invalid API key format.');
  end if;

  select id, tenant_id, scopes, expires_at, revoked_at
  into v_key
  from public.tenant_api_keys
  where key_hash = p_key_hash
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'API key not recognized.');
  end if;

  if v_key.revoked_at is not null then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'API key has been revoked.');
  end if;

  if v_key.expires_at is not null and v_key.expires_at <= now() then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'API key has expired.');
  end if;

  v_required_scope := case p_resource
    when 'summary' then 'read:summary'
    when 'inventory' then 'read:inventory'
    when 'sales' then 'read:sales'
    when 'customers' then 'read:customers'
    else 'invalid'
  end;

  if v_required_scope = 'invalid' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Unsupported v1 resource.');
  end if;

  if not (v_required_scope = any(v_key.scopes) or 'read:*' = any(v_key.scopes)) then
    return jsonb_build_object(
      'ok', false,
      'status', 403,
      'error', format('API key is missing required scope %s.', v_required_scope)
    );
  end if;

  select id, slug, name, currency, plan_tier, status
  into v_tenant
  from public.tenants
  where id = v_key.tenant_id
  limit 1;

  if not found or v_tenant.status = 'suspended' then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'Tenant workspace is unavailable.');
  end if;

  update public.tenant_api_keys
  set last_used_at = now()
  where id = v_key.id;

  if p_resource = 'summary' then
    select jsonb_build_object(
      'productsCount', (select count(*) from public.products where tenant_id = v_tenant.id),
      'customersCount', (select count(*) from public.customers where tenant_id = v_tenant.id),
      'salesOrdersCount', (select count(*) from public.sales_orders where tenant_id = v_tenant.id),
      'openInvoicesTotal', coalesce((
        select sum(total_amount) from public.sales_orders
        where tenant_id = v_tenant.id and status in ('confirmed', 'invoiced')
      ), 0)
    )
    into v_result;
  elsif p_resource = 'inventory' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_result
    from (
      select id, sku, name, category, stock_quantity, reorder_level, selling_price, unit
      from public.products
      where tenant_id = v_tenant.id
      order by name asc
      limit 100
    ) t;
  elsif p_resource = 'sales' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_result
    from (
      select id, order_number, invoice_number, customer_name, status, total_amount, created_at
      from public.sales_orders
      where tenant_id = v_tenant.id
      order by created_at desc
      limit 100
    ) t;
  elsif p_resource = 'customers' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_result
    from (
      select id, name, category, email, phone, city, created_at
      from public.customers
      where tenant_id = v_tenant.id
      order by name asc
      limit 100
    ) t;
  end if;

  return jsonb_build_object(
    'ok', true,
    'tenant', jsonb_build_object(
      'slug', v_tenant.slug,
      'name', v_tenant.name,
      'currency', v_tenant.currency,
      'planTier', v_tenant.plan_tier
    ),
    'resource', p_resource,
    'data', v_result
  );
end;
$$;

revoke all on function public.read_workspace_v1_snapshot(text, text) from public;
grant execute on function public.read_workspace_v1_snapshot(text, text) to anon, authenticated;
