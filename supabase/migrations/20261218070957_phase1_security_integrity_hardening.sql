-- Phase 1 Security, RBAC, Distributed Rate Limiting & Transactional Integrity Hardening
-- All changes are additive/non-destructive and follow Supabase & PostgreSQL Best Practices:
-- 1. All RPCs run as `SECURITY INVOKER` (except `private` helpers and service-role-only rate limiter).
-- 2. All functions pin `set search_path = ''`.
-- 3. `private.api_rate_limits` is never exposed to PostgREST; `consume_api_rate_limit` is callable ONLY by `service_role`.
-- 4. Single active approved config enforced per tenant via partial unique index.

-- ---------------------------------------------------------------------------
-- 1. Idempotency columns & unique constraints
-- ---------------------------------------------------------------------------
alter table public.sales_orders
  add column if not exists idempotency_key text;

create unique index if not exists sales_orders_tenant_idempotency_idx
  on public.sales_orders (tenant_id, idempotency_key)
  where idempotency_key is not null;

alter table public.purchase_orders
  add column if not exists idempotency_key text;

create unique index if not exists purchase_orders_tenant_idempotency_idx
  on public.purchase_orders (tenant_id, idempotency_key)
  where idempotency_key is not null;

-- Clean up any accidental duplicate approved configs (keeping highest version) before adding constraint
with ranked_approved as (
  select
    id,
    row_number() over (partition by tenant_id order by version desc, created_at desc) as rn
  from public.erp_configs
  where status = 'approved'
)
update public.erp_configs ec
   set status = 'archived'
  from ranked_approved ra
 where ec.id = ra.id
   and ra.rn > 1;

create unique index if not exists erp_configs_one_approved_per_tenant_idx
  on public.erp_configs (tenant_id)
  where status = 'approved';

-- ---------------------------------------------------------------------------
-- 2. Distributed Rate Limiting (private storage + service_role-only RPC)
-- ---------------------------------------------------------------------------
create table if not exists private.api_rate_limits (
  bucket text not null,
  identifier text not null,
  window_started_at timestamptz not null,
  request_count integer not null default 1 check (request_count >= 1),
  primary key (bucket, identifier)
);

create or replace function public.consume_api_rate_limit(
  p_bucket text,
  p_identifier text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
  v_existing private.api_rate_limits%rowtype;
  v_retry_after integer;
begin
  insert into private.api_rate_limits (bucket, identifier, window_started_at, request_count)
  values (p_bucket, left(p_identifier, 128), v_now, 1)
  on conflict (bucket, identifier) do update
    set
      window_started_at = case
        when private.api_rate_limits.window_started_at + v_window <= v_now then v_now
        else private.api_rate_limits.window_started_at
      end,
      request_count = case
        when private.api_rate_limits.window_started_at + v_window <= v_now then 1
        else private.api_rate_limits.request_count + 1
      end
  returning * into v_existing;

  if v_existing.request_count > p_limit then
    v_retry_after := greatest(
      1,
      ceil(extract(epoch from ((v_existing.window_started_at + v_window) - v_now)))::integer
    );
    return jsonb_build_object(
      'allowed', false,
      'limit', p_limit,
      'remaining', 0,
      'retry_after_seconds', v_retry_after
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'limit', p_limit,
    'remaining', greatest(0, p_limit - v_existing.request_count),
    'retry_after_seconds', 0
  );
end;
$$;

revoke all on function public.consume_api_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Database-Level RBAC & Tenant Status Enforcement Helper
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

  -- Check if module is enabled (allow warehouses under inventory if warehouses isn't explicitly enabled)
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

  -- Explicit module permissions
  if (p_module || ':*') = any(v_perms) or (p_module || ':' || p_action) = any(v_perms) then
    return true;
  end if;

  -- Implied read access if user can write, approve, or export on the same module
  if p_action = 'read' and (
    (p_module || ':write') = any(v_perms)
    or (p_module || ':approve') = any(v_perms)
    or (p_module || ':export') = any(v_perms)
  ) then
    return true;
  end if;

  -- Legacy warehouse compatibility when warehouses is not split out as an explicit module
  if p_module = 'warehouses' and not exists (
    select 1
    from jsonb_array_elements_text(coalesce(v_config -> 'modules', '[]'::jsonb)) m
    where m = 'warehouses'
  ) then
    if 'inventory:*' = any(v_perms) or ('inventory:' || p_action) = any(v_perms) then
      return true;
    end if;
    if p_action = 'read' and ('inventory:write' = any(v_perms) or 'inventory:approve' = any(v_perms)) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function private.has_tenant_permission(uuid, text, text) from public, anon;
grant execute on function private.has_tenant_permission(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Tighten RLS Policies on Operational Tables to Enforce Role Permissions
-- ---------------------------------------------------------------------------

-- Warehouses
drop policy if exists "warehouses_select_tenant" on public.warehouses;
drop policy if exists "warehouses_insert_tenant" on public.warehouses;
drop policy if exists "warehouses_update_tenant" on public.warehouses;
drop policy if exists "warehouses_delete_tenant" on public.warehouses;

create policy "warehouses_select_rbac" on public.warehouses
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'warehouses', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
  );

create policy "warehouses_insert_rbac" on public.warehouses
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'warehouses', 'write')));

create policy "warehouses_update_rbac" on public.warehouses
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'warehouses', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'warehouses', 'write')));

create policy "warehouses_delete_rbac" on public.warehouses
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'warehouses', 'write')));

-- Products
drop policy if exists "products_select_tenant" on public.products;
drop policy if exists "products_insert_tenant" on public.products;
drop policy if exists "products_update_tenant" on public.products;
drop policy if exists "products_delete_tenant" on public.products;

create policy "products_select_rbac" on public.products
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "products_insert_rbac" on public.products
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')));

create policy "products_update_rbac" on public.products
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  );

create policy "products_delete_rbac" on public.products
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')));

-- Stock Movements (append-only)
drop policy if exists "stock_movements_select_tenant" on public.stock_movements;
drop policy if exists "stock_movements_insert_tenant" on public.stock_movements;

create policy "stock_movements_select_rbac" on public.stock_movements
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "stock_movements_insert_rbac" on public.stock_movements
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  );

-- Employees & Attendance (HR restricted)
drop policy if exists "employees_select_tenant" on public.employees;
drop policy if exists "employees_insert_tenant" on public.employees;
drop policy if exists "employees_update_tenant" on public.employees;
drop policy if exists "employees_delete_tenant" on public.employees;

create policy "employees_select_rbac" on public.employees
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'employees', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "employees_insert_rbac" on public.employees
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));

create policy "employees_update_rbac" on public.employees
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));

create policy "employees_delete_rbac" on public.employees
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));

drop policy if exists "employee_attendance_select_tenant" on public.employee_attendance;
drop policy if exists "employee_attendance_insert_tenant" on public.employee_attendance;
drop policy if exists "employee_attendance_update_tenant" on public.employee_attendance;

create policy "employee_attendance_select_rbac" on public.employee_attendance
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'read')));

create policy "employee_attendance_insert_rbac" on public.employee_attendance
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));

create policy "employee_attendance_update_rbac" on public.employee_attendance
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));

-- Customers
drop policy if exists "customers_select_tenant" on public.customers;
drop policy if exists "customers_insert_tenant" on public.customers;
drop policy if exists "customers_update_tenant" on public.customers;
drop policy if exists "customers_delete_tenant" on public.customers;

create policy "customers_select_rbac" on public.customers
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'customers', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "customers_insert_rbac" on public.customers
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'customers', 'write')));

create policy "customers_update_rbac" on public.customers
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'customers', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'customers', 'write')));

create policy "customers_delete_rbac" on public.customers
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'customers', 'write')));

-- Suppliers
drop policy if exists "suppliers_select_tenant" on public.suppliers;
drop policy if exists "suppliers_insert_tenant" on public.suppliers;
drop policy if exists "suppliers_update_tenant" on public.suppliers;
drop policy if exists "suppliers_delete_tenant" on public.suppliers;

create policy "suppliers_select_rbac" on public.suppliers
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'purchases', 'read')));

create policy "suppliers_insert_rbac" on public.suppliers
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')));

create policy "suppliers_update_rbac" on public.suppliers
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')));

create policy "suppliers_delete_rbac" on public.suppliers
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')));

-- Sales Orders
drop policy if exists "sales_orders_select_tenant" on public.sales_orders;
drop policy if exists "sales_orders_insert_tenant" on public.sales_orders;
drop policy if exists "sales_orders_update_tenant" on public.sales_orders;
drop policy if exists "sales_orders_delete_tenant" on public.sales_orders;

create policy "sales_orders_select_rbac" on public.sales_orders
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'customers', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "sales_orders_insert_rbac" on public.sales_orders
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'sales', 'write')));

create policy "sales_orders_update_rbac" on public.sales_orders
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
  );

create policy "sales_orders_delete_rbac" on public.sales_orders
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'sales', 'approve')));

-- Purchase Orders
drop policy if exists "purchase_orders_select_tenant" on public.purchase_orders;
drop policy if exists "purchase_orders_insert_tenant" on public.purchase_orders;
drop policy if exists "purchase_orders_update_tenant" on public.purchase_orders;
drop policy if exists "purchase_orders_delete_tenant" on public.purchase_orders;

create policy "purchase_orders_select_rbac" on public.purchase_orders
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "purchase_orders_insert_rbac" on public.purchase_orders
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')));

create policy "purchase_orders_update_rbac" on public.purchase_orders
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  );

create policy "purchase_orders_delete_rbac" on public.purchase_orders
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'purchases', 'approve')));

-- Workflow Notifications
drop policy if exists "workflow_notifications_select_tenant" on public.workflow_notifications;
drop policy if exists "workflow_notifications_insert_tenant" on public.workflow_notifications;
drop policy if exists "workflow_notifications_update_tenant" on public.workflow_notifications;

create policy "workflow_notifications_select_rbac" on public.workflow_notifications
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'dashboard', 'read')));

create policy "workflow_notifications_insert_rbac" on public.workflow_notifications
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

create policy "workflow_notifications_update_rbac" on public.workflow_notifications
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'dashboard', 'read')))
  with check ((select private.has_tenant_permission(tenant_id, 'dashboard', 'read')));

-- Custom Entity Records
drop policy if exists "custom_entity_records_select_tenant" on public.custom_entity_records;
drop policy if exists "custom_entity_records_insert_tenant" on public.custom_entity_records;
drop policy if exists "custom_entity_records_update_tenant" on public.custom_entity_records;
drop policy if exists "custom_entity_records_delete_tenant" on public.custom_entity_records;

create policy "custom_entity_records_select_rbac" on public.custom_entity_records
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'read'))
  );

create policy "custom_entity_records_insert_rbac" on public.custom_entity_records
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'write'))
  );

create policy "custom_entity_records_update_rbac" on public.custom_entity_records
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'write'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'write'))
  );

create policy "custom_entity_records_delete_rbac" on public.custom_entity_records
  for delete to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'dashboard', 'write'))
  );

-- ---------------------------------------------------------------------------
-- 5. Transactional RPC Upgrades & Atomic Provisioning / Config Promotion
-- ---------------------------------------------------------------------------

-- Enforce explicit approval permission inside approve_sales_invoice & receive_purchase_order
create or replace function public.receive_purchase_order(
  p_tenant_id uuid,
  p_po_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_po record;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_prev integer;
  v_next integer;
  v_warehouse_id uuid;
  v_updated_items integer := 0;
begin
  if not (select private.has_tenant_permission(p_tenant_id, 'purchases', 'approve')) then
    raise exception 'Permission denied: purchases:approve required';
  end if;

  select * into v_po
  from public.purchase_orders
  where id = p_po_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Purchase order not found';
  end if;

  if v_po.status = 'received' then
    raise exception 'Purchase order % is already received', v_po.po_number;
  end if;

  if v_po.status = 'cancelled' then
    raise exception 'Cancelled purchase orders cannot be received';
  end if;

  for v_item in select * from jsonb_array_elements(v_po.items)
  loop
    if (v_item ->> 'product_id') ~* '^[0-9a-f-]{36}$' then
      v_product_id := (v_item ->> 'product_id')::uuid;
      v_qty := greatest(coalesce((v_item ->> 'qty')::integer, 0), 0);

      if v_qty > 0 then
        select stock_quantity, warehouse_id into v_prev, v_warehouse_id
        from public.products
        where id = v_product_id and tenant_id = p_tenant_id
        for update;

        if found then
          v_next := v_prev + v_qty;
          update public.products
            set stock_quantity = v_next
          where id = v_product_id and tenant_id = p_tenant_id;

          insert into public.stock_movements (
            tenant_id, product_id, warehouse_id, movement_type,
            quantity, previous_stock, new_stock, reference_type, reference_id, notes, created_by
          )
          values (
            p_tenant_id, v_product_id, v_warehouse_id, 'in',
            v_qty, v_prev, v_next, 'purchase_order', v_po.po_number,
            'Goods received from ' || v_po.supplier_name, (select auth.uid())
          );

          v_updated_items := v_updated_items + 1;
        end if;
      end if;
    end if;
  end loop;

  update public.purchase_orders
    set status = 'received',
        received_at = now()
  where id = p_po_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'po_id', p_po_id,
    'po_number', v_po.po_number,
    'status', 'received',
    'stock_items_updated', v_updated_items
  );
end;
$$;

create or replace function public.approve_sales_invoice(
  p_tenant_id uuid,
  p_order_id uuid,
  p_deduct_stock boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order record;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_prev integer;
  v_next integer;
  v_warehouse_id uuid;
  v_reorder integer;
  v_prod_name text;
  v_invoice_num text;
  v_low_stock jsonb := '[]'::jsonb;
begin
  if not (select private.has_tenant_permission(p_tenant_id, 'sales', 'approve')) then
    raise exception 'Permission denied: sales:approve required';
  end if;

  select * into v_order
  from public.sales_orders
  where id = p_order_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Sales order not found';
  end if;

  if v_order.status in ('invoiced', 'paid') then
    return jsonb_build_object(
      'order_id', p_order_id,
      'order_number', v_order.order_number,
      'invoice_number', v_order.invoice_number,
      'status', v_order.status,
      'already_invoiced', true,
      'low_stock_alerts', '[]'::jsonb
    );
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Cancelled orders cannot be invoiced';
  end if;

  if p_deduct_stock then
    for v_item in select * from jsonb_array_elements(v_order.items)
    loop
      if (v_item ->> 'product_id') ~* '^[0-9a-f-]{36}$' then
        v_product_id := (v_item ->> 'product_id')::uuid;
        v_qty := greatest(coalesce((v_item ->> 'qty')::integer, 0), 0);

        if v_qty > 0 then
          select stock_quantity, warehouse_id, reorder_level, name
            into v_prev, v_warehouse_id, v_reorder, v_prod_name
          from public.products
          where id = v_product_id and tenant_id = p_tenant_id
          for update;

          if found then
            if v_prev < v_qty then
              raise exception 'Insufficient stock for % (available %, ordered %)', v_prod_name, v_prev, v_qty;
            end if;

            v_next := v_prev - v_qty;
            update public.products
              set stock_quantity = v_next
            where id = p_product_id and tenant_id = p_tenant_id;

            insert into public.stock_movements (
              tenant_id, product_id, warehouse_id, movement_type,
              quantity, previous_stock, new_stock, reference_type, reference_id, notes, created_by
            )
            values (
              p_tenant_id, v_product_id, v_warehouse_id, 'out',
              v_qty, v_prev, v_next, 'sales_order', v_order.order_number,
              'Sold to ' || v_order.customer_name, (select auth.uid())
            );

            if v_next <= v_reorder then
              v_low_stock := v_low_stock || jsonb_build_object(
                'product_id', v_product_id,
                'name', v_prod_name,
                'stock_quantity', v_next,
                'reorder_level', v_reorder
              );
            end if;
          end if;
        end if;
      end if;
    end loop;
  end if;

  v_invoice_num := coalesce(
    v_order.invoice_number,
    'INV-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6))
  );

  update public.sales_orders
    set status = 'invoiced',
        invoice_number = v_invoice_num
  where id = p_order_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'invoice_number', v_invoice_num,
    'status', 'invoiced',
    'already_invoiced', false,
    'low_stock_alerts', v_low_stock
  );
end;
$$;

-- Safe cancellation of a sales order with automatic stock reversal if invoiced
create or replace function public.cancel_sales_order(
  p_tenant_id uuid,
  p_order_id uuid,
  p_restore_stock boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order record;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_prev integer;
  v_next integer;
  v_warehouse_id uuid;
  v_restored integer := 0;
begin
  if not (select private.has_tenant_permission(p_tenant_id, 'sales', 'write')) then
    raise exception 'Permission denied: sales:write required';
  end if;

  select * into v_order
  from public.sales_orders
  where id = p_order_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Sales order not found';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object(
      'order_id', p_order_id,
      'order_number', v_order.order_number,
      'status', 'cancelled',
      'restored_items', 0
    );
  end if;

  if v_order.status = 'paid' then
    raise exception 'Paid invoices cannot be cancelled directly; issue a credit note or refund instead.';
  end if;

  if v_order.status = 'invoiced' and p_restore_stock then
    for v_item in select * from jsonb_array_elements(v_order.items)
    loop
      if (v_item ->> 'product_id') ~* '^[0-9a-f-]{36}$' then
        v_product_id := (v_item ->> 'product_id')::uuid;
        v_qty := greatest(coalesce((v_item ->> 'qty')::integer, 0), 0);

        if v_qty > 0 then
          select stock_quantity, warehouse_id into v_prev, v_warehouse_id
          from public.products
          where id = v_product_id and tenant_id = p_tenant_id
          for update;

          if found then
            v_next := v_prev + v_qty;
            update public.products
              set stock_quantity = v_next
            where id = v_product_id and tenant_id = p_tenant_id;

            insert into public.stock_movements (
              tenant_id, product_id, warehouse_id, movement_type,
              quantity, previous_stock, new_stock, reference_type, reference_id, notes, created_by
            )
            values (
              p_tenant_id, v_product_id, v_warehouse_id, 'in',
              v_qty, v_prev, v_next, 'sales_cancellation', v_order.order_number,
              'Restored stock on order cancellation', (select auth.uid())
            );
            v_restored := v_restored + 1;
          end if;
        end if;
      end if;
    end loop;
  end if;

  update public.sales_orders
    set status = 'cancelled'
  where id = p_order_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'status', 'cancelled',
    'restored_items', v_restored
  );
end;
$$;

-- Atomic workspace provisioning RPC (replaces 5 non-transactional client inserts)
create or replace function public.provision_tenant_workspace(
  p_name text,
  p_slug text,
  p_industry text,
  p_description text,
  p_company_size text,
  p_employee_count integer,
  p_branch_count integer,
  p_departments text[],
  p_currency text,
  p_logo_url text,
  p_brand_primary text,
  p_brand_secondary text,
  p_config jsonb,
  p_ai_provider text,
  p_ai_model text,
  p_imports jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tenant_id uuid;
  v_slug text := p_slug;
  v_final_config jsonb;
  v_imp jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Ensure unique slug atomically with collision suffix if taken
  if exists (select 1 from public.tenants t where t.slug = v_slug) then
    v_slug := left(v_slug, 38) || '-' || lpad((floor(random() * 9000 + 1000))::integer::text, 4, '0');
  end if;

  v_final_config := jsonb_set(p_config, '{business,slug}', to_jsonb(v_slug), true);

  insert into public.tenants (
    owner_user_id, name, slug, industry, description, company_size,
    employee_count, branch_count, departments, currency, logo_url,
    brand_primary, brand_secondary, plan_tier, status
  )
  values (
    v_uid, p_name, v_slug, p_industry, coalesce(p_description, ''), coalesce(p_company_size, '1-10'),
    greatest(coalesce(p_employee_count, 1), 1), greatest(coalesce(p_branch_count, 1), 1),
    coalesce(p_departments, '{}'::text[]), coalesce(p_currency, 'INR'), p_logo_url,
    coalesce(p_brand_primary, '#202124'), coalesce(p_brand_secondary, '#F9AB00'),
    'trial', 'active'
  )
  returning id into v_tenant_id;

  insert into public.tenant_members (tenant_id, user_id, role_key, status)
  values (v_tenant_id, v_uid, 'owner', 'active');

  insert into public.erp_configs (
    tenant_id, version, status, schema_version, config,
    ai_provider, ai_model, created_by, approved_by, approved_at
  )
  values (
    v_tenant_id, 1, 'approved', coalesce(v_final_config ->> 'schemaVersion', '1.0'),
    v_final_config, p_ai_provider, p_ai_model, v_uid, v_uid, now()
  );

  -- Create default main warehouse/godown if inventory or warehouses enabled
  if exists (
    select 1
    from jsonb_array_elements_text(coalesce(v_final_config -> 'modules', '[]'::jsonb)) m
    where m in ('inventory', 'warehouses')
  ) then
    insert into public.warehouses (tenant_id, name, code, location, is_default, is_active)
    values (v_tenant_id, 'Main Warehouse', 'MAIN-01', 'Primary Location', true, true)
    on conflict (tenant_id, code) do nothing;
  end if;

  if jsonb_typeof(p_imports) = 'array' then
    for v_imp in select * from jsonb_array_elements(p_imports)
    loop
      insert into public.onboarding_imports (
        tenant_id, uploaded_by, entity_type, file_name, row_count, headers, sample_rows
      )
      values (
        v_tenant_id,
        v_uid,
        v_imp ->> 'entityType',
        coalesce(v_imp ->> 'fileName', 'import.csv'),
        greatest(coalesce((v_imp ->> 'rowCount')::integer, 0), 0),
        coalesce((select array_agg(h) from jsonb_array_elements_text(coalesce(v_imp -> 'headers', '[]'::jsonb)) h), '{}'::text[]),
        coalesce(v_imp -> 'sampleRows', '[]'::jsonb)
      );
    end loop;
  end if;

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (
    v_tenant_id, v_uid, 'tenant.provisioned', 'erp_config', v_slug,
    jsonb_build_object(
      'modules', coalesce(v_final_config -> 'modules', '[]'::jsonb),
      'provider', p_ai_provider,
      'model', p_ai_model
    )
  );

  return jsonb_build_object(
    'tenant_id', v_tenant_id,
    'slug', v_slug,
    'config', v_final_config
  );
end;
$$;

-- Atomic AI Configuration Promotion & Rollback RPC (prevents orphan zero-approved state)
create or replace function public.promote_erp_config_version(
  p_tenant_id uuid,
  p_mode text, -- 'approve_draft' | 'rollback'
  p_version integer,
  p_prompt_summary text default '',
  p_warehouse_additions jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tenant public.tenants%rowtype;
  v_source public.erp_configs%rowtype;
  v_max_version integer;
  v_approved_version integer;
  v_wh jsonb;
  v_wh_created integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_tenant
  from public.tenants
  where id = p_tenant_id
  for update;

  if not found or v_tenant.owner_user_id <> v_uid then
    raise exception 'Only the workspace owner can modify ERP configuration';
  end if;

  select coalesce(max(version), 1) into v_max_version
  from public.erp_configs
  where tenant_id = p_tenant_id;

  select * into v_source
  from public.erp_configs
  where tenant_id = p_tenant_id
    and version = p_version
  for update;

  if not found then
    raise exception 'Requested configuration version % not found', p_version;
  end if;

  if p_mode = 'approve_draft' then
    if v_source.status <> 'draft' then
      raise exception 'Version % is not a draft (status: %)', p_version, v_source.status;
    end if;

    update public.erp_configs
      set status = 'archived'
    where tenant_id = p_tenant_id
      and status = 'approved';

    update public.erp_configs
      set status = 'approved',
          approved_by = v_uid,
          approved_at = now()
    where tenant_id = p_tenant_id
      and version = p_version;

    v_approved_version := p_version;
  elsif p_mode = 'rollback' then
    v_approved_version := v_max_version + 1;

    update public.erp_configs
      set status = 'archived'
    where tenant_id = p_tenant_id
      and status = 'approved';

    insert into public.erp_configs (
      tenant_id, version, status, schema_version, config,
      ai_provider, ai_model, created_by, approved_by, approved_at
    )
    values (
      p_tenant_id, v_approved_version, 'approved', v_source.schema_version, v_source.config,
      v_source.ai_provider, v_source.ai_model, v_uid, v_uid, now()
    );
  else
    raise exception 'Unsupported mode: %', p_mode;
  end if;

  update public.tenants
    set departments = coalesce(
          (select array_agg(d) from jsonb_array_elements_text(coalesce(v_source.config -> 'business' -> 'departments', '[]'::jsonb)) d),
          departments
        ),
        branch_count = coalesce((v_source.config -> 'business' ->> 'branchCount')::integer, branch_count),
        currency = coalesce(v_source.config -> 'business' ->> 'currency', currency),
        brand_primary = coalesce(v_source.config -> 'branding' ->> 'primaryColor', brand_primary),
        brand_secondary = coalesce(v_source.config -> 'branding' ->> 'secondaryColor', brand_secondary)
  where id = p_tenant_id;

  if p_mode = 'approve_draft' and jsonb_typeof(p_warehouse_additions) = 'array' then
    for v_wh in select * from jsonb_array_elements(p_warehouse_additions)
    loop
      if coalesce(trim(v_wh ->> 'code'), '') <> '' then
        insert into public.warehouses (tenant_id, name, code, location)
        values (
          p_tenant_id,
          coalesce(nullif(trim(v_wh ->> 'name'), ''), trim(v_wh ->> 'code')),
          upper(trim(v_wh ->> 'code')),
          coalesce(v_wh ->> 'location', '')
        )
        on conflict (tenant_id, code) do nothing;

        if found then
          v_wh_created := v_wh_created + 1;
        end if;
      end if;
    end loop;
  end if;

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (
    p_tenant_id,
    v_uid,
    case when p_mode = 'rollback' then 'erp_config.rolled_back' else 'erp_config.ai_customized' end,
    'erp_config',
    v_approved_version::text,
    case
      when p_mode = 'rollback' then jsonb_build_object('restored_from_version', p_version)
      else jsonb_build_object(
        'summary', coalesce(p_prompt_summary, ''),
        'warehouses_created', v_wh_created,
        'modules', coalesce(v_source.config -> 'modules', '[]'::jsonb)
      )
    end
  );

  insert into public.workflow_notifications (
    tenant_id, workflow_id, workflow_name, trigger_name, action_name, title, message, severity, metadata
  )
  values (
    p_tenant_id,
    'ai_customization',
    'AI Studio Configuration',
    case when p_mode = 'rollback' then 'config.rolled_back' else 'config.approved' end,
    'notify_owner',
    case
      when p_mode = 'rollback' then format('Workspace restored to v%s rules', p_version)
      else format('Workspace updated to v%s', v_approved_version)
    end,
    coalesce(nullif(trim(p_prompt_summary), ''), 'Approved AI workspace configuration update is now active.'),
    'success',
    jsonb_build_object('version', v_approved_version, 'warehouses_created', v_wh_created)
  );

  return jsonb_build_object(
    'approved_version', v_approved_version,
    'warehouses_created', v_wh_created,
    'config', v_source.config
  );
end;
$$;

grant execute on function public.cancel_sales_order(uuid, uuid, boolean) to authenticated;
grant execute on function public.provision_tenant_workspace(
  text, text, text, text, text, integer, integer, text[], text, text, text, text, jsonb, text, text, jsonb
) to authenticated;
grant execute on function public.promote_erp_config_version(uuid, text, integer, text, jsonb) to authenticated;
