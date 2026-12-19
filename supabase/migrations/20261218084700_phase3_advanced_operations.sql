-- Phase 3 Advanced Operations: Multi-Warehouse Stock, Transfers, Lots/Batches, Cycle Audits,
-- CRM Pipeline, Quotations, Delivery Challans, Sales Returns, Requisitions, Partial GRNs, Approvals & SQL KPI Summary.

-- ---------------------------------------------------------------------------
-- 1. Non-Destructive Extensions on Existing Tables
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists barcode text not null default '',
  add column if not exists hsn_code text not null default '',
  add column if not exists track_batches boolean not null default false,
  add column if not exists min_order_qty integer not null default 1 check (min_order_qty >= 1);

alter table public.customers
  add column if not exists gstin text not null default '',
  add column if not exists credit_limit_minor bigint not null default 0 check (credit_limit_minor >= 0);

alter table public.sales_orders
  add column if not exists delivery_challan_number text not null default '',
  add column if not exists dispatch_status text not null default 'pending' check (
    dispatch_status in ('pending', 'packed', 'dispatched', 'delivered')
  ),
  add column if not exists tracking_number text not null default '';

-- Expand stock_movements movement_type check cleanly without assuming auto-generated constraint name
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.stock_movements'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%movement_type%'
  loop
    execute format('alter table public.stock_movements drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('in', 'out', 'adjustment', 'transfer_in', 'transfer_out', 'return_in', 'damage', 'audit'));

-- Expand purchase_orders status check to support partially_received
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.purchase_orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.purchase_orders drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.purchase_orders
  add constraint purchase_orders_status_check
  check (status in ('draft', 'approved', 'partially_received', 'received', 'cancelled'));

-- ---------------------------------------------------------------------------
-- 2. Normalized Multi-Warehouse Stock, Reservations, Transfers, Batches & Audits
-- ---------------------------------------------------------------------------
create table if not exists public.warehouse_stock (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  on_hand_qty integer not null default 0 check (on_hand_qty >= 0),
  reserved_qty integer not null default 0 check (reserved_qty >= 0),
  bin_location text not null default '',
  updated_at timestamptz not null default now(),
  unique (tenant_id, warehouse_id, product_id)
);

create index if not exists warehouse_stock_product_idx
  on public.warehouse_stock (tenant_id, product_id);
create index if not exists warehouse_stock_wh_idx
  on public.warehouse_stock (tenant_id, warehouse_id);

alter table public.warehouse_stock enable row level security;

create policy "warehouse_stock_select_rbac" on public.warehouse_stock
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
  );

create policy "warehouse_stock_insert_rbac" on public.warehouse_stock
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
  );

create policy "warehouse_stock_update_rbac" on public.warehouse_stock
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
  );

drop trigger if exists warehouse_stock_set_updated_at on public.warehouse_stock;
create trigger warehouse_stock_set_updated_at
  before update on public.warehouse_stock
  for each row execute function private.set_updated_at();

-- Backfill warehouse_stock cleanly for existing products assigned to a warehouse
insert into public.warehouse_stock (tenant_id, warehouse_id, product_id, on_hand_qty)
select p.tenant_id, p.warehouse_id, p.id, p.stock_quantity
from public.products p
where p.warehouse_id is not null
  and not exists (
    select 1 from public.warehouse_stock ws
    where ws.tenant_id = p.tenant_id and ws.warehouse_id = p.warehouse_id and ws.product_id = p.id
  );

create table if not exists public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  lot_number text not null,
  serial_number text not null default '',
  manufacture_date date,
  expiry_date date,
  quantity integer not null default 0 check (quantity >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (tenant_id, product_id, lot_number)
);

create index if not exists stock_batches_tenant_idx
  on public.stock_batches (tenant_id, product_id, expiry_date);

alter table public.stock_batches enable row level security;

create policy "stock_batches_select_rbac" on public.stock_batches
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'inventory', 'read')));
create policy "stock_batches_insert_rbac" on public.stock_batches
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')));
create policy "stock_batches_update_rbac" on public.stock_batches
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')));

create table if not exists public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  transfer_number text not null,
  from_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  to_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  status text not null default 'completed' check (status in ('draft', 'in_transit', 'completed', 'cancelled')),
  items jsonb not null default '[]'::jsonb,
  notes text not null default '',
  completed_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (from_warehouse_id <> to_warehouse_id),
  unique (tenant_id, transfer_number)
);

create index if not exists stock_transfers_tenant_idx
  on public.stock_transfers (tenant_id, created_at desc);

alter table public.stock_transfers enable row level security;

create policy "stock_transfers_select_rbac" on public.stock_transfers
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'read'))
  );
create policy "stock_transfers_insert_rbac" on public.stock_transfers
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
  );
create policy "stock_transfers_update_rbac" on public.stock_transfers
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'warehouses', 'write'))
  );

create table if not exists public.stock_audits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  audit_number text not null,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  product_id uuid not null references public.products(id) on delete cascade,
  expected_qty integer not null,
  counted_qty integer not null check (counted_qty >= 0),
  variance_qty integer not null,
  reason text not null default '',
  audited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, audit_number)
);

create index if not exists stock_audits_tenant_idx
  on public.stock_audits (tenant_id, created_at desc);

alter table public.stock_audits enable row level security;

create policy "stock_audits_select_rbac" on public.stock_audits
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'inventory', 'read')));
create policy "stock_audits_insert_rbac" on public.stock_audits
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'inventory', 'write')));

-- ---------------------------------------------------------------------------
-- 3. CRM Leads, Sales Quotations & Sales Returns
-- ---------------------------------------------------------------------------
create table if not exists public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  lead_number text not null,
  title text not null,
  contact_name text not null,
  company_name text not null default '',
  email text not null default '',
  phone text not null default '',
  city text not null default '',
  source text not null default 'inbound',
  stage text not null default 'new' check (stage in ('new', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
  estimated_value_minor bigint not null default 0 check (estimated_value_minor >= 0),
  next_follow_up date,
  converted_customer_id uuid references public.customers(id) on delete set null,
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, lead_number)
);

create index if not exists crm_leads_tenant_stage_idx
  on public.crm_leads (tenant_id, stage, created_at desc);

alter table public.crm_leads enable row level security;

create policy "crm_leads_select_rbac" on public.crm_leads
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'customers', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
  );
create policy "crm_leads_insert_rbac" on public.crm_leads
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'customers', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
  );
create policy "crm_leads_update_rbac" on public.crm_leads
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'customers', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'customers', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
  );

drop trigger if exists crm_leads_set_updated_at on public.crm_leads;
create trigger crm_leads_set_updated_at
  before update on public.crm_leads
  for each row execute function private.set_updated_at();

create table if not exists public.sales_quotations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_number text not null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_email text not null default '',
  customer_phone text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'converted')),
  valid_until date,
  gst_rate numeric(5,2) not null default 18,
  supply_type text not null default 'intra_state' check (supply_type in ('intra_state', 'inter_state')),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  items jsonb not null default '[]'::jsonb,
  converted_order_id uuid references public.sales_orders(id) on delete set null,
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, quote_number)
);

create index if not exists sales_quotations_tenant_idx
  on public.sales_quotations (tenant_id, status, created_at desc);

alter table public.sales_quotations enable row level security;

create policy "sales_quotations_select_rbac" on public.sales_quotations
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'sales', 'read')));
create policy "sales_quotations_insert_rbac" on public.sales_quotations
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'sales', 'write')));
create policy "sales_quotations_update_rbac" on public.sales_quotations
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'sales', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'sales', 'write')));

drop trigger if exists sales_quotations_set_updated_at on public.sales_quotations;
create trigger sales_quotations_set_updated_at
  before update on public.sales_quotations
  for each row execute function private.set_updated_at();

create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  return_number text not null,
  sales_order_id uuid not null references public.sales_orders(id) on delete restrict,
  customer_name text not null,
  reason text not null default '',
  restock_items boolean not null default true,
  refund_amount_minor bigint not null default 0 check (refund_amount_minor >= 0),
  items jsonb not null default '[]'::jsonb,
  status text not null default 'processed' check (status in ('processed')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, return_number)
);

create index if not exists sales_returns_tenant_idx
  on public.sales_returns (tenant_id, created_at desc);

alter table public.sales_returns enable row level security;

create policy "sales_returns_select_rbac" on public.sales_returns
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'sales', 'read')));
create policy "sales_returns_insert_rbac" on public.sales_returns
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'sales', 'approve')));

-- ---------------------------------------------------------------------------
-- 4. Purchase Requisitions, Partial GRNs & Approval Workflows
-- ---------------------------------------------------------------------------
create table if not exists public.purchase_requisitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  req_number text not null,
  department text not null default 'Operations',
  requested_by_name text not null,
  needed_by date,
  status text not null default 'pending_approval' check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'converted')),
  items jsonb not null default '[]'::jsonb,
  notes text not null default '',
  approved_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, req_number)
);

create index if not exists purchase_requisitions_tenant_idx
  on public.purchase_requisitions (tenant_id, status, created_at desc);

alter table public.purchase_requisitions enable row level security;

create policy "purchase_req_select_rbac" on public.purchase_requisitions
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'purchases', 'read')));
create policy "purchase_req_insert_rbac" on public.purchase_requisitions
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'purchases', 'write')));
create policy "purchase_req_update_rbac" on public.purchase_requisitions
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
  );

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  grn_number text not null,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  received_items jsonb not null default '[]'::jsonb,
  total_received_minor bigint not null default 0 check (total_received_minor >= 0),
  notes text not null default '',
  received_by uuid references auth.users(id),
  received_at timestamptz not null default now(),
  unique (tenant_id, grn_number)
);

create index if not exists goods_receipts_tenant_po_idx
  on public.goods_receipts (tenant_id, purchase_order_id, received_at desc);

alter table public.goods_receipts enable row level security;

create policy "goods_receipts_select_rbac" on public.goods_receipts
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'inventory', 'read'))
  );
create policy "goods_receipts_insert_rbac" on public.goods_receipts
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'purchases', 'approve')));

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  module text not null check (module in ('purchases', 'sales', 'expenses', 'transfers')),
  entity_id uuid not null,
  entity_ref text not null,
  rule_name text not null,
  amount_minor bigint not null default 0,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid references auth.users(id),
  decision_notes text not null default '',
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists approval_requests_tenant_idx
  on public.approval_requests (tenant_id, status, created_at desc);

alter table public.approval_requests enable row level security;

create policy "approval_requests_select_rbac" on public.approval_requests
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, module, 'read'))
  );
create policy "approval_requests_insert_rbac" on public.approval_requests
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, module, 'write'))
  );
create policy "approval_requests_update_rbac" on public.approval_requests
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, module, 'approve'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, module, 'approve'))
  );

-- ---------------------------------------------------------------------------
-- 5. Transactional Phase 3 RPCs (SECURITY INVOKER)
-- ---------------------------------------------------------------------------

-- Atomic inter-warehouse stock transfer with deadlock-safe warehouse_stock locking
create or replace function public.execute_stock_transfer(
  p_tenant_id uuid,
  p_from_warehouse_id uuid,
  p_to_warehouse_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_notes text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_src_qty integer;
  v_dst_qty integer;
  v_transfer_no text;
  v_transfer_id uuid;
  v_prod_name text;
  v_prod_sku text;
  v_prod_stock integer;
begin
  if not (
    (select private.has_tenant_permission(p_tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(p_tenant_id, 'warehouses', 'write'))
  ) then
    raise exception 'Permission denied to transfer stock';
  end if;

  if p_from_warehouse_id = p_to_warehouse_id then
    raise exception 'Source and destination warehouses must be different';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Transfer quantity must be positive';
  end if;

  select name, sku, stock_quantity into v_prod_name, v_prod_sku, v_prod_stock
  from public.products
  where id = p_product_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Product not found in workspace';
  end if;

  -- Ensure source & destination rows exist in warehouse_stock (seeding source from product total if first split)
  insert into public.warehouse_stock (tenant_id, warehouse_id, product_id, on_hand_qty)
  values (
    p_tenant_id,
    p_from_warehouse_id,
    p_product_id,
    case
      when not exists (select 1 from public.warehouse_stock ws where ws.tenant_id = p_tenant_id and ws.product_id = p_product_id)
      then v_prod_stock
      else 0
    end
  )
  on conflict (tenant_id, warehouse_id, product_id) do nothing;

  insert into public.warehouse_stock (tenant_id, warehouse_id, product_id, on_hand_qty)
  values (p_tenant_id, p_to_warehouse_id, p_product_id, 0)
  on conflict (tenant_id, warehouse_id, product_id) do nothing;

  select on_hand_qty into v_src_qty
  from public.warehouse_stock
  where tenant_id = p_tenant_id and warehouse_id = p_from_warehouse_id and product_id = p_product_id
  for update;

  if v_src_qty < p_quantity then
    raise exception 'Insufficient stock in source warehouse for % (available %, requested %)', v_prod_name, v_src_qty, p_quantity;
  end if;

  select on_hand_qty into v_dst_qty
  from public.warehouse_stock
  where tenant_id = p_tenant_id and warehouse_id = p_to_warehouse_id and product_id = p_product_id
  for update;

  update public.warehouse_stock
    set on_hand_qty = v_src_qty - p_quantity
  where tenant_id = p_tenant_id and warehouse_id = p_from_warehouse_id and product_id = p_product_id;

  update public.warehouse_stock
    set on_hand_qty = v_dst_qty + p_quantity
  where tenant_id = p_tenant_id and warehouse_id = p_to_warehouse_id and product_id = p_product_id;

  v_transfer_no := 'TRF-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.stock_transfers (
    tenant_id, transfer_number, from_warehouse_id, to_warehouse_id, status, items, notes, completed_at, created_by
  )
  values (
    p_tenant_id, v_transfer_no, p_from_warehouse_id, p_to_warehouse_id, 'completed',
    jsonb_build_array(jsonb_build_object('product_id', p_product_id, 'sku', v_prod_sku, 'name', v_prod_name, 'qty', p_quantity)),
    coalesce(p_notes, ''), now(), v_uid
  )
  returning id into v_transfer_id;

  insert into public.stock_movements (
    tenant_id, product_id, warehouse_id, movement_type, quantity,
    previous_stock, new_stock, reference_type, reference_id, notes, created_by
  )
  values
    (p_tenant_id, p_product_id, p_from_warehouse_id, 'transfer_out', p_quantity, v_src_qty, v_src_qty - p_quantity, 'stock_transfer', v_transfer_no, 'Transferred out', v_uid),
    (p_tenant_id, p_product_id, p_to_warehouse_id, 'transfer_in', p_quantity, v_dst_qty, v_dst_qty + p_quantity, 'stock_transfer', v_transfer_no, 'Transferred in', v_uid);

  return jsonb_build_object(
    'transfer_id', v_transfer_id,
    'transfer_number', v_transfer_no,
    'from_qty', v_src_qty - p_quantity,
    'to_qty', v_dst_qty + p_quantity
  );
end;
$$;

-- Partial Goods Receipt Note (GRN) RPC with multi-line received_qty tracking
create or replace function public.receive_purchase_partial(
  p_tenant_id uuid,
  p_po_id uuid,
  p_warehouse_id uuid,
  p_received_lines jsonb,
  p_notes text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_po public.purchase_orders%rowtype;
  v_new_items jsonb := '[]'::jsonb;
  v_grn_items jsonb := '[]'::jsonb;
  v_po_item jsonb;
  v_req_line jsonb;
  v_prod_id uuid;
  v_ordered_qty integer;
  v_already_rec integer;
  v_now_rec integer;
  v_unit_cost numeric;
  v_total_rec_minor bigint := 0;
  v_all_fulfilled boolean := true;
  v_prev integer;
  v_next integer;
  v_grn_no text;
  v_grn_id uuid;
  v_wh_id uuid := p_warehouse_id;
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
  if v_po.status in ('received', 'cancelled') then
    raise exception 'Purchase order % cannot receive items (status: %)', v_po.po_number, v_po.status;
  end if;

  if v_wh_id is null then
    select id into v_wh_id from public.warehouses
    where tenant_id = p_tenant_id and is_active = true
    order by is_default desc, created_at asc limit 1;
  end if;

  for v_po_item in select * from jsonb_array_elements(v_po.items)
  loop
    v_ordered_qty := greatest(coalesce((v_po_item ->> 'qty')::integer, 0), 0);
    v_already_rec := greatest(coalesce((v_po_item ->> 'received_qty')::integer, 0), 0);
    v_unit_cost := coalesce((v_po_item ->> 'unit_cost')::numeric, 0);
    v_now_rec := 0;

    if (v_po_item ->> 'product_id') ~* '^[0-9a-f-]{36}$' then
      v_prod_id := (v_po_item ->> 'product_id')::uuid;
      select elem into v_req_line
      from jsonb_array_elements(p_received_lines) elem
      where elem ->> 'productId' = v_prod_id::text
      limit 1;

      if v_req_line is not null then
        v_now_rec := least(
          greatest(coalesce((v_req_line ->> 'qty')::integer, 0), 0),
          greatest(v_ordered_qty - v_already_rec, 0)
        );
      end if;

      if v_now_rec > 0 then
        select stock_quantity into v_prev
        from public.products
        where id = v_prod_id and tenant_id = p_tenant_id
        for update;

        if found then
          v_next := v_prev + v_now_rec;
          update public.products
            set stock_quantity = v_next
          where id = v_prod_id and tenant_id = p_tenant_id;

          if v_wh_id is not null then
            insert into public.warehouse_stock (tenant_id, warehouse_id, product_id, on_hand_qty)
            values (p_tenant_id, v_wh_id, v_prod_id, v_now_rec)
            on conflict (tenant_id, warehouse_id, product_id) do update
              set on_hand_qty = public.warehouse_stock.on_hand_qty + v_now_rec;
          end if;

          insert into public.stock_movements (
            tenant_id, product_id, warehouse_id, movement_type, quantity,
            previous_stock, new_stock, reference_type, reference_id, notes, created_by
          )
          values (
            p_tenant_id, v_prod_id, v_wh_id, 'in', v_now_rec,
            v_prev, v_next, 'goods_receipt', v_po.po_number,
            'Partial/GRN receipt from ' || v_po.supplier_name, v_uid
          );

          v_total_rec_minor := v_total_rec_minor + round(v_now_rec * v_unit_cost * 100)::bigint;
          v_grn_items := v_grn_items || jsonb_build_object(
            'product_id', v_prod_id,
            'name', v_po_item ->> 'name',
            'qty_received', v_now_rec,
            'unit_cost', v_unit_cost
          );
        end if;
      end if;
    end if;

    v_already_rec := v_already_rec + v_now_rec;
    if v_already_rec < v_ordered_qty then
      v_all_fulfilled := false;
    end if;

    v_new_items := v_new_items || (v_po_item || jsonb_build_object('received_qty', v_already_rec));
  end loop;

  if jsonb_array_length(v_grn_items) = 0 then
    raise exception 'No valid remaining quantities selected to receive.';
  end if;

  v_grn_no := 'GRN-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.goods_receipts (
    tenant_id, grn_number, purchase_order_id, warehouse_id,
    received_items, total_received_minor, notes, received_by
  )
  values (
    p_tenant_id, v_grn_no, p_po_id, v_wh_id,
    v_grn_items, v_total_rec_minor, coalesce(p_notes, ''), v_uid
  )
  returning id into v_grn_id;

  update public.purchase_orders
    set items = v_new_items,
        status = case when v_all_fulfilled then 'received' else 'partially_received' end,
        received_at = case when v_all_fulfilled then now() else received_at end
  where id = p_po_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'grn_id', v_grn_id,
    'grn_number', v_grn_no,
    'po_number', v_po.po_number,
    'status', case when v_all_fulfilled then 'received' else 'partially_received' end,
    'total_received_minor', v_total_rec_minor
  );
end;
$$;

-- Sales Return RPC with optional inventory restock
create or replace function public.process_sales_return(
  p_tenant_id uuid,
  p_order_id uuid,
  p_reason text,
  p_restock boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order public.sales_orders%rowtype;
  v_item jsonb;
  v_prod_id uuid;
  v_qty integer;
  v_prev integer;
  v_next integer;
  v_wh_id uuid;
  v_ret_no text;
  v_ret_id uuid;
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
  if v_order.status not in ('invoiced', 'paid') then
    raise exception 'Sales returns require an invoiced or paid order';
  end if;

  if p_restock then
    for v_item in select * from jsonb_array_elements(v_order.items)
    loop
      if (v_item ->> 'product_id') ~* '^[0-9a-f-]{36}$' then
        v_prod_id := (v_item ->> 'product_id')::uuid;
        v_qty := greatest(coalesce((v_item ->> 'qty')::integer, 0), 0);
        if v_qty > 0 then
          select stock_quantity, warehouse_id into v_prev, v_wh_id
          from public.products
          where id = v_prod_id and tenant_id = p_tenant_id
          for update;
          if found then
            v_next := v_prev + v_qty;
            update public.products set stock_quantity = v_next
            where id = v_prod_id and tenant_id = p_tenant_id;

            insert into public.stock_movements (
              tenant_id, product_id, warehouse_id, movement_type, quantity,
              previous_stock, new_stock, reference_type, reference_id, notes, created_by
            )
            values (
              p_tenant_id, v_prod_id, v_wh_id, 'return_in', v_qty,
              v_prev, v_next, 'sales_return', v_order.order_number,
              coalesce(p_reason, 'Customer return'), v_uid
            );
          end if;
        end if;
      end if;
    end loop;
  end if;

  v_ret_no := 'RET-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.sales_returns (
    tenant_id, return_number, sales_order_id, customer_name,
    reason, restock_items, refund_amount_minor, items, created_by
  )
  values (
    p_tenant_id, v_ret_no, p_order_id, v_order.customer_name,
    coalesce(p_reason, 'Customer return'), p_restock,
    round(v_order.total_amount * 100)::bigint, v_order.items, v_uid
  )
  returning id into v_ret_id;

  return jsonb_build_object(
    'return_id', v_ret_id,
    'return_number', v_ret_no,
    'refund_amount_minor', round(v_order.total_amount * 100)::bigint
  );
end;
$$;

-- Scalable SQL KPI Summary RPC for Dashboard Overview (avoids Node memory full-table scans)
create or replace function public.get_tenant_dashboard_summary(p_tenant_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'totalRevenue', coalesce((
      select round(sum(total_amount), 2)
      from public.sales_orders
      where tenant_id = p_tenant_id and status in ('invoiced', 'paid')
    ), 0),
    'totalExpenses', coalesce((
      select round(sum(total_amount), 2)
      from public.purchase_orders
      where tenant_id = p_tenant_id and status in ('approved', 'partially_received', 'received')
    ), 0),
    'inventoryValuation', coalesce((
      select round(sum(stock_quantity * cost_price), 2)
      from public.products
      where tenant_id = p_tenant_id and is_active = true
    ), 0),
    'productCount', coalesce((
      select count(*) from public.products where tenant_id = p_tenant_id and is_active = true
    ), 0),
    'lowStockCount', coalesce((
      select count(*) from public.products where tenant_id = p_tenant_id and is_active = true and stock_quantity <= reorder_level
    ), 0),
    'activeEmployees', coalesce((
      select count(*) from public.employees where tenant_id = p_tenant_id and status = 'active'
    ), 0),
    'customerCount', coalesce((
      select count(*) from public.customers where tenant_id = p_tenant_id
    ), 0),
    'salesOrderCount', coalesce((
      select count(*) from public.sales_orders where tenant_id = p_tenant_id
    ), 0)
  );
$$;

grant execute on function public.execute_stock_transfer(uuid, uuid, uuid, uuid, integer, text) to authenticated;
grant execute on function public.receive_purchase_partial(uuid, uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.process_sales_return(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.get_tenant_dashboard_summary(uuid) to authenticated;
