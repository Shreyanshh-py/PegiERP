-- Enterprise Identity & Access Management (IAM) — Additive Migration
-- Preserves all existing tenants, owners, ErpConfig roles, and operational RLS policies.

-- ---------------------------------------------------------------------------
-- 1. Extend public.tenant_members additively (statuses, org metadata, timestamps)
-- ---------------------------------------------------------------------------
alter table public.tenant_members
  drop constraint if exists tenant_members_status_check;

alter table public.tenant_members
  add constraint tenant_members_status_check
  check (status in ('invited', 'active', 'suspended', 'revoked', 'disabled'));

alter table public.tenant_members
  add column if not exists department text not null default '',
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete set null,
  add column if not exists invited_by uuid references auth.users(id) on delete set null,
  add column if not exists last_login_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists tenant_members_role_idx
  on public.tenant_members (tenant_id, role_key, status);

drop trigger if exists tenant_members_set_updated_at on public.tenant_members;
create trigger tenant_members_set_updated_at
  before update on public.tenant_members
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Tenant-Scoped IAM Roles & Granular Permission Assignments
-- ---------------------------------------------------------------------------
create table if not exists public.iam_roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  role_key text not null check (role_key ~ '^[a-z0-9][a-z0-9_]{1,39}$'),
  name text not null,
  description text not null default '',
  is_system boolean not null default false,
  is_protected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, role_key)
);

create index if not exists iam_roles_tenant_idx on public.iam_roles (tenant_id, role_key);
alter table public.iam_roles enable row level security;

drop trigger if exists iam_roles_set_updated_at on public.iam_roles;
create trigger iam_roles_set_updated_at
  before update on public.iam_roles
  for each row execute function private.set_updated_at();

create table if not exists public.iam_role_permissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  role_id uuid not null references public.iam_roles(id) on delete cascade,
  permission_key text not null,
  created_at timestamptz not null default now(),
  unique (role_id, permission_key)
);

create index if not exists iam_role_permissions_tenant_role_idx
  on public.iam_role_permissions (tenant_id, role_id);
alter table public.iam_role_permissions enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Single-Use Expiring Employee Invitations (SHA-256 token hash only)
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null,
  role_key text not null,
  department text not null default '',
  warehouse_id uuid references public.warehouses(id) on delete set null,
  employee_id uuid references public.employees(id) on delete set null,
  token_hash text not null unique,
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'expired', 'revoked')
  ),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tenant_invitations_tenant_status_idx
  on public.tenant_invitations (tenant_id, status, created_at desc);

create unique index if not exists tenant_invitations_pending_email_idx
  on public.tenant_invitations (tenant_id, lower(email))
  where status = 'pending';

alter table public.tenant_invitations enable row level security;

drop trigger if exists tenant_invitations_set_updated_at on public.tenant_invitations;
create trigger tenant_invitations_set_updated_at
  before update on public.tenant_invitations
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Immutable IAM Access & Security Audit Logs
-- ---------------------------------------------------------------------------
create table if not exists public.iam_access_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists iam_access_logs_tenant_created_idx
  on public.iam_access_logs (tenant_id, created_at desc);

alter table public.iam_access_logs enable row level security;

-- ---------------------------------------------------------------------------
-- 5. Granular IAM Permission SQL Helper & Upgraded has_tenant_permission
-- ---------------------------------------------------------------------------
create or replace function private.has_iam_permission(
  p_tenant_id uuid,
  p_permission_key text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner_id uuid;
  v_status text;
  v_role_key text;
  v_role_id uuid;
  v_mod text;
begin
  if v_uid is null then
    return false;
  end if;

  select t.owner_user_id, t.status
    into v_owner_id, v_status
  from public.tenants t
  where t.id = p_tenant_id;

  if not found then
    return false;
  end if;

  if v_owner_id = v_uid then
    return true;
  end if;

  if v_status = 'suspended' then
    return false;
  end if;

  select tm.role_key
    into v_role_key
  from public.tenant_members tm
  where tm.tenant_id = p_tenant_id
    and tm.user_id = v_uid
    and tm.status = 'active';

  if not found then
    return false;
  end if;

  select r.id into v_role_id
  from public.iam_roles r
  where r.tenant_id = p_tenant_id
    and r.role_key = v_role_key;

  if not found then
    return false;
  end if;

  v_mod := split_part(p_permission_key, '.', 1);

  return exists (
    select 1
    from public.iam_role_permissions rp
    where rp.role_id = v_role_id
      and (
        rp.permission_key = '*'
        or rp.permission_key = 'all:*'
        or rp.permission_key = p_permission_key
        or rp.permission_key = v_mod || '.*'
      )
  );
end;
$$;

revoke all on function private.has_iam_permission(uuid, text) from public, anon;
grant execute on function private.has_iam_permission(uuid, text) to authenticated;

-- Upgrade existing has_tenant_permission to honor relational iam_roles FIRST,
-- then fall back cleanly to legacy ErpConfig JSON roles for full compatibility.
create or replace function private.has_tenant_permission(
  p_tenant_id uuid,
  p_module text,
  p_action text default 'read'
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner_id uuid;
  v_status text;
  v_role_key text;
  v_role_id uuid;
  v_config jsonb;
  v_role_obj jsonb;
  v_perms text[];
  v_has_module boolean;
begin
  if v_uid is null then
    return false;
  end if;

  select t.owner_user_id, t.status
    into v_owner_id, v_status
  from public.tenants t
  where t.id = p_tenant_id;

  if not found then
    return false;
  end if;

  if v_status = 'suspended' and p_action <> 'read' then
    return false;
  end if;

  if v_owner_id = v_uid then
    return true;
  end if;

  select tm.role_key
    into v_role_key
  from public.tenant_members tm
  where tm.tenant_id = p_tenant_id
    and tm.user_id = v_uid
    and tm.status = 'active';

  if not found then
    return false;
  end if;

  -- Check relational IAM role assignments first
  select r.id into v_role_id
  from public.iam_roles r
  where r.tenant_id = p_tenant_id
    and r.role_key = v_role_key;

  if found then
    return exists (
      select 1
      from public.iam_role_permissions rp
      where rp.role_id = v_role_id
        and (
          rp.permission_key = '*'
          or rp.permission_key = 'all:*'
          or rp.permission_key = p_module || '.*'
          or rp.permission_key = p_module || ':*'
          or rp.permission_key = p_module || ':' || p_action
          or (
            p_action = 'read'
            and split_part(rp.permission_key, '.', 1) = p_module
          )
          or (
            p_action = 'export'
            and split_part(rp.permission_key, '.', 1) = p_module
            and split_part(rp.permission_key, '.', 3) in ('export', 'read')
          )
          or (
            p_action = 'approve'
            and split_part(rp.permission_key, '.', 1) = p_module
            and split_part(rp.permission_key, '.', 3) in ('approve', 'post', 'process')
          )
          or (
            p_action = 'write'
            and split_part(rp.permission_key, '.', 1) = p_module
            and split_part(rp.permission_key, '.', 3) in ('create', 'update', 'manage', 'adjust', 'transfer', 'delete', 'cancel')
          )
        )
    );
  end if;

  -- Fallback: legacy ErpConfig JSON roles
  select ec.config
    into v_config
  from public.erp_configs ec
  where ec.tenant_id = p_tenant_id
    and ec.status = 'approved'
  order by ec.version desc
  limit 1;

  if v_config is null then
    return false;
  end if;

  v_has_module := exists (
    select 1
    from jsonb_array_elements_text(coalesce(v_config -> 'modules', '[]'::jsonb)) m
    where m = p_module
       or (p_module = 'warehouses' and m = 'inventory')
  );

  if not v_has_module and p_module <> 'custom' then
    return false;
  end if;

  select elem
    into v_role_obj
  from jsonb_array_elements(coalesce(v_config -> 'roles', '[]'::jsonb)) elem
  where elem ->> 'key' = v_role_key
  limit 1;

  if v_role_obj is null then
    return false;
  end if;

  select array_agg(x)
    into v_perms
  from jsonb_array_elements_text(coalesce(v_role_obj -> 'permissions', '[]'::jsonb)) x;

  if v_perms is null then
    return false;
  end if;

  if 'all:*' = any(v_perms) then
    return true;
  end if;

  if (p_module || ':*') = any(v_perms) or (p_module || ':' || p_action) = any(v_perms) then
    return true;
  end if;

  if p_action = 'read' and (
    (p_module || ':write') = any(v_perms)
    or (p_module || ':approve') = any(v_perms)
    or (p_module || ':export') = any(v_perms)
  ) then
    return true;
  end if;

  return false;
end;
$$;

revoke all on function private.has_tenant_permission(uuid, text, text) from public, anon;
grant execute on function private.has_tenant_permission(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Explicit Non-Overlapping RLS Policies on IAM Tables
-- ---------------------------------------------------------------------------
drop policy if exists "iam_roles_select" on public.iam_roles;
create policy "iam_roles_select"
  on public.iam_roles
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

drop policy if exists "iam_roles_insert" on public.iam_roles;
create policy "iam_roles_insert"
  on public.iam_roles
  for insert
  to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
  );

drop policy if exists "iam_roles_update" on public.iam_roles;
create policy "iam_roles_update"
  on public.iam_roles
  for update
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (
      not is_protected
      and (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
    )
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (
      not is_protected
      and (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
    )
  );

drop policy if exists "iam_roles_delete" on public.iam_roles;
create policy "iam_roles_delete"
  on public.iam_roles
  for delete
  to authenticated
  using (
    not is_protected
    and not is_system
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
    )
  );

drop policy if exists "iam_role_permissions_select" on public.iam_role_permissions;
create policy "iam_role_permissions_select"
  on public.iam_role_permissions
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

drop policy if exists "iam_role_permissions_insert" on public.iam_role_permissions;
create policy "iam_role_permissions_insert"
  on public.iam_role_permissions
  for insert
  to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
  );

drop policy if exists "iam_role_permissions_delete" on public.iam_role_permissions;
create policy "iam_role_permissions_delete"
  on public.iam_role_permissions
  for delete
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
  );

drop policy if exists "tenant_invitations_select" on public.tenant_invitations;
create policy "tenant_invitations_select"
  on public.tenant_invitations
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.read'))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  );

drop policy if exists "tenant_invitations_insert" on public.tenant_invitations;
create policy "tenant_invitations_insert"
  on public.tenant_invitations
  for insert
  to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  );

drop policy if exists "tenant_invitations_update" on public.tenant_invitations;
create policy "tenant_invitations_update"
  on public.tenant_invitations
  for update
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  );

drop policy if exists "tenant_invitations_delete" on public.tenant_invitations;
create policy "tenant_invitations_delete"
  on public.tenant_invitations
  for delete
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  );

drop policy if exists "iam_access_logs_select" on public.iam_access_logs;
create policy "iam_access_logs_select"
  on public.iam_access_logs
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.audit.read'))
  );

drop policy if exists "iam_access_logs_insert" on public.iam_access_logs;
create policy "iam_access_logs_insert"
  on public.iam_access_logs
  for insert
  to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

-- Allow delegated IAM admins to view/update non-owner memberships
drop policy if exists "tenant_members_select_self_or_owner" on public.tenant_members;
create policy "tenant_members_select_self_or_owner"
  on public.tenant_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_tenant_owner(tenant_id))
    or (select private.has_iam_permission(tenant_id, 'settings.users.read'))
    or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
  );

-- ---------------------------------------------------------------------------
-- 7. Service-Role-Only Safe RPCs for Invitation Preview & Acceptance
-- ---------------------------------------------------------------------------
create or replace function public.accept_tenant_invitation_atomic(
  p_token_hash text,
  p_user_id uuid,
  p_user_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv record;
  v_tenant record;
begin
  select *
    into v_inv
  from public.tenant_invitations
  where token_hash = p_token_hash
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Invitation not found.');
  end if;

  if v_inv.status = 'accepted' then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'Invitation already accepted.');
  end if;

  if v_inv.status = 'revoked' then
    return jsonb_build_object('ok', false, 'status', 410, 'error', 'Invitation has been revoked.');
  end if;

  if v_inv.expires_at <= now() then
    update public.tenant_invitations set status = 'expired' where id = v_inv.id;
    return jsonb_build_object('ok', false, 'status', 410, 'error', 'Invitation has expired.');
  end if;

  if lower(trim(v_inv.email)) <> lower(trim(p_user_email)) then
    return jsonb_build_object(
      'ok', false,
      'status', 403,
      'error', 'This invitation was issued for a different email address.'
    );
  end if;

  select id, slug, name, status into v_tenant
  from public.tenants
  where id = v_inv.tenant_id;

  if not found or v_tenant.status = 'suspended' then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'Target workspace is unavailable.');
  end if;

  insert into public.tenant_members (
    tenant_id, user_id, role_key, status, department, warehouse_id, invited_by, last_login_at
  )
  values (
    v_inv.tenant_id, p_user_id, v_inv.role_key, 'active',
    coalesce(v_inv.department, ''), v_inv.warehouse_id, v_inv.invited_by, now()
  )
  on conflict (tenant_id, user_id) do update
    set role_key = excluded.role_key,
        status = 'active',
        department = excluded.department,
        warehouse_id = excluded.warehouse_id,
        last_login_at = now();

  if v_inv.employee_id is not null then
    update public.employees
    set user_id = p_user_id,
        rbac_role_key = v_inv.role_key
    where id = v_inv.employee_id
      and tenant_id = v_inv.tenant_id;
  end if;

  update public.tenant_invitations
  set status = 'accepted',
      accepted_by = p_user_id,
      accepted_at = now()
  where id = v_inv.id;

  insert into public.iam_access_logs (
    tenant_id, actor_user_id, target_user_id, event_type, summary, metadata
  )
  values (
    v_inv.tenant_id, p_user_id, p_user_id, 'invitation.accepted',
    format('%s accepted invitation as %s', lower(trim(p_user_email)), v_inv.role_key),
    jsonb_build_object('invitationId', v_inv.id, 'roleKey', v_inv.role_key)
  );

  return jsonb_build_object(
    'ok', true,
    'tenantSlug', v_tenant.slug,
    'tenantName', v_tenant.name,
    'roleKey', v_inv.role_key
  );
end;
$$;

revoke all on function public.accept_tenant_invitation_atomic(text, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_tenant_invitation_atomic(text, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Transactional Ownership Transfer RPC (Owner-Only, Preserves History)
-- ---------------------------------------------------------------------------
create or replace function public.transfer_tenant_ownership(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_new_owner_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant record;
  v_member record;
begin
  if p_actor_user_id is null then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'Authentication required.');
  end if;

  select id, owner_user_id, name into v_tenant
  from public.tenants
  where id = p_tenant_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Workspace not found.');
  end if;

  if v_tenant.owner_user_id <> p_actor_user_id then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'Only the current Owner can transfer ownership.');
  end if;

  if p_new_owner_user_id = p_actor_user_id then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Select a different active member.');
  end if;

  select * into v_member
  from public.tenant_members
  where tenant_id = p_tenant_id
    and user_id = p_new_owner_user_id
    and status = 'active';

  if not found then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Target user must be an active workspace member.');
  end if;

  update public.tenants
  set owner_user_id = p_new_owner_user_id
  where id = p_tenant_id;

  -- Keep previous owner as active Administrator so they are not locked out suddenly
  insert into public.tenant_members (tenant_id, user_id, role_key, status)
  values (p_tenant_id, p_actor_user_id, 'admin', 'active')
  on conflict (tenant_id, user_id) do update
    set role_key = 'admin', status = 'active';

  update public.tenant_members
  set role_key = 'owner', status = 'active'
  where tenant_id = p_tenant_id and user_id = p_new_owner_user_id;

  insert into public.iam_access_logs (
    tenant_id, actor_user_id, target_user_id, event_type, summary, metadata
  )
  values (
    p_tenant_id, p_actor_user_id, p_new_owner_user_id, 'ownership.transferred',
    format('Workspace ownership transferred to %s', p_new_owner_user_id),
    jsonb_build_object('previousOwnerId', p_actor_user_id, 'newOwnerId', p_new_owner_user_id)
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.transfer_tenant_ownership(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transfer_tenant_ownership(uuid, uuid, uuid) to service_role;
