-- Phase 4 & 5 Core ERP Operational Tables, RLS Policies, Indexes, and Transactional RPCs
-- Follows Supabase & PostgreSQL Best Practices:
-- 1. All tables carry tenant_id + custom_fields JSONB with GIN + composite tenant indexes.
-- 2. All policies target `TO authenticated` using non-recursive `private.is_tenant_owner` / `private.is_tenant_member`.
-- 3. All transactional RPCs use `SECURITY INVOKER` with `set search_path = ''` so RLS applies automatically.

-- ---------------------------------------------------------------------------
-- 1. Warehouses
-- ---------------------------------------------------------------------------
create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  code text not null,
  location text not null default '',
  is_default boolean not null default false,
  is_active boolean not null default true,
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists warehouses_tenant_idx on public.warehouses (tenant_id, is_active);
create index if not exists warehouses_custom_gin_idx on public.warehouses using gin (custom_fields);

alter table public.warehouses enable row level security;

create policy "warehouses_select_tenant" on public.warehouses
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "warehouses_insert_tenant" on public.warehouses
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "warehouses_update_tenant" on public.warehouses
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "warehouses_delete_tenant" on public.warehouses
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists warehouses_set_updated_at on public.warehouses;
create trigger warehouses_set_updated_at
  before update on public.warehouses
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Products & Inventory
-- ---------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  sku text not null,
  name text not null,
  category text not null default 'General',
  unit text not null default 'pcs',
  cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  selling_price numeric(12,2) not null default 0 check (selling_price >= 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  reorder_level integer not null default 10 check (reorder_level >= 0),
  is_active boolean not null default true,
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, sku)
);

create index if not exists products_tenant_idx on public.products (tenant_id, is_active, created_at desc);
create index if not exists products_warehouse_idx on public.products (warehouse_id);
create index if not exists products_custom_gin_idx on public.products using gin (custom_fields);

alter table public.products enable row level security;

create policy "products_select_tenant" on public.products
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "products_insert_tenant" on public.products
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "products_update_tenant" on public.products
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "products_delete_tenant" on public.products
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Stock Movements (Append-only ledger)
-- ---------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  movement_type text not null check (movement_type in ('in', 'out', 'adjustment')),
  quantity integer not null check (quantity > 0),
  previous_stock integer not null default 0,
  new_stock integer not null default 0,
  reference_type text not null default 'manual',
  reference_id text,
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_tenant_idx
  on public.stock_movements (tenant_id, created_at desc);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id, created_at desc);

alter table public.stock_movements enable row level security;

create policy "stock_movements_select_tenant" on public.stock_movements
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "stock_movements_insert_tenant" on public.stock_movements
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

-- ---------------------------------------------------------------------------
-- 4. Employees & Attendance
-- ---------------------------------------------------------------------------
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  employee_code text not null,
  full_name text not null,
  email text not null default '',
  phone text not null default '',
  department text not null default 'Operations',
  job_role text not null default 'Staff',
  rbac_role_key text not null default 'staff',
  status text not null default 'active' check (status in ('active', 'on_leave', 'inactive')),
  joined_at date not null default current_date,
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_code)
);

create index if not exists employees_tenant_idx on public.employees (tenant_id, status, created_at desc);
create index if not exists employees_custom_gin_idx on public.employees using gin (custom_fields);

alter table public.employees enable row level security;

create policy "employees_select_tenant" on public.employees
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "employees_insert_tenant" on public.employees
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "employees_update_tenant" on public.employees
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "employees_delete_tenant" on public.employees
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists employees_set_updated_at on public.employees;
create trigger employees_set_updated_at
  before update on public.employees
  for each row execute function private.set_updated_at();

create table if not exists public.employee_attendance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  work_date date not null default current_date,
  status text not null check (status in ('present', 'absent', 'leave', 'remote')),
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, employee_id, work_date)
);

create index if not exists employee_attendance_tenant_idx
  on public.employee_attendance (tenant_id, work_date desc);

alter table public.employee_attendance enable row level security;

create policy "employee_attendance_select_tenant" on public.employee_attendance
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "employee_attendance_insert_tenant" on public.employee_attendance
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "employee_attendance_update_tenant" on public.employee_attendance
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

-- ---------------------------------------------------------------------------
-- 5. Customers
-- ---------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  email text not null default '',
  phone text not null default '',
  category text not null default 'Standard',
  city text not null default '',
  notes text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customers_tenant_idx on public.customers (tenant_id, created_at desc);
create index if not exists customers_custom_gin_idx on public.customers using gin (custom_fields);

alter table public.customers enable row level security;

create policy "customers_select_tenant" on public.customers
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "customers_insert_tenant" on public.customers
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "customers_update_tenant" on public.customers
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "customers_delete_tenant" on public.customers
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists customers_set_updated_at on public.customers;
create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Suppliers
-- ---------------------------------------------------------------------------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  city text not null default '',
  payment_terms text not null default 'Net 30',
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists suppliers_tenant_idx on public.suppliers (tenant_id, created_at desc);
create index if not exists suppliers_custom_gin_idx on public.suppliers using gin (custom_fields);

alter table public.suppliers enable row level security;

create policy "suppliers_select_tenant" on public.suppliers
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "suppliers_insert_tenant" on public.suppliers
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "suppliers_update_tenant" on public.suppliers
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "suppliers_delete_tenant" on public.suppliers
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists suppliers_set_updated_at on public.suppliers;
create trigger suppliers_set_updated_at
  before update on public.suppliers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Sales Orders & Invoices
-- ---------------------------------------------------------------------------
create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_number text not null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  status text not null default 'draft' check (
    status in ('draft', 'confirmed', 'invoiced', 'paid', 'cancelled')
  ),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  items jsonb not null default '[]'::jsonb,
  invoice_number text,
  due_date date,
  notes text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, order_number)
);

create index if not exists sales_orders_tenant_idx
  on public.sales_orders (tenant_id, status, created_at desc);
create index if not exists sales_orders_customer_idx
  on public.sales_orders (customer_id);
create index if not exists sales_orders_custom_gin_idx
  on public.sales_orders using gin (custom_fields);

alter table public.sales_orders enable row level security;

create policy "sales_orders_select_tenant" on public.sales_orders
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "sales_orders_insert_tenant" on public.sales_orders
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "sales_orders_update_tenant" on public.sales_orders
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "sales_orders_delete_tenant" on public.sales_orders
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists sales_orders_set_updated_at on public.sales_orders;
create trigger sales_orders_set_updated_at
  before update on public.sales_orders
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Purchase Orders
-- ---------------------------------------------------------------------------
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  po_number text not null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text not null,
  status text not null default 'draft' check (
    status in ('draft', 'approved', 'received', 'cancelled')
  ),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  items jsonb not null default '[]'::jsonb,
  expected_date date,
  received_at timestamptz,
  notes text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, po_number)
);

create index if not exists purchase_orders_tenant_idx
  on public.purchase_orders (tenant_id, status, created_at desc);
create index if not exists purchase_orders_supplier_idx
  on public.purchase_orders (supplier_id);
create index if not exists purchase_orders_custom_gin_idx
  on public.purchase_orders using gin (custom_fields);

alter table public.purchase_orders enable row level security;

create policy "purchase_orders_select_tenant" on public.purchase_orders
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "purchase_orders_insert_tenant" on public.purchase_orders
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "purchase_orders_update_tenant" on public.purchase_orders
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "purchase_orders_delete_tenant" on public.purchase_orders
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists purchase_orders_set_updated_at on public.purchase_orders;
create trigger purchase_orders_set_updated_at
  before update on public.purchase_orders
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Workflow Notifications (Driven by Phase 4 Workflow Engine)
-- ---------------------------------------------------------------------------
create table if not exists public.workflow_notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  workflow_id text not null,
  workflow_name text not null,
  trigger_name text not null,
  action_name text not null,
  title text not null,
  message text not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'success')),
  is_read boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists workflow_notifications_tenant_idx
  on public.workflow_notifications (tenant_id, is_read, created_at desc);

alter table public.workflow_notifications enable row level security;

create policy "workflow_notifications_select_tenant" on public.workflow_notifications
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "workflow_notifications_insert_tenant" on public.workflow_notifications
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "workflow_notifications_update_tenant" on public.workflow_notifications
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

-- ---------------------------------------------------------------------------
-- 10. Custom Business Entity Records (AI-configured entities)
-- ---------------------------------------------------------------------------
create table if not exists public.custom_entity_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entity_slug text not null,
  title text not null,
  status text not null default 'open',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists custom_entity_records_tenant_idx
  on public.custom_entity_records (tenant_id, entity_slug, created_at desc);
create index if not exists custom_entity_records_data_gin_idx
  on public.custom_entity_records using gin (data);

alter table public.custom_entity_records enable row level security;

create policy "custom_entity_records_select_tenant" on public.custom_entity_records
  for select to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "custom_entity_records_insert_tenant" on public.custom_entity_records
  for insert to authenticated
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "custom_entity_records_update_tenant" on public.custom_entity_records
  for update to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)))
  with check ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

create policy "custom_entity_records_delete_tenant" on public.custom_entity_records
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)) or (select private.is_tenant_member(tenant_id)));

drop trigger if exists custom_entity_records_set_updated_at on public.custom_entity_records;
create trigger custom_entity_records_set_updated_at
  before update on public.custom_entity_records
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 11. Transactional RPCs (SECURITY INVOKER — enforced by RLS)
-- ---------------------------------------------------------------------------
create or replace function public.adjust_product_stock(
  p_tenant_id uuid,
  p_product_id uuid,
  p_movement_type text,
  p_quantity integer,
  p_notes text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev integer;
  v_next integer;
  v_warehouse_id uuid;
  v_reorder integer;
  v_name text;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be positive';
  end if;

  select stock_quantity, warehouse_id, reorder_level, name
    into v_prev, v_warehouse_id, v_reorder, v_name
  from public.products
  where id = p_product_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Product not found for tenant';
  end if;

  if p_movement_type = 'in' then
    v_next := v_prev + p_quantity;
  elsif p_movement_type = 'out' then
    if v_prev < p_quantity then
      raise exception 'Insufficient stock for % (available %, requested %)', v_name, v_prev, p_quantity;
    end if;
    v_next := v_prev - p_quantity;
  elsif p_movement_type = 'adjustment' then
    v_next := p_quantity;
  else
    raise exception 'Unsupported movement type: %', p_movement_type;
  end if;

  update public.products
    set stock_quantity = v_next
  where id = p_product_id and tenant_id = p_tenant_id;

  insert into public.stock_movements (
    tenant_id, product_id, warehouse_id, movement_type,
    quantity, previous_stock, new_stock, reference_type, notes, created_by
  )
  values (
    p_tenant_id, p_product_id, v_warehouse_id, p_movement_type,
    p_quantity, v_prev, v_next, 'manual', coalesce(p_notes, ''), (select auth.uid())
  );

  return jsonb_build_object(
    'product_id', p_product_id,
    'name', v_name,
    'previous_stock', v_prev,
    'new_stock', v_next,
    'reorder_level', v_reorder,
    'below_threshold', (v_next <= v_reorder)
  );
end;
$$;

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
      'invoice_number', v_order.invoice_number,
      'status', v_order.status,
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
            where id = v_product_id and tenant_id = p_tenant_id;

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
    'INV-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(v_order.id::text, '-', ''), 1, 5))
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
    'low_stock_alerts', v_low_stock
  );
end;
$$;

grant execute on function public.adjust_product_stock(uuid, uuid, text, integer, text) to authenticated;
grant execute on function public.receive_purchase_order(uuid, uuid) to authenticated;
grant execute on function public.approve_sales_invoice(uuid, uuid, boolean) to authenticated;
