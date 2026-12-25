-- Restaurant & Café ERP + QR Ordering System
-- Purely additive migration: zero changes to existing tenant data or core tables.
-- Reuses existing public.tenants, public.sales_orders, public.audit_logs,
-- private.is_tenant_owner(), private.has_tenant_permission(), and private.set_updated_at().
-- Do NOT push to production without explicit owner review and approval.

-- ---------------------------------------------------------------------------
-- 1. Restaurant Settings (per-tenant configuration & daily token counter)
-- ---------------------------------------------------------------------------
create table if not exists public.restaurant_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  tagline text not null default 'Freshly crafted. Served at your table.',
  gstin text not null default '',
  fssai_number text not null default '',
  default_gst_rate_pct numeric(5,2) not null default 5.00 check (default_gst_rate_pct >= 0 and default_gst_rate_pct <= 28),
  service_charge_pct numeric(5,2) not null default 0.00 check (service_charge_pct >= 0 and service_charge_pct <= 20),
  qr_ordering_enabled boolean not null default true,
  pay_at_counter_enabled boolean not null default true,
  upi_online_enabled boolean not null default true,
  order_prefix text not null default 'ORD' check (order_prefix ~ '^[A-Z0-9]{2,8}$'),
  current_token_date date not null default current_date,
  next_token_seq integer not null default 1 check (next_token_seq >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.restaurant_settings enable row level security;

create policy "restaurant_settings_select_rbac" on public.restaurant_settings
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_qr', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'read'))
  );

create policy "restaurant_settings_insert_rbac" on public.restaurant_settings
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_qr', 'write'))
  );

create policy "restaurant_settings_update_rbac" on public.restaurant_settings
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_qr', 'write'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_qr', 'write'))
  );

drop trigger if exists restaurant_settings_set_updated_at on public.restaurant_settings;
create trigger restaurant_settings_set_updated_at
  before update on public.restaurant_settings
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Restaurant Tables & Secure Non-Guessable QR Tokens
-- ---------------------------------------------------------------------------
create table if not exists public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  table_number text not null check (length(trim(table_number)) >= 1 and length(table_number) <= 20),
  table_name text not null default '',
  section text not null default 'Indoor' check (length(trim(section)) >= 1 and length(section) <= 50),
  capacity integer not null default 4 check (capacity >= 1 and capacity <= 60),
  status text not null default 'available' check (status in ('available', 'occupied', 'reserved', 'cleaning')),
  assigned_waiter_id uuid references auth.users(id) on delete set null,
  qr_token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  qr_active boolean not null default true,
  qr_regenerated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, table_number)
);

create index if not exists restaurant_tables_tenant_section_idx
  on public.restaurant_tables (tenant_id, section, table_number);
create index if not exists restaurant_tables_qr_active_idx
  on public.restaurant_tables (qr_token) where qr_active = true;

alter table public.restaurant_tables enable row level security;

create policy "restaurant_tables_select_rbac" on public.restaurant_tables
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_kitchen', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_qr', 'read'))
  );

create policy "restaurant_tables_insert_rbac" on public.restaurant_tables
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'write'))
  );

create policy "restaurant_tables_update_rbac" on public.restaurant_tables
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'write'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'write'))
  );

create policy "restaurant_tables_delete_rbac" on public.restaurant_tables
  for delete to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_tables', 'write'))
  );

drop trigger if exists restaurant_tables_set_updated_at on public.restaurant_tables;
create trigger restaurant_tables_set_updated_at
  before update on public.restaurant_tables
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Menu Categories & Items (minor-unit INR pricing + variants/add-ons JSONB)
-- ---------------------------------------------------------------------------
create table if not exists public.restaurant_menu_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (length(trim(name)) >= 1 and length(name) <= 60),
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists restaurant_menu_categories_tenant_idx
  on public.restaurant_menu_categories (tenant_id, is_active, sort_order);

alter table public.restaurant_menu_categories enable row level security;

create policy "restaurant_menu_categories_select_rbac" on public.restaurant_menu_categories
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_reports', 'read'))
  );

create policy "restaurant_menu_categories_insert_rbac" on public.restaurant_menu_categories
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

create policy "restaurant_menu_categories_update_rbac" on public.restaurant_menu_categories
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

create policy "restaurant_menu_categories_delete_rbac" on public.restaurant_menu_categories
  for delete to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

drop trigger if exists restaurant_menu_categories_set_updated_at on public.restaurant_menu_categories;
create trigger restaurant_menu_categories_set_updated_at
  before update on public.restaurant_menu_categories
  for each row execute function private.set_updated_at();

create table if not exists public.restaurant_menu_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null references public.restaurant_menu_categories(id) on delete cascade,
  name text not null check (length(trim(name)) >= 1 and length(name) <= 100),
  description text not null default '',
  price_minor bigint not null check (price_minor >= 0),
  image_url text,
  is_veg boolean not null default true,
  is_available boolean not null default true,
  in_stock boolean not null default true,
  gst_rate_pct numeric(5,2) not null default 5.00 check (gst_rate_pct >= 0 and gst_rate_pct <= 28),
  hsn_sac_code text not null default '996331',
  prep_time_mins integer not null default 12 check (prep_time_mins >= 0 and prep_time_mins <= 180),
  -- variants: [{ "name": "Half", "price_minor": 18000 }, { "name": "Full", "price_minor": 32000 }]
  variants jsonb not null default '[]'::jsonb,
  -- addons: [{ "name": "Extra Cheese", "price_minor": 4000, "is_veg": true }]
  addons jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists restaurant_menu_items_tenant_cat_idx
  on public.restaurant_menu_items (tenant_id, category_id, sort_order);
create index if not exists restaurant_menu_items_avail_idx
  on public.restaurant_menu_items (tenant_id, is_available, in_stock);

alter table public.restaurant_menu_items enable row level security;

create policy "restaurant_menu_items_select_rbac" on public.restaurant_menu_items
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_reports', 'read'))
  );

create policy "restaurant_menu_items_insert_rbac" on public.restaurant_menu_items
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

create policy "restaurant_menu_items_update_rbac" on public.restaurant_menu_items
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

create policy "restaurant_menu_items_delete_rbac" on public.restaurant_menu_items
  for delete to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_menu', 'write'))
  );

drop trigger if exists restaurant_menu_items_set_updated_at on public.restaurant_menu_items;
create trigger restaurant_menu_items_set_updated_at
  before update on public.restaurant_menu_items
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Restaurant Orders & Line Items (separate order_status & payment_status)
-- ---------------------------------------------------------------------------
create table if not exists public.restaurant_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  table_id uuid references public.restaurant_tables(id) on delete set null,
  table_number text not null default 'COUNTER',
  order_number text not null,
  token_number text not null,
  token_date date not null default current_date,
  customer_name text not null check (length(trim(customer_name)) >= 1 and length(customer_name) <= 100),
  customer_phone text not null check (length(trim(customer_phone)) >= 10 and length(customer_phone) <= 20),
  source text not null default 'qr' check (source in ('qr', 'staff', 'counter')),
  order_status text not null default 'new' check (
    order_status in ('new', 'confirmed', 'preparing', 'ready', 'served', 'cancelled')
  ),
  payment_method text not null default 'pay_at_counter' check (
    payment_method in ('upi_online', 'pay_at_counter', 'cash', 'card', 'upi_counter')
  ),
  payment_status text not null default 'pending' check (
    payment_status in ('pending', 'paid', 'failed', 'refunded')
  ),
  payment_reference text not null default '',
  gateway_provider text not null default 'none' check (gateway_provider in ('none', 'razorpay', 'sandbox_upi')),
  gateway_order_id text,
  gateway_payment_id text,
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  service_charge_minor bigint not null default 0 check (service_charge_minor >= 0),
  cgst_minor bigint not null default 0 check (cgst_minor >= 0),
  sgst_minor bigint not null default 0 check (sgst_minor >= 0),
  igst_minor bigint not null default 0 check (igst_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  special_instructions text not null default '',
  idempotency_key text,
  sales_order_id uuid references public.sales_orders(id) on delete set null,
  invoice_number text,
  collected_by uuid references auth.users(id) on delete set null,
  paid_at timestamptz,
  confirmed_at timestamptz,
  preparing_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, order_number)
);

create index if not exists restaurant_orders_tenant_created_idx
  on public.restaurant_orders (tenant_id, created_at desc);
create index if not exists restaurant_orders_tenant_status_idx
  on public.restaurant_orders (tenant_id, order_status, payment_status);
create index if not exists restaurant_orders_tenant_token_idx
  on public.restaurant_orders (tenant_id, token_date, token_number);
create index if not exists restaurant_orders_table_idx
  on public.restaurant_orders (table_id, order_status);
create unique index if not exists restaurant_orders_idempotency_uidx
  on public.restaurant_orders (tenant_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists restaurant_orders_gateway_order_uidx
  on public.restaurant_orders (gateway_provider, gateway_order_id)
  where gateway_order_id is not null;

alter table public.restaurant_orders enable row level security;

create policy "restaurant_orders_select_rbac" on public.restaurant_orders
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_kitchen', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_reports', 'read'))
  );

create policy "restaurant_orders_insert_rbac" on public.restaurant_orders
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'write'))
  );

create policy "restaurant_orders_update_rbac" on public.restaurant_orders
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_kitchen', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'approve'))
    or (select private.has_iam_permission(tenant_id, 'restaurant_billing.payments.collect'))
    or (select private.has_iam_permission(tenant_id, 'restaurant_billing.payments.refund'))
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_kitchen', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'approve'))
    or (select private.has_iam_permission(tenant_id, 'restaurant_billing.payments.collect'))
    or (select private.has_iam_permission(tenant_id, 'restaurant_billing.payments.refund'))
  );

create policy "restaurant_orders_delete_owner" on public.restaurant_orders
  for delete to authenticated
  using ((select private.is_tenant_owner(tenant_id)));

drop trigger if exists restaurant_orders_set_updated_at on public.restaurant_orders;
create trigger restaurant_orders_set_updated_at
  before update on public.restaurant_orders
  for each row execute function private.set_updated_at();

create table if not exists public.restaurant_order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.restaurant_orders(id) on delete cascade,
  menu_item_id uuid references public.restaurant_menu_items(id) on delete set null,
  category_name text not null default 'Uncategorized',
  item_name text not null,
  is_veg boolean not null default true,
  variant_name text,
  variant_price_minor bigint not null default 0 check (variant_price_minor >= 0),
  addons jsonb not null default '[]'::jsonb,
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  gst_rate_pct numeric(5,2) not null default 5.00 check (gst_rate_pct >= 0 and gst_rate_pct <= 28),
  quantity integer not null check (quantity >= 1 and quantity <= 100),
  line_subtotal_minor bigint not null check (line_subtotal_minor >= 0),
  line_tax_minor bigint not null default 0 check (line_tax_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists restaurant_order_items_order_idx
  on public.restaurant_order_items (order_id);
create index if not exists restaurant_order_items_tenant_idx
  on public.restaurant_order_items (tenant_id, created_at desc);

alter table public.restaurant_order_items enable row level security;

create policy "restaurant_order_items_select_rbac" on public.restaurant_order_items
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_kitchen', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_dashboard', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_reports', 'read'))
  );

create policy "restaurant_order_items_insert_rbac" on public.restaurant_order_items
  for insert to authenticated
  with check (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_orders', 'write'))
  );

-- ---------------------------------------------------------------------------
-- 5. Restaurant Payment Gateway Events (Immutable idempotency & webhook log)
-- ---------------------------------------------------------------------------
create table if not exists public.restaurant_payment_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid references public.restaurant_orders(id) on delete set null,
  provider text not null check (provider in ('razorpay', 'sandbox_upi', 'counter')),
  event_id text not null,
  gateway_order_id text,
  gateway_payment_id text,
  event_type text not null,
  status text not null,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  currency text not null default 'INR',
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create index if not exists restaurant_payment_events_tenant_idx
  on public.restaurant_payment_events (tenant_id, created_at desc);
create unique index if not exists restaurant_payment_events_captured_uidx
  on public.restaurant_payment_events (provider, gateway_payment_id)
  where gateway_payment_id is not null and status = 'paid';

alter table public.restaurant_payment_events enable row level security;

create policy "restaurant_payment_events_select_rbac" on public.restaurant_payment_events
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.has_tenant_permission(tenant_id, 'restaurant_billing', 'read'))
  );

-- No authenticated INSERT/UPDATE/DELETE policies: payment events are written
-- strictly by trusted server-side service_role webhook / RPC paths.

-- ---------------------------------------------------------------------------
-- 6. Atomic Daily Token Generator Helper (Internal / Row-locked)
-- ---------------------------------------------------------------------------
create or replace function private.next_restaurant_token(p_tenant_id uuid)
returns table(token_number text, token_date date, order_prefix text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := current_date;
  v_seq integer;
  v_cur_date date;
  v_prefix text;
begin
  insert into public.restaurant_settings (tenant_id)
  values (p_tenant_id)
  on conflict (tenant_id) do nothing;

  select rs.current_token_date, rs.next_token_seq, rs.order_prefix
    into v_cur_date, v_seq, v_prefix
  from public.restaurant_settings rs
  where rs.tenant_id = p_tenant_id
  for update;

  if v_cur_date is distinct from v_today then
    v_seq := 1;
    update public.restaurant_settings
    set current_token_date = v_today,
        next_token_seq = 2
    where tenant_id = p_tenant_id;
  else
    update public.restaurant_settings
    set next_token_seq = v_seq + 1
    where tenant_id = p_tenant_id;
  end if;

  return query select ('T-' || lpad(v_seq::text, 3, '0')), v_today, v_prefix;
end;
$$;

revoke all on function private.next_restaurant_token(uuid) from public, anon, authenticated;

-- Authenticated RPC wrapper so staff order API can also obtain race-free tokens
create or replace function public.allocate_restaurant_token(p_tenant_id uuid)
returns table(token_number text, token_date date, order_prefix text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_tenant_permission(p_tenant_id, 'restaurant_orders', 'write'))
  ) then
    raise exception 'Permission denied to allocate restaurant order token';
  end if;

  return query select * from private.next_restaurant_token(p_tenant_id);
end;
$$;

revoke all on function public.allocate_restaurant_token(uuid) from public, anon;
grant execute on function public.allocate_restaurant_token(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Zero-Trust Public Menu Loader (service_role ONLY — zero anon table access)
-- ---------------------------------------------------------------------------
create or replace function public.get_public_restaurant_menu(
  p_tenant_slug text,
  p_table_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant record;
  v_settings record;
  v_table record;
  v_categories jsonb;
  v_items jsonb;
begin
  select t.id, t.slug, t.name, t.currency, t.logo_url, t.brand_primary, t.brand_secondary, t.status
    into v_tenant
  from public.tenants t
  where t.slug = lower(trim(p_tenant_slug))
    and t.status <> 'suspended'
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Restaurant not found.');
  end if;

  select rs.tagline, rs.default_gst_rate_pct, rs.service_charge_pct,
         rs.qr_ordering_enabled, rs.pay_at_counter_enabled, rs.upi_online_enabled
    into v_settings
  from public.restaurant_settings rs
  where rs.tenant_id = v_tenant.id;

  if found and not v_settings.qr_ordering_enabled then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'QR ordering is currently paused by this restaurant.');
  end if;

  select rt.id, rt.table_number, rt.table_name, rt.section, rt.capacity, rt.qr_active
    into v_table
  from public.restaurant_tables rt
  where rt.tenant_id = v_tenant.id
    and rt.qr_token = trim(p_table_token)
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Invalid table QR code.');
  end if;

  if not v_table.qr_active then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'This table QR code has been deactivated. Please ask staff for assistance.');
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'description', c.description,
      'sortOrder', c.sort_order
    ) order by c.sort_order asc, c.name asc
  ), '[]'::jsonb)
    into v_categories
  from public.restaurant_menu_categories c
  where c.tenant_id = v_tenant.id
    and c.is_active = true;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'categoryId', i.category_id,
      'name', i.name,
      'description', i.description,
      'priceMinor', i.price_minor,
      'imageUrl', i.image_url,
      'isVeg', i.is_veg,
      'isAvailable', i.is_available,
      'inStock', i.in_stock,
      'gstRatePct', i.gst_rate_pct,
      'prepTimeMins', i.prep_time_mins,
      'variants', coalesce(i.variants, '[]'::jsonb),
      'addons', coalesce(i.addons, '[]'::jsonb)
    ) order by i.sort_order asc, i.name asc
  ), '[]'::jsonb)
    into v_items
  from public.restaurant_menu_items i
  join public.restaurant_menu_categories c on c.id = i.category_id
  where i.tenant_id = v_tenant.id
    and c.is_active = true
    and i.is_available = true;

  -- Note: Intentionally omits internal tenant UUID and table UUID.
  return jsonb_build_object(
    'ok', true,
    'restaurant', jsonb_build_object(
      'name', v_tenant.name,
      'slug', v_tenant.slug,
      'currency', v_tenant.currency,
      'logoUrl', v_tenant.logo_url,
      'primaryColor', v_tenant.brand_primary,
      'secondaryColor', v_tenant.brand_secondary,
      'tagline', coalesce(v_settings.tagline, 'Freshly crafted. Served at your table.'),
      'defaultGstRatePct', coalesce(v_settings.default_gst_rate_pct, 5.00),
      'serviceChargePct', coalesce(v_settings.service_charge_pct, 0.00),
      'payAtCounterEnabled', coalesce(v_settings.pay_at_counter_enabled, true),
      'upiOnlineEnabled', coalesce(v_settings.upi_online_enabled, true)
    ),
    'table', jsonb_build_object(
      'tableNumber', v_table.table_number,
      'tableName', v_table.table_name,
      'section', v_table.section,
      'capacity', v_table.capacity
    ),
    'categories', v_categories,
    'items', v_items
  );
end;
$$;

revoke all on function public.get_public_restaurant_menu(text, text) from public, anon, authenticated;
grant execute on function public.get_public_restaurant_menu(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Server-Verified Public QR Order Creation (service_role ONLY)
-- Computes ALL prices, variants, add-ons, service charge & GST server-side.
-- ---------------------------------------------------------------------------
create or replace function public.create_public_restaurant_order(
  p_tenant_slug text,
  p_table_token text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_special_instructions text,
  p_items jsonb,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant record;
  v_settings record;
  v_table record;
  v_existing record;
  v_token_rec record;
  v_order_id uuid;
  v_order_number text;
  v_clean_name text := trim(coalesce(p_customer_name, ''));
  v_clean_phone text := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  v_elem jsonb;
  v_menu record;
  v_qty integer;
  v_variant_name text;
  v_variant_price bigint;
  v_base_unit bigint;
  v_addons_total bigint;
  v_resolved_addons jsonb;
  v_addon_req text;
  v_addon_obj jsonb;
  v_addon_found boolean;
  v_variant_found boolean;
  v_var_obj jsonb;
  v_line_sub bigint;
  v_line_tax bigint;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_service_charge bigint := 0;
  v_cgst bigint := 0;
  v_sgst bigint := 0;
  v_grand_total bigint := 0;
  v_item_rows jsonb := '[]'::jsonb;
  v_notes text;
  v_sc_pct numeric(5,2);
begin
  if length(v_clean_name) < 2 or length(v_clean_name) > 100 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please enter a valid customer name.');
  end if;

  if length(v_clean_phone) < 10 or length(v_clean_phone) > 15 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please enter a valid 10-digit mobile number.');
  end if;

  if p_payment_method not in ('upi_online', 'pay_at_counter') then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid payment method.');
  end if;

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Your cart is empty.');
  end if;

  if jsonb_array_length(p_items) > 40 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Maximum 40 distinct items per order.');
  end if;

  select t.id, t.name, t.slug, t.currency, t.status
    into v_tenant
  from public.tenants t
  where t.slug = lower(trim(p_tenant_slug))
    and t.status <> 'suspended'
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Restaurant not found.');
  end if;

  select *
    into v_settings
  from public.restaurant_settings rs
  where rs.tenant_id = v_tenant.id;

  if found and not v_settings.qr_ordering_enabled then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'QR ordering is currently paused.');
  end if;

  if p_payment_method = 'pay_at_counter' and found and not v_settings.pay_at_counter_enabled then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Pay at Counter is currently disabled.');
  end if;

  if p_payment_method = 'upi_online' and found and not v_settings.upi_online_enabled then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'UPI online payment is currently disabled.');
  end if;

  select rt.id, rt.table_number, rt.qr_active
    into v_table
  from public.restaurant_tables rt
  where rt.tenant_id = v_tenant.id
    and rt.qr_token = trim(p_table_token)
  limit 1;

  if not found or not v_table.qr_active then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'Invalid or inactive table QR code.');
  end if;

  -- Idempotency check (prevents duplicate order creation on double-tap/retry)
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) >= 8 then
    select o.id, o.order_number, o.token_number, o.table_number, o.customer_name,
           o.order_status, o.payment_method, o.payment_status,
           o.subtotal_minor, o.service_charge_minor, o.cgst_minor, o.sgst_minor,
           o.tax_minor, o.total_minor, o.created_at
      into v_existing
    from public.restaurant_orders o
    where o.tenant_id = v_tenant.id
      and o.idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      return jsonb_build_object(
        'ok', true,
        'duplicate', true,
        'internalOrderId', v_existing.id,
        'internalTenantId', v_tenant.id,
        'order', jsonb_build_object(
          'orderNumber', v_existing.order_number,
          'tokenNumber', v_existing.token_number,
          'tableNumber', v_existing.table_number,
          'customerName', v_existing.customer_name,
          'orderStatus', v_existing.order_status,
          'paymentMethod', v_existing.payment_method,
          'paymentStatus', v_existing.payment_status,
          'subtotalMinor', v_existing.subtotal_minor,
          'serviceChargeMinor', v_existing.service_charge_minor,
          'cgstMinor', v_existing.cgst_minor,
          'sgstMinor', v_existing.sgst_minor,
          'taxMinor', v_existing.tax_minor,
          'totalMinor', v_existing.total_minor,
          'createdAt', v_existing.created_at
        )
      );
    end if;
  end if;

  v_sc_pct := coalesce(v_settings.service_charge_pct, 0.00);

  -- Resolve every single cart line authoritatively from DB
  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_qty := coalesce((v_elem ->> 'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 50 then
      return jsonb_build_object('ok', false, 'status', 400, 'error', 'Item quantity must be between 1 and 50.');
    end if;

    select i.id, i.name, i.price_minor, i.is_veg, i.is_available, i.in_stock,
           i.gst_rate_pct, i.variants, i.addons, c.name as category_name
      into v_menu
    from public.restaurant_menu_items i
    join public.restaurant_menu_categories c on c.id = i.category_id
    where i.tenant_id = v_tenant.id
      and i.id = (v_elem ->> 'menuItemId')::uuid
      and c.is_active = true
    limit 1;

    if not found then
      return jsonb_build_object('ok', false, 'status', 404, 'error', 'One or more menu items are no longer available.');
    end if;

    if not v_menu.is_available or not v_menu.in_stock then
      return jsonb_build_object('ok', false, 'status', 409, 'error', v_menu.name || ' is currently out of stock.');
    end if;

    v_variant_name := nullif(trim(coalesce(v_elem ->> 'variantName', '')), '');
    v_base_unit := v_menu.price_minor;
    v_variant_price := v_menu.price_minor;

    if v_variant_name is not null then
      v_variant_found := false;
      for v_var_obj in select * from jsonb_array_elements(coalesce(v_menu.variants, '[]'::jsonb))
      loop
        if lower(trim(v_var_obj ->> 'name')) = lower(v_variant_name) then
          v_variant_name := v_var_obj ->> 'name';
          v_variant_price := greatest(0, coalesce((v_var_obj ->> 'price_minor')::bigint, v_menu.price_minor));
          v_base_unit := v_variant_price;
          v_variant_found := true;
          exit;
        end if;
      end loop;
      if not v_variant_found then
        return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid variant selected for ' || v_menu.name);
      end if;
    end if;

    v_addons_total := 0;
    v_resolved_addons := '[]'::jsonb;
    if jsonb_typeof(coalesce(v_elem -> 'addonNames', '[]'::jsonb)) = 'array' then
      for v_addon_req in select * from jsonb_array_elements_text(coalesce(v_elem -> 'addonNames', '[]'::jsonb))
      loop
        v_addon_found := false;
        for v_addon_obj in select * from jsonb_array_elements(coalesce(v_menu.addons, '[]'::jsonb))
        loop
          if lower(trim(v_addon_obj ->> 'name')) = lower(trim(v_addon_req)) then
            v_addons_total := v_addons_total + greatest(0, coalesce((v_addon_obj ->> 'price_minor')::bigint, 0));
            v_resolved_addons := v_resolved_addons || jsonb_build_array(
              jsonb_build_object(
                'name', v_addon_obj ->> 'name',
                'price_minor', greatest(0, coalesce((v_addon_obj ->> 'price_minor')::bigint, 0))
              )
            );
            v_addon_found := true;
            exit;
          end if;
        end loop;
        if not v_addon_found then
          return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid add-on selected for ' || v_menu.name);
        end if;
      end loop;
    end if;

    v_line_sub := (v_base_unit + v_addons_total) * v_qty;
    v_line_tax := round((v_line_sub * round(coalesce(v_menu.gst_rate_pct, 5.00) * 100))::numeric / 10000.0)::bigint;
    v_subtotal := v_subtotal + v_line_sub;
    v_tax_total := v_tax_total + v_line_tax;
    v_notes := left(trim(coalesce(v_elem ->> 'notes', '')), 200);

    v_item_rows := v_item_rows || jsonb_build_array(
      jsonb_build_object(
        'menu_item_id', v_menu.id,
        'category_name', v_menu.category_name,
        'item_name', v_menu.name,
        'is_veg', v_menu.is_veg,
        'variant_name', v_variant_name,
        'variant_price_minor', v_variant_price,
        'addons', v_resolved_addons,
        'unit_price_minor', v_base_unit + v_addons_total,
        'gst_rate_pct', coalesce(v_menu.gst_rate_pct, 5.00),
        'quantity', v_qty,
        'line_subtotal_minor', v_line_sub,
        'line_tax_minor', v_line_tax,
        'line_total_minor', v_line_sub + v_line_tax,
        'notes', v_notes
      )
    );
  end loop;

  if v_sc_pct > 0 then
    v_service_charge := round((v_subtotal * round(v_sc_pct * 100))::numeric / 10000.0)::bigint;
  end if;

  v_cgst := floor(v_tax_total::numeric / 2)::bigint;
  v_sgst := v_tax_total - v_cgst;
  v_grand_total := v_subtotal + v_service_charge + v_tax_total;

  select * into v_token_rec from private.next_restaurant_token(v_tenant.id);
  v_order_number := v_token_rec.order_prefix || '-' || to_char(v_token_rec.token_date, 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.restaurant_orders (
    tenant_id, table_id, table_number, order_number, token_number, token_date,
    customer_name, customer_phone, source, order_status,
    payment_method, payment_status, gateway_provider,
    subtotal_minor, discount_minor, service_charge_minor,
    cgst_minor, sgst_minor, igst_minor, tax_minor, total_minor,
    special_instructions, idempotency_key
  )
  values (
    v_tenant.id, v_table.id, v_table.table_number, v_order_number,
    v_token_rec.token_number, v_token_rec.token_date,
    v_clean_name, v_clean_phone, 'qr', 'new',
    p_payment_method, 'pending',
    case when p_payment_method = 'upi_online' then 'razorpay' else 'none' end,
    v_subtotal, 0, v_service_charge,
    v_cgst, v_sgst, 0, v_tax_total, v_grand_total,
    left(trim(coalesce(p_special_instructions, '')), 300),
    nullif(trim(coalesce(p_idempotency_key, '')), '')
  )
  returning id into v_order_id;

  insert into public.restaurant_order_items (
    tenant_id, order_id, menu_item_id, category_name, item_name, is_veg,
    variant_name, variant_price_minor, addons, unit_price_minor, gst_rate_pct,
    quantity, line_subtotal_minor, line_tax_minor, line_total_minor, notes
  )
  select
    v_tenant.id,
    v_order_id,
    (x ->> 'menu_item_id')::uuid,
    x ->> 'category_name',
    x ->> 'item_name',
    coalesce((x ->> 'is_veg')::boolean, true),
    nullif(x ->> 'variant_name', ''),
    coalesce((x ->> 'variant_price_minor')::bigint, 0),
    coalesce(x -> 'addons', '[]'::jsonb),
    coalesce((x ->> 'unit_price_minor')::bigint, 0),
    coalesce((x ->> 'gst_rate_pct')::numeric, 5.00),
    coalesce((x ->> 'quantity')::integer, 1),
    coalesce((x ->> 'line_subtotal_minor')::bigint, 0),
    coalesce((x ->> 'line_tax_minor')::bigint, 0),
    coalesce((x ->> 'line_total_minor')::bigint, 0),
    coalesce(x ->> 'notes', '')
  from jsonb_array_elements(v_item_rows) x;

  update public.restaurant_tables
  set status = 'occupied'
  where id = v_table.id
    and status = 'available';

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (
    v_tenant.id,
    null,
    'restaurant.qr_order_placed',
    'restaurant_order',
    v_order_number,
    jsonb_build_object(
      'tableNumber', v_table.table_number,
      'tokenNumber', v_token_rec.token_number,
      'paymentMethod', p_payment_method,
      'totalMinor', v_grand_total,
      'itemCount', jsonb_array_length(v_item_rows)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'internalOrderId', v_order_id,
    'internalTenantId', v_tenant.id,
    'order', jsonb_build_object(
      'orderNumber', v_order_number,
      'tokenNumber', v_token_rec.token_number,
      'tableNumber', v_table.table_number,
      'customerName', v_clean_name,
      'orderStatus', 'new',
      'paymentMethod', p_payment_method,
      'paymentStatus', 'pending',
      'subtotalMinor', v_subtotal,
      'serviceChargeMinor', v_service_charge,
      'cgstMinor', v_cgst,
      'sgstMinor', v_sgst,
      'taxMinor', v_tax_total,
      'totalMinor', v_grand_total,
      'currency', v_tenant.currency,
      'items', v_item_rows
    )
  );
end;
$$;

revoke all on function public.create_public_restaurant_order(text, text, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_public_restaurant_order(text, text, text, text, text, text, jsonb, text) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Public Order Status Lookup (requires matching token + order # + phone)
-- ---------------------------------------------------------------------------
create or replace function public.get_public_restaurant_order_status(
  p_tenant_slug text,
  p_table_token text,
  p_order_number text,
  p_customer_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_phone text := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  v_order record;
begin
  if length(v_clean_phone) < 10 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Valid phone number required.');
  end if;

  select o.order_number, o.token_number, o.table_number, o.customer_name,
         o.order_status, o.payment_method, o.payment_status,
         o.subtotal_minor, o.service_charge_minor, o.cgst_minor, o.sgst_minor,
         o.tax_minor, o.total_minor, o.created_at, o.ready_at, o.served_at
    into v_order
  from public.restaurant_orders o
  join public.tenants t on t.id = o.tenant_id
  join public.restaurant_tables rt on rt.id = o.table_id
  where t.slug = lower(trim(p_tenant_slug))
    and rt.qr_token = trim(p_table_token)
    and o.order_number = trim(p_order_number)
    and right(o.customer_phone, 10) = right(v_clean_phone, 10)
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Order not found.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'orderNumber', v_order.order_number,
      'tokenNumber', v_order.token_number,
      'tableNumber', v_order.table_number,
      'customerName', v_order.customer_name,
      'orderStatus', v_order.order_status,
      'paymentMethod', v_order.payment_method,
      'paymentStatus', v_order.payment_status,
      'subtotalMinor', v_order.subtotal_minor,
      'serviceChargeMinor', v_order.service_charge_minor,
      'cgstMinor', v_order.cgst_minor,
      'sgstMinor', v_order.sgst_minor,
      'taxMinor', v_order.tax_minor,
      'totalMinor', v_order.total_minor,
      'createdAt', v_order.created_at,
      'readyAt', v_order.ready_at,
      'servedAt', v_order.served_at
    )
  );
end;
$$;

revoke all on function public.get_public_restaurant_order_status(text, text, text, text) from public, anon, authenticated;
grant execute on function public.get_public_restaurant_order_status(text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 10. Verified Payment Webhook Processing (service_role ONLY, idempotent)
-- ---------------------------------------------------------------------------
create or replace function public.record_restaurant_payment_webhook(
  p_provider text,
  p_event_id text,
  p_gateway_order_id text,
  p_gateway_payment_id text,
  p_event_type text,
  p_status text,
  p_amount_minor bigint,
  p_currency text,
  p_raw_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_inserted_id uuid;
begin
  if p_status not in ('paid', 'failed', 'refunded', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'Invalid status.');
  end if;

  select o.*
    into v_order
  from public.restaurant_orders o
  where o.gateway_provider = p_provider
    and o.gateway_order_id = p_gateway_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Order not found for gateway_order_id.');
  end if;

  -- Strict amount verification on paid events (never mark paid on mismatched amounts)
  if p_status = 'paid' and p_amount_minor <> v_order.total_minor then
    return jsonb_build_object('ok', false, 'error', 'Payment amount mismatch.');
  end if;

  insert into public.restaurant_payment_events (
    tenant_id, order_id, provider, event_id, gateway_order_id,
    gateway_payment_id, event_type, status, amount_minor, currency, raw_payload
  )
  values (
    v_order.tenant_id, v_order.id, p_provider, p_event_id, p_gateway_order_id,
    p_gateway_payment_id, p_event_type, p_status, coalesce(p_amount_minor, 0),
    coalesce(p_currency, 'INR'), coalesce(p_raw_payload, '{}'::jsonb)
  )
  on conflict (provider, event_id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'orderId', v_order.id);
  end if;

  if p_status = 'paid' and v_order.payment_status <> 'paid' then
    update public.restaurant_orders
    set payment_status = 'paid',
        gateway_payment_id = coalesce(p_gateway_payment_id, gateway_payment_id),
        payment_reference = coalesce(p_gateway_payment_id, payment_reference),
        paid_at = coalesce(paid_at, now())
    where id = v_order.id;

    insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
    values (
      v_order.tenant_id, null,
      case when p_provider = 'sandbox_upi' then 'restaurant.sandbox_upi_verified' else 'restaurant.upi_payment_verified' end,
      'restaurant_order', v_order.order_number,
      jsonb_build_object('provider', p_provider, 'gatewayPaymentId', p_gateway_payment_id, 'amountMinor', p_amount_minor)
    );
  elsif p_status = 'failed' and v_order.payment_status = 'pending' then
    update public.restaurant_orders
    set payment_status = 'failed',
        gateway_payment_id = coalesce(p_gateway_payment_id, gateway_payment_id)
    where id = v_order.id;
  elsif p_status = 'refunded' and v_order.payment_status = 'paid' then
    update public.restaurant_orders
    set payment_status = 'refunded'
    where id = v_order.id;
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'orderId', v_order.id, 'tenantId', v_order.tenant_id);
end;
$$;

revoke all on function public.record_restaurant_payment_webhook(text, text, text, text, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_restaurant_payment_webhook(text, text, text, text, text, text, bigint, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 11. Atomic Staff Counter Payment Collection (Prevents Double Collection)
-- ---------------------------------------------------------------------------
create or replace function public.mark_restaurant_order_paid(
  p_tenant_id uuid,
  p_order_id uuid,
  p_payment_method text,
  p_reference text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_order record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_iam_permission(p_tenant_id, 'restaurant_billing.payments.collect'))
    or (select private.has_tenant_permission(p_tenant_id, 'restaurant_billing', 'approve'))
  ) then
    raise exception 'Permission denied to collect restaurant payments';
  end if;

  if p_payment_method not in ('cash', 'card', 'upi_counter', 'upi_online', 'pay_at_counter') then
    raise exception 'Invalid payment method';
  end if;

  select *
    into v_order
  from public.restaurant_orders
  where id = p_order_id
    and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.payment_status = 'paid' then
    return jsonb_build_object('ok', true, 'alreadyPaid', true, 'orderNumber', v_order.order_number);
  end if;

  if v_order.order_status = 'cancelled' then
    raise exception 'Cannot collect payment for a cancelled order';
  end if;

  update public.restaurant_orders
  set payment_status = 'paid',
      payment_method = p_payment_method,
      payment_reference = left(trim(coalesce(p_reference, '')), 120),
      collected_by = v_uid,
      paid_at = now()
  where id = p_order_id;

  insert into public.restaurant_payment_events (
    tenant_id, order_id, provider, event_id, event_type, status, amount_minor, currency, raw_payload
  )
  values (
    p_tenant_id, p_order_id, 'counter',
    'counter:' || p_order_id::text,
    'counter.payment_collected',
    'paid',
    v_order.total_minor,
    'INR',
    jsonb_build_object('method', p_payment_method, 'reference', left(trim(coalesce(p_reference, '')), 120), 'collectedBy', v_uid)
  )
  on conflict (provider, event_id) do nothing;

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (
    p_tenant_id, v_uid, 'restaurant.payment_collected', 'restaurant_order', v_order.order_number,
    jsonb_build_object('method', p_payment_method, 'reference', left(trim(coalesce(p_reference, '')), 120), 'totalMinor', v_order.total_minor)
  );

  return jsonb_build_object('ok', true, 'alreadyPaid', false, 'orderNumber', v_order.order_number, 'totalMinor', v_order.total_minor);
end;
$$;

revoke all on function public.mark_restaurant_order_paid(uuid, uuid, text, text) from public, anon;
grant execute on function public.mark_restaurant_order_paid(uuid, uuid, text, text) to authenticated;
