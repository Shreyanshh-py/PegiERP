-- Phase 2 & 3 Core Multi-Tenant Schema for PEGIERP
-- Follows Supabase & PostgreSQL Best Practices:
-- 1. All public tables have RLS enabled.
-- 2. Policies target `TO authenticated` and cache `(select auth.uid())`.
-- 3. UPDATE policies define both USING and WITH CHECK alongside SELECT policies.
-- 4. No auth.role() or raw_user_meta_data used for authorization.

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  phone text,
  job_title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Trigger to auto-create a profile row when a user signs up
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Tenants (Businesses)
-- ---------------------------------------------------------------------------
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  industry text not null,
  description text not null default '',
  company_size text not null default '1-10',
  employee_count integer not null default 1 check (employee_count >= 1),
  branch_count integer not null default 1 check (branch_count >= 1),
  departments text[] not null default '{}',
  currency text not null default 'INR',
  logo_url text,
  brand_primary text not null default '#202124',
  brand_secondary text not null default '#F9AB00',
  plan_tier text not null default 'trial' check (
    plan_tier in ('trial', 'starter', 'professional', 'business', 'enterprise')
  ),
  trial_ends_at timestamptz not null default (now() + interval '14 days'),
  status text not null default 'onboarding' check (
    status in ('onboarding', 'preview', 'active', 'suspended')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tenants_owner_user_id_idx on public.tenants (owner_user_id);
create index if not exists tenants_status_idx on public.tenants (status);

alter table public.tenants enable row level security;

-- ---------------------------------------------------------------------------
-- Tenant Memberships
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role_key text not null default 'owner',
  status text not null default 'active' check (status in ('invited', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index if not exists tenant_members_user_id_idx
  on public.tenant_members (user_id, status);
create index if not exists tenant_members_tenant_user_idx
  on public.tenant_members (tenant_id, user_id, status);

alter table public.tenant_members enable row level security;

-- Non-recursive policies on tenants & tenant_members
create policy "tenants_select_member_or_owner"
  on public.tenants
  for select
  to authenticated
  using (
    owner_user_id = (select auth.uid())
    or exists (
      select 1
      from public.tenant_members tm
      where tm.tenant_id = id
        and tm.user_id = (select auth.uid())
        and tm.status = 'active'
    )
  );

create policy "tenants_insert_owner"
  on public.tenants
  for insert
  to authenticated
  with check (owner_user_id = (select auth.uid()));

create policy "tenants_update_owner"
  on public.tenants
  for update
  to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

create policy "tenant_members_select_self_or_owner"
  on public.tenant_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1
      from public.tenants t
      where t.id = tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "tenant_members_insert_owner"
  on public.tenant_members
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.tenants t
      where t.id = tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "tenant_members_update_owner"
  on public.tenant_members
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.tenants t
      where t.id = tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.tenants t
      where t.id = tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "tenant_members_delete_owner"
  on public.tenant_members
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.tenants t
      where t.id = tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- ERP Configurations (Versioned JSON Blueprints)
-- ---------------------------------------------------------------------------
create table if not exists public.erp_configs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  version integer not null default 1 check (version >= 1),
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  schema_version text not null default '1.0',
  config jsonb not null,
  ai_provider text,
  ai_model text,
  created_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, version)
);

create index if not exists erp_configs_tenant_status_idx
  on public.erp_configs (tenant_id, status, version desc);
create index if not exists erp_configs_config_gin_idx
  on public.erp_configs using gin (config);

alter table public.erp_configs enable row level security;

create policy "erp_configs_select_member"
  on public.erp_configs
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tenant_members tm
      where tm.tenant_id = erp_configs.tenant_id
        and tm.user_id = (select auth.uid())
        and tm.status = 'active'
    )
    or exists (
      select 1
      from public.tenants t
      where t.id = erp_configs.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "erp_configs_insert_owner"
  on public.erp_configs
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.tenants t
      where t.id = erp_configs.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "erp_configs_update_owner"
  on public.erp_configs
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.tenants t
      where t.id = erp_configs.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.tenants t
      where t.id = erp_configs.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Onboarding Data Imports (Parsed CSV metadata & initial preview rows)
-- ---------------------------------------------------------------------------
create table if not exists public.onboarding_imports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id),
  entity_type text not null check (
    entity_type in ('products', 'customers', 'employees', 'suppliers')
  ),
  file_name text not null,
  row_count integer not null default 0 check (row_count >= 0),
  headers text[] not null default '{}',
  sample_rows jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists onboarding_imports_tenant_idx
  on public.onboarding_imports (tenant_id, created_at desc);

alter table public.onboarding_imports enable row level security;

create policy "onboarding_imports_select_owner_or_member"
  on public.onboarding_imports
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tenants t
      where t.id = onboarding_imports.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "onboarding_imports_insert_owner"
  on public.onboarding_imports
  for insert
  to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and exists (
      select 1
      from public.tenants t
      where t.id = onboarding_imports.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Audit Logs (Append-only operational trail)
-- ---------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_user_id uuid references auth.users(id),
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_tenant_created_idx
  on public.audit_logs (tenant_id, created_at desc);

alter table public.audit_logs enable row level security;

create policy "audit_logs_select_owner"
  on public.audit_logs
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tenants t
      where t.id = audit_logs.tenant_id
        and t.owner_user_id = (select auth.uid())
    )
  );

create policy "audit_logs_insert_member"
  on public.audit_logs
  for insert
  to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and (
      exists (
        select 1
        from public.tenants t
        where t.id = audit_logs.tenant_id
          and t.owner_user_id = (select auth.uid())
      )
      or exists (
        select 1
        from public.tenant_members tm
        where tm.tenant_id = audit_logs.tenant_id
          and tm.user_id = (select auth.uid())
          and tm.status = 'active'
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Updated_at Maintenance Trigger
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

drop trigger if exists tenants_set_updated_at on public.tenants;
create trigger tenants_set_updated_at
  before update on public.tenants
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Supabase Storage Bucket & Policies (Company logos & onboarding files)
-- Note: Upsert requires SELECT + INSERT + UPDATE per Supabase security rules.
-- Object paths follow: user/<auth.uid()>/... or tenant/<tenant_id>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tenant-assets',
  'tenant-assets',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'text/csv']
)
on conflict (id) do nothing;

create policy "tenant_assets_select_scoped"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'tenant-assets'
    and (
      (
        (storage.foldername(name))[1] = 'user'
        and (storage.foldername(name))[2] = ((select auth.uid())::text)
      )
      or (
        (storage.foldername(name))[1] = 'tenant'
        and exists (
          select 1
          from public.tenant_members tm
          where tm.tenant_id::text = (storage.foldername(name))[2]
            and tm.user_id = (select auth.uid())
            and tm.status = 'active'
        )
      )
    )
  );

create policy "tenant_assets_insert_scoped"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'tenant-assets'
    and (
      (
        (storage.foldername(name))[1] = 'user'
        and (storage.foldername(name))[2] = ((select auth.uid())::text)
      )
      or (
        (storage.foldername(name))[1] = 'tenant'
        and exists (
          select 1
          from public.tenants t
          where t.id::text = (storage.foldername(name))[2]
            and t.owner_user_id = (select auth.uid())
        )
      )
    )
  );

create policy "tenant_assets_update_scoped"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'tenant-assets'
    and (
      (
        (storage.foldername(name))[1] = 'user'
        and (storage.foldername(name))[2] = ((select auth.uid())::text)
      )
      or (
        (storage.foldername(name))[1] = 'tenant'
        and exists (
          select 1
          from public.tenants t
          where t.id::text = (storage.foldername(name))[2]
            and t.owner_user_id = (select auth.uid())
        )
      )
    )
  )
  with check (
    bucket_id = 'tenant-assets'
    and (
      (
        (storage.foldername(name))[1] = 'user'
        and (storage.foldername(name))[2] = ((select auth.uid())::text)
      )
      or (
        (storage.foldername(name))[1] = 'tenant'
        and exists (
          select 1
          from public.tenants t
          where t.id::text = (storage.foldername(name))[2]
            and t.owner_user_id = (select auth.uid())
        )
      )
    )
  );

create policy "tenant_assets_delete_scoped"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'tenant-assets'
    and (
      (
        (storage.foldername(name))[1] = 'user'
        and (storage.foldername(name))[2] = ((select auth.uid())::text)
      )
      or (
        (storage.foldername(name))[1] = 'tenant'
        and exists (
          select 1
          from public.tenants t
          where t.id::text = (storage.foldername(name))[2]
            and t.owner_user_id = (select auth.uid())
        )
      )
    )
  );
