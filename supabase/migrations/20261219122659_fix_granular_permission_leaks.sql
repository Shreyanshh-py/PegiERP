-- Fix Granular Permission Leaks inside private.has_tenant_permission
-- 1. employees.attendance.manage MUST NOT imply employees:write (creating/editing/deleting employees)
-- 2. inventory.stock.transfer MUST NOT imply inventory:write (creating/editing/deleting products)
-- 3. *.read MUST NOT imply *:export (viewers must not export CSVs without explicit *.export)
-- Preserves full owner privileges and legacy ErpConfig.roles fallback.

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

  if not v_has_module and p_module not in ('custom', 'settings') then
    return false;
  end if;

  -- 1. Relational IAM role check (strict verb mapping)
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
            and split_part(rp.permission_key, '.', 3) = 'export'
          )
          or (
            p_action = 'approve'
            and split_part(rp.permission_key, '.', 1) = p_module
            and split_part(rp.permission_key, '.', 3) in ('approve', 'post', 'process')
          )
          or (
            p_action = 'write'
            and (
              (
                p_module = 'employees'
                and rp.permission_key in (
                  'employees.records.create',
                  'employees.records.update',
                  'employees.records.delete',
                  'employees.records.*'
                )
              )
              or (
                p_module = 'inventory'
                and rp.permission_key in (
                  'inventory.products.create',
                  'inventory.products.update',
                  'inventory.products.delete',
                  'inventory.stock.adjust',
                  'inventory.products.*'
                )
              )
              or (
                p_module not in ('employees', 'inventory')
                and split_part(rp.permission_key, '.', 1) = p_module
                and split_part(rp.permission_key, '.', 3) in ('create', 'update', 'manage', 'adjust', 'delete', 'cancel')
              )
            )
          )
        )
    );
  end if;

  -- 2. Backward-compatible fallback: legacy ErpConfig JSON roles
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
