-- IAM Security Hardening Migration (Addresses Audit Findings P1-1, P1-2, P1-3, P1-4, P2-1)
-- Purely additive / policy replacement migration — zero destructive table drops or data edits.
-- Preserves 100% owner access, existing ErpConfig.roles fallback, and cross-tenant isolation.

-- ---------------------------------------------------------------------------
-- 1. Hardened SECURITY DEFINER Helper Functions (all pinned set search_path = '')
-- ---------------------------------------------------------------------------

-- Checks whether a specific user_id is the actual tenant owner (non-recursive).
create or replace function private.is_tenant_owner_user(
  p_tenant_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and t.owner_user_id = p_user_id
  );
$$;

revoke all on function private.is_tenant_owner_user(uuid, uuid) from public, anon;
grant execute on function private.is_tenant_owner_user(uuid, uuid) to authenticated;

-- Checks whether a role belongs to the tenant and is editable by a delegated non-owner admin
-- (must NOT be protected, system, or named 'owner').
create or replace function private.is_iam_role_editable_by_admin(
  p_tenant_id uuid,
  p_role_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.iam_roles r
    where r.id = p_role_id
      and r.tenant_id = p_tenant_id
      and not r.is_protected
      and not r.is_system
      and r.role_key <> 'owner'
  );
$$;

revoke all on function private.is_iam_role_editable_by_admin(uuid, uuid) from public, anon;
grant execute on function private.is_iam_role_editable_by_admin(uuid, uuid) to authenticated;

-- Checks whether a role belongs to the tenant and is NOT protected (used to guard owner role
-- from accidental deletion/tampering even by owners outside initial seeding).
create or replace function private.is_iam_role_protected(
  p_tenant_id uuid,
  p_role_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.iam_roles r
    where r.id = p_role_id
      and r.tenant_id = p_tenant_id
      and (r.is_protected or r.role_key = 'owner')
  );
$$;

revoke all on function private.is_iam_role_protected(uuid, uuid) from public, anon;
grant execute on function private.is_iam_role_protected(uuid, uuid) to authenticated;

-- Prevents delegated admins from granting wildcard permissions ('*', 'all:*', 'mod.*')
-- or any permission outside their own authority.
create or replace function private.actor_can_grant_permission(
  p_tenant_id uuid,
  p_permission_key text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_permission_key is null or length(trim(p_permission_key)) < 3 then
    return false;
  end if;

  -- Tenant owners may grant any valid permission within their tenant.
  if (select private.is_tenant_owner(p_tenant_id)) then
    return true;
  end if;

  -- Non-owners may NEVER grant wildcard permissions.
  if p_permission_key in ('*', 'all:*')
     or p_permission_key like '%.*'
     or p_permission_key like '%:*' then
    return false;
  end if;

  -- Non-owners may ONLY grant permissions they personally possess.
  return (select private.has_iam_permission(p_tenant_id, p_permission_key));
end;
$$;

revoke all on function private.actor_can_grant_permission(uuid, text) from public, anon;
grant execute on function private.actor_can_grant_permission(uuid, text) to authenticated;

-- Prevents delegated admins from inviting or assigning a role that holds ANY permission
-- beyond the calling actor's own authority (and strictly blocks 'owner').
create or replace function private.role_within_actor_authority(
  p_tenant_id uuid,
  p_role_key text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role_id uuid;
  v_is_protected boolean;
begin
  if p_role_key is null or p_role_key = 'owner' then
    return false;
  end if;

  if (select private.is_tenant_owner(p_tenant_id)) then
    return true;
  end if;

  select r.id, r.is_protected
    into v_role_id, v_is_protected
  from public.iam_roles r
  where r.tenant_id = p_tenant_id
    and r.role_key = p_role_key;

  if not found or v_is_protected then
    return false;
  end if;

  -- Every single permission held by target role must be grantable by actor.
  return not exists (
    select 1
    from public.iam_role_permissions rp
    where rp.role_id = v_role_id
      and not (select private.actor_can_grant_permission(p_tenant_id, rp.permission_key))
  );
end;
$$;

revoke all on function private.role_within_actor_authority(uuid, text) from public, anon;
grant execute on function private.role_within_actor_authority(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. P1-1 Fix: Harden iam_roles & iam_role_permissions RLS Policies
-- ---------------------------------------------------------------------------
drop policy if exists "iam_roles_insert" on public.iam_roles;
create policy "iam_roles_insert"
  on public.iam_roles
  for insert
  to authenticated
  with check (
    (
      (select private.is_tenant_owner(tenant_id))
      and (
        role_key = 'owner'
        or (not is_protected)
      )
    )
    or (
      (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
      and not is_protected
      and not is_system
      and role_key <> 'owner'
    )
  );

drop policy if exists "iam_roles_update" on public.iam_roles;
create policy "iam_roles_update"
  on public.iam_roles
  for update
  to authenticated
  using (
    (
      (select private.is_tenant_owner(tenant_id))
      and not is_protected
      and role_key <> 'owner'
    )
    or (
      (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
      and not is_protected
      and not is_system
      and role_key <> 'owner'
    )
  )
  with check (
    (
      (select private.is_tenant_owner(tenant_id))
      and not is_protected
      and role_key <> 'owner'
    )
    or (
      (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
      and not is_protected
      and not is_system
      and role_key <> 'owner'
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
    and role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
    )
  );

drop policy if exists "iam_role_permissions_insert" on public.iam_role_permissions;
create policy "iam_role_permissions_insert"
  on public.iam_role_permissions
  for insert
  to authenticated
  with check (
    (
      (select private.is_tenant_owner(tenant_id))
      and (
        -- Owner may seed initial '*' on their own protected owner role row
        -- and manage permissions on all non-protected tenant roles.
        exists (
          select 1 from public.iam_roles r
          where r.id = role_id
            and r.tenant_id = iam_role_permissions.tenant_id
            and (
              not r.is_protected
              or (r.role_key = 'owner' and permission_key = '*')
            )
        )
      )
    )
    or (
      (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
      and (select private.is_iam_role_editable_by_admin(tenant_id, role_id))
      and (select private.actor_can_grant_permission(tenant_id, permission_key))
    )
  );

drop policy if exists "iam_role_permissions_delete" on public.iam_role_permissions;
create policy "iam_role_permissions_delete"
  on public.iam_role_permissions
  for delete
  to authenticated
  using (
    (
      (select private.is_tenant_owner(tenant_id))
      and not (select private.is_iam_role_protected(tenant_id, role_id))
    )
    or (
      (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
      and (select private.is_iam_role_editable_by_admin(tenant_id, role_id))
    )
  );

-- ---------------------------------------------------------------------------
-- 3. P1-2 Fix: Block 'owner' Invitations & Out-of-Authority Role Invitations
-- ---------------------------------------------------------------------------
drop policy if exists "tenant_invitations_insert" on public.tenant_invitations;
create policy "tenant_invitations_insert"
  on public.tenant_invitations
  for insert
  to authenticated
  with check (
    role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (
        (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
        and (select private.role_within_actor_authority(tenant_id, role_key))
      )
    )
  );

drop policy if exists "tenant_invitations_update" on public.tenant_invitations;
create policy "tenant_invitations_update"
  on public.tenant_invitations
  for update
  to authenticated
  using (
    role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (
        (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
        and (select private.role_within_actor_authority(tenant_id, role_key))
      )
    )
  )
  with check (
    role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (
        (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
        and (select private.role_within_actor_authority(tenant_id, role_key))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. P1-3 Fix: Delegated Admin Member Updates (Owner Always Protected)
-- ---------------------------------------------------------------------------
drop policy if exists "tenant_members_update_owner" on public.tenant_members;
drop policy if exists "tenant_members_update_owner_or_admin" on public.tenant_members;
create policy "tenant_members_update_owner_or_admin"
  on public.tenant_members
  for update
  to authenticated
  using (
    not (select private.is_tenant_owner_user(tenant_id, user_id))
    and role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (
        (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
        and (select private.role_within_actor_authority(tenant_id, role_key))
      )
    )
  )
  with check (
    not (select private.is_tenant_owner_user(tenant_id, user_id))
    and role_key <> 'owner'
    and (
      (select private.is_tenant_owner(tenant_id))
      or (
        (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
        and (select private.role_within_actor_authority(tenant_id, role_key))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. P1-4 Fix: Tamper-Proof Append-Only IAM Access Logs
-- ---------------------------------------------------------------------------
revoke update, delete on public.iam_access_logs from anon, authenticated;

drop policy if exists "iam_access_logs_insert" on public.iam_access_logs;
create policy "iam_access_logs_insert"
  on public.iam_access_logs
  for insert
  to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.has_iam_permission(tenant_id, 'settings.users.invite'))
      or (select private.has_iam_permission(tenant_id, 'settings.roles.manage'))
    )
  );

-- ---------------------------------------------------------------------------
-- 6. P2-1 Fix: Enforce ErpConfig Module Enablement for Relational IAM Roles Too
-- ---------------------------------------------------------------------------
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

  -- Suspended tenants block all writes/approvals; owners retain read-only recovery.
  if v_status = 'suspended' and p_action <> 'read' then
    return false;
  end if;

  -- Actual tenant owner always retains full privileges.
  if v_owner_id = v_uid then
    return true;
  end if;

  -- Non-owners must hold an active membership.
  select tm.role_key
    into v_role_key
  from public.tenant_members tm
  where tm.tenant_id = p_tenant_id
    and tm.user_id = v_uid
    and tm.status = 'active';

  if not found then
    return false;
  end if;

  -- Fetch approved ERP blueprint config once for module enablement & fallback checks.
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

  -- Enforce enabled ERP modules uniformly for BOTH relational IAM roles and ErpConfig roles.
  -- 'custom' and control-plane 'settings' bypass optional module toggle checks.
  v_has_module := exists (
    select 1
    from jsonb_array_elements_text(coalesce(v_config -> 'modules', '[]'::jsonb)) m
    where m = p_module
       or (p_module = 'warehouses' and m = 'inventory')
  );

  if not v_has_module and p_module not in ('custom', 'settings') then
    return false;
  end if;

  -- 1. Check relational IAM role assignments first.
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

  -- 2. Backward-compatible fallback: legacy ErpConfig JSON roles.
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
