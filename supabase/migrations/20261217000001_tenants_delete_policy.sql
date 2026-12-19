-- Allow workspace owners to permanently delete their own ERP tenant
drop policy if exists "tenants_delete_owner" on public.tenants;
create policy "tenants_delete_owner"
  on public.tenants
  for delete
  to authenticated
  using (owner_user_id = (select auth.uid()));
