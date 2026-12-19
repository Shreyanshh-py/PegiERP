-- Split FOR ALL policies into explicit INSERT / UPDATE / DELETE policies to eliminate
-- duplicate permissive SELECT policy evaluations on Phase 2 accounting tables.

-- 1. tax_rates
drop policy if exists "tax_rates_write_rbac" on public.tax_rates;
create policy "tax_rates_insert_rbac" on public.tax_rates
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "tax_rates_update_rbac" on public.tax_rates
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)))
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "tax_rates_delete_rbac" on public.tax_rates
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));

-- 2. fiscal_years
drop policy if exists "fiscal_years_write_rbac" on public.fiscal_years;
create policy "fiscal_years_insert_rbac" on public.fiscal_years
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "fiscal_years_update_rbac" on public.fiscal_years
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)))
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "fiscal_years_delete_rbac" on public.fiscal_years
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));

-- 3. fiscal_periods
drop policy if exists "fiscal_periods_write_rbac" on public.fiscal_periods;
create policy "fiscal_periods_insert_rbac" on public.fiscal_periods
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "fiscal_periods_update_rbac" on public.fiscal_periods
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)))
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "fiscal_periods_delete_rbac" on public.fiscal_periods
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));

-- 4. bank_accounts
drop policy if exists "bank_accounts_write_rbac" on public.bank_accounts;
create policy "bank_accounts_insert_rbac" on public.bank_accounts
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "bank_accounts_update_rbac" on public.bank_accounts
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)))
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "bank_accounts_delete_rbac" on public.bank_accounts
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));

-- 5. bank_statement_lines
drop policy if exists "bank_stmt_write_rbac" on public.bank_statement_lines;
create policy "bank_stmt_insert_rbac" on public.bank_statement_lines
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "bank_stmt_update_rbac" on public.bank_statement_lines
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)))
  with check ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
create policy "bank_stmt_delete_rbac" on public.bank_statement_lines
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'accounting', 'write')) or (select private.is_tenant_owner(tenant_id)));
