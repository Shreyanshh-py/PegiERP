-- P2-2: Session Revocation Tracking & Auth Session Terminator (service_role only)
-- P2-3: Department & Warehouse Row-Level Scoping Helpers + Warehouse RLS Enforcement
-- HR Fix: Grant projects.records.read to hr_manager so HR can invite/manage employee accounts

-- ---------------------------------------------------------------------------
-- 1. P2-2: Per-membership revocation watermark + global session terminator RPC
-- ---------------------------------------------------------------------------
alter table public.tenant_members
  add column if not exists session_revoked_before timestamptz;

create or replace function public.revoke_user_auth_sessions(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revoked_tokens integer := 0;
  v_deleted_sessions integer := 0;
begin
  if p_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'User ID required.');
  end if;

  begin
    update auth.refresh_tokens
       set revoked = true
     where user_id = p_user_id::text
       and not coalesce(revoked, false);
    get diagnostics v_revoked_tokens = row_count;

    delete from auth.sessions
     where user_id = p_user_id;
    get diagnostics v_deleted_sessions = row_count;
  exception when insufficient_privilege then
    return jsonb_build_object(
      'ok', false,
      'reason', 'insufficient_privilege_on_auth_schema'
    );
  end;

  return jsonb_build_object(
    'ok', true,
    'revokedRefreshTokens', v_revoked_tokens,
    'deletedSessions', v_deleted_sessions
  );
end;
$$;

revoke all on function public.revoke_user_auth_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_auth_sessions(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. P2-3: Department & Warehouse Scope Helper Functions
-- ---------------------------------------------------------------------------
create or replace function private.member_department_scope(p_tenant_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select private.is_tenant_owner(p_tenant_id)) then ''
    else coalesce((
      select nullif(trim(tm.department), '')
      from public.tenant_members tm
      where tm.tenant_id = p_tenant_id
        and tm.user_id = (select auth.uid())
        and tm.status = 'active'
      limit 1
    ), '')
  end;
$$;

revoke all on function private.member_department_scope(uuid) from public, anon;
grant execute on function private.member_department_scope(uuid) to authenticated;

create or replace function private.member_warehouse_scope(p_tenant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select private.is_tenant_owner(p_tenant_id)) then null::uuid
    else (
      select tm.warehouse_id
      from public.tenant_members tm
      where tm.tenant_id = p_tenant_id
        and tm.user_id = (select auth.uid())
        and tm.status = 'active'
      limit 1
    )
  end;
$$;

revoke all on function private.member_warehouse_scope(uuid) from public, anon;
grant execute on function private.member_warehouse_scope(uuid) to authenticated;

-- Enforce warehouse scoping on public.warehouses & public.warehouse_stock
drop policy if exists "warehouses_select_rbac" on public.warehouses;
create policy "warehouses_select_rbac" on public.warehouses
  for select to authenticated
  using (
    (
      (select private.has_tenant_permission(tenant_id, 'warehouses', 'read'))
      or (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
    )
    and (
      (select private.member_warehouse_scope(tenant_id)) is null
      or id = (select private.member_warehouse_scope(tenant_id))
    )
  );

drop policy if exists "warehouse_stock_select_rbac" on public.warehouse_stock;
create policy "warehouse_stock_select_rbac" on public.warehouse_stock
  for select to authenticated
  using (
    (
      (select private.has_tenant_permission(tenant_id, 'warehouses', 'read'))
      or (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
      or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    )
    and (
      (select private.member_warehouse_scope(tenant_id)) is null
      or warehouse_id = (select private.member_warehouse_scope(tenant_id))
    )
  );

drop policy if exists "warehouse_stock_insert_rbac" on public.warehouse_stock;
create policy "warehouse_stock_insert_rbac" on public.warehouse_stock
  for insert to authenticated
  with check (
    (
      (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
      or (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    )
    and (
      (select private.member_warehouse_scope(tenant_id)) is null
      or warehouse_id = (select private.member_warehouse_scope(tenant_id))
    )
  );

drop policy if exists "warehouse_stock_update_rbac" on public.warehouse_stock;
create policy "warehouse_stock_update_rbac" on public.warehouse_stock
  for update to authenticated
  using (
    (
      (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
      or (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
      or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    )
    and (
      (select private.member_warehouse_scope(tenant_id)) is null
      or warehouse_id = (select private.member_warehouse_scope(tenant_id))
    )
  )
  with check (
    (
      (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
      or (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
      or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    )
    and (
      (select private.member_warehouse_scope(tenant_id)) is null
      or warehouse_id = (select private.member_warehouse_scope(tenant_id))
    )
  );

-- ---------------------------------------------------------------------------
-- 3. HR Manager Fix: Allow hr_manager to invite/manage default 'employee' role
-- ---------------------------------------------------------------------------
insert into public.iam_role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, 'projects.records.read'
from public.iam_roles r
where r.role_key = 'hr_manager'
on conflict (role_id, permission_key) do nothing;
