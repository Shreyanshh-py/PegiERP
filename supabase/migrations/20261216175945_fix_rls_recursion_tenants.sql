-- Fix circular RLS recursion between public.tenants and public.tenant_members
-- (which also caused Storage 42P17 errors when policies queried public.tenants).

grant usage on schema private to authenticated;

create or replace function private.is_tenant_owner(p_tenant_id uuid)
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
      and t.owner_user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_tenant_owner(uuid) from public, anon;
grant execute on function private.is_tenant_owner(uuid) to authenticated;

create or replace function private.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id = (select auth.uid())
      and tm.status = 'active'
  );
$$;

revoke all on function private.is_tenant_member(uuid) from public, anon;
grant execute on function private.is_tenant_member(uuid) to authenticated;

-- Rebuild tenants policies without querying tenant_members under RLS
drop policy if exists "tenants_select_member_or_owner" on public.tenants;
create policy "tenants_select_member_or_owner"
  on public.tenants
  for select
  to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (select private.is_tenant_member(id))
  );

-- Rebuild tenant_members policies without querying tenants under RLS
drop policy if exists "tenant_members_select_self_or_owner" on public.tenant_members;
create policy "tenant_members_select_self_or_owner"
  on public.tenant_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_tenant_owner(tenant_id))
  );

drop policy if exists "tenant_members_insert_owner" on public.tenant_members;
create policy "tenant_members_insert_owner"
  on public.tenant_members
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_members_update_owner" on public.tenant_members;
create policy "tenant_members_update_owner"
  on public.tenant_members
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "tenant_members_delete_owner" on public.tenant_members;
create policy "tenant_members_delete_owner"
  on public.tenant_members
  for delete
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

-- Rebuild erp_configs, onboarding_imports, and audit_logs policies to use private helpers
drop policy if exists "erp_configs_select_member" on public.erp_configs;
create policy "erp_configs_select_member"
  on public.erp_configs
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

drop policy if exists "erp_configs_insert_owner" on public.erp_configs;
create policy "erp_configs_insert_owner"
  on public.erp_configs
  for insert
  to authenticated
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "erp_configs_update_owner" on public.erp_configs;
create policy "erp_configs_update_owner"
  on public.erp_configs
  for update
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "onboarding_imports_select_owner_or_member" on public.onboarding_imports;
create policy "onboarding_imports_select_owner_or_member"
  on public.onboarding_imports
  for select
  to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

drop policy if exists "onboarding_imports_insert_owner" on public.onboarding_imports;
create policy "onboarding_imports_insert_owner"
  on public.onboarding_imports
  for insert
  to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and (select private.is_tenant_owner(tenant_id))
  );

drop policy if exists "audit_logs_select_owner" on public.audit_logs;
create policy "audit_logs_select_owner"
  on public.audit_logs
  for select
  to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop policy if exists "audit_logs_insert_member" on public.audit_logs;
create policy "audit_logs_insert_member"
  on public.audit_logs
  for insert
  to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.is_tenant_member(tenant_id))
    )
  );

-- Rebuild storage.objects policies using private helpers + safe UUID regex check
drop policy if exists "tenant_assets_select_scoped" on storage.objects;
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
        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
        and (
          (select private.is_tenant_owner(((storage.foldername(name))[2])::uuid))
          or (select private.is_tenant_member(((storage.foldername(name))[2])::uuid))
        )
      )
    )
  );

drop policy if exists "tenant_assets_insert_scoped" on storage.objects;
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
        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
        and (select private.is_tenant_owner(((storage.foldername(name))[2])::uuid))
      )
    )
  );

drop policy if exists "tenant_assets_update_scoped" on storage.objects;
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
        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
        and (select private.is_tenant_owner(((storage.foldername(name))[2])::uuid))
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
        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
        and (select private.is_tenant_owner(((storage.foldername(name))[2])::uuid))
      )
    )
  );

drop policy if exists "tenant_assets_delete_scoped" on storage.objects;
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
        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
        and (select private.is_tenant_owner(((storage.foldername(name))[2])::uuid))
      )
    )
  );
