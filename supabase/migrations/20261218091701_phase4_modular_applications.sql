-- Phase 4 Modular Applications:
-- 1. Manufacturing (BOMs, Work Centers, Work Orders, QC & atomic stock consumption/output RPC)
-- 2. HR Extensions (Base Salary, Shifts, Leave Requests, Payroll Runs, Payslips, Expense Claims)
-- 3. Project Management (Projects, Tasks, Timesheets)
-- 4. Point of Sale (Register Sessions, POS Checkouts & atomic POS checkout RPC)
-- 5. Documents Vault (Versioned workspace documents & linked records)

-- ---------------------------------------------------------------------------
-- 1. Manufacturing: BOMs, Work Centers, Work Orders
-- ---------------------------------------------------------------------------
create table if not exists public.boms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  finished_product_id uuid not null references public.products(id) on delete restrict,
  output_qty integer not null default 1 check (output_qty >= 1),
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists boms_tenant_idx on public.boms (tenant_id, is_active);
create index if not exists boms_finished_prod_idx on public.boms (finished_product_id);
alter table public.boms enable row level security;

create policy "boms_select_rbac" on public.boms
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'read')));
create policy "boms_insert_rbac" on public.boms
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));
create policy "boms_update_rbac" on public.boms
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));

create table if not exists public.bom_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bom_id uuid not null references public.boms(id) on delete cascade,
  raw_product_id uuid not null references public.products(id) on delete restrict,
  qty_per_batch integer not null check (qty_per_batch >= 1),
  scrap_pct numeric(5,2) not null default 0 check (scrap_pct >= 0 and scrap_pct <= 100)
);

create index if not exists bom_lines_bom_idx on public.bom_lines (bom_id);
alter table public.bom_lines enable row level security;

create policy "bom_lines_select_rbac" on public.bom_lines
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'read')));
create policy "bom_lines_insert_rbac" on public.bom_lines
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));
create policy "bom_lines_delete_rbac" on public.bom_lines
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'write')));

create table if not exists public.work_centers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  capacity_per_day integer not null default 100 check (capacity_per_day >= 1),
  hourly_cost_minor bigint not null default 0 check (hourly_cost_minor >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists work_centers_tenant_idx on public.work_centers (tenant_id, is_active);
alter table public.work_centers enable row level security;

create policy "work_centers_select_rbac" on public.work_centers
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'read')));
create policy "work_centers_insert_rbac" on public.work_centers
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));
create policy "work_centers_update_rbac" on public.work_centers
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));

create table if not exists public.work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  wo_number text not null,
  bom_id uuid not null references public.boms(id) on delete restrict,
  finished_product_id uuid not null references public.products(id) on delete restrict,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  work_center_id uuid references public.work_centers(id) on delete set null,
  planned_qty integer not null check (planned_qty >= 1),
  produced_qty integer not null default 0 check (produced_qty >= 0),
  scrap_qty integer not null default 0 check (scrap_qty >= 0),
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'qc_pending', 'completed', 'cancelled')),
  qc_status text not null default 'pending' check (qc_status in ('pending', 'passed', 'rework')),
  scheduled_date date default current_date,
  completed_at timestamptz,
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, wo_number)
);

create index if not exists work_orders_tenant_idx on public.work_orders (tenant_id, status, created_at desc);
alter table public.work_orders enable row level security;

create policy "work_orders_select_rbac" on public.work_orders
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'production', 'read')));
create policy "work_orders_insert_rbac" on public.work_orders
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'production', 'write')));
create policy "work_orders_update_rbac" on public.work_orders
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'production', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'production', 'approve'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'production', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'production', 'approve'))
  );

-- ---------------------------------------------------------------------------
-- 2. HR Extensions: Payroll, Leaves & Expense Claims
-- ---------------------------------------------------------------------------
alter table public.employees
  add column if not exists base_salary_minor bigint not null default 0 check (base_salary_minor >= 0),
  add column if not exists shift_name text not null default 'General',
  add column if not exists designation text not null default '';

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type text not null check (leave_type in ('casual', 'sick', 'earned', 'unpaid')),
  start_date date not null,
  end_date date not null,
  days integer not null default 1 check (days >= 1),
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists leave_requests_tenant_idx on public.leave_requests (tenant_id, status, start_date desc);
alter table public.leave_requests enable row level security;

create policy "leave_requests_select_rbac" on public.leave_requests
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'read')));
create policy "leave_requests_insert_rbac" on public.leave_requests
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));
create policy "leave_requests_update_rbac" on public.leave_requests
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'approve')))
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'approve')));

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_number text not null,
  period_label text not null,
  pay_date date not null default current_date,
  status text not null default 'finalized' check (status in ('draft', 'finalized')),
  total_gross_minor bigint not null default 0,
  total_deductions_minor bigint not null default 0,
  total_net_minor bigint not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, run_number)
);

create index if not exists payroll_runs_tenant_idx on public.payroll_runs (tenant_id, pay_date desc);
alter table public.payroll_runs enable row level security;

create policy "payroll_runs_select_rbac" on public.payroll_runs
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'employees', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );
create policy "payroll_runs_insert_rbac" on public.payroll_runs
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'employees', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  basic_minor bigint not null default 0,
  allowances_minor bigint not null default 0,
  deductions_minor bigint not null default 0,
  net_pay_minor bigint not null default 0,
  deduction_breakdown jsonb not null default '{}'::jsonb,
  status text not null default 'generated' check (status in ('generated', 'paid')),
  created_at timestamptz not null default now()
);

create index if not exists payslips_run_idx on public.payslips (payroll_run_id);
alter table public.payslips enable row level security;

create policy "payslips_select_rbac" on public.payslips
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'employees', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );
create policy "payslips_insert_rbac" on public.payslips
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'employees', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.hr_expense_claims (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  claim_number text not null,
  employee_id uuid references public.employees(id) on delete set null,
  employee_name text not null,
  claim_date date not null default current_date,
  category text not null default 'Travel',
  amount_minor bigint not null check (amount_minor > 0),
  description text not null default '',
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'reimbursed')),
  decided_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, claim_number)
);

create index if not exists hr_expense_claims_tenant_idx on public.hr_expense_claims (tenant_id, status, claim_date desc);
alter table public.hr_expense_claims enable row level security;

create policy "hr_expense_claims_select_rbac" on public.hr_expense_claims
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'read')));
create policy "hr_expense_claims_insert_rbac" on public.hr_expense_claims
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'write')));
create policy "hr_expense_claims_update_rbac" on public.hr_expense_claims
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'employees', 'approve')))
  with check ((select private.has_tenant_permission(tenant_id, 'employees', 'approve')));

-- ---------------------------------------------------------------------------
-- 3. Project Management: Projects, Tasks & Timesheets
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  customer_name text not null default '',
  status text not null default 'active' check (status in ('planning', 'active', 'on_hold', 'completed')),
  budget_minor bigint not null default 0 check (budget_minor >= 0),
  start_date date default current_date,
  due_date date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists projects_tenant_idx on public.projects (tenant_id, status, created_at desc);
alter table public.projects enable row level security;

create policy "projects_select_rbac" on public.projects
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'projects', 'read')));
create policy "projects_insert_rbac" on public.projects
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'projects', 'write')));
create policy "projects_update_rbac" on public.projects
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'projects', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'projects', 'write')));

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  assignee_name text not null default '',
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'review', 'done')),
  due_date date,
  estimated_hours numeric(6,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists project_tasks_proj_idx on public.project_tasks (tenant_id, project_id, status);
alter table public.project_tasks enable row level security;

create policy "project_tasks_select_rbac" on public.project_tasks
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'projects', 'read')));
create policy "project_tasks_insert_rbac" on public.project_tasks
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'projects', 'write')));
create policy "project_tasks_update_rbac" on public.project_tasks
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'projects', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'projects', 'write')));

create table if not exists public.project_timesheets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid references public.project_tasks(id) on delete set null,
  employee_name text not null,
  work_date date not null default current_date,
  hours numeric(6,2) not null check (hours > 0 and hours <= 24),
  billable boolean not null default true,
  hourly_rate_minor bigint not null default 0 check (hourly_rate_minor >= 0),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists project_timesheets_proj_idx on public.project_timesheets (tenant_id, project_id, work_date desc);
alter table public.project_timesheets enable row level security;

create policy "project_timesheets_select_rbac" on public.project_timesheets
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'projects', 'read')));
create policy "project_timesheets_insert_rbac" on public.project_timesheets
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'projects', 'write')));

-- ---------------------------------------------------------------------------
-- 4. Point of Sale (POS): Register Sessions & Checkout Transactions
-- ---------------------------------------------------------------------------
create table if not exists public.pos_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_number text not null,
  branch_name text not null default 'Main Counter',
  cashier_name text not null,
  opening_cash_minor bigint not null default 0 check (opening_cash_minor >= 0),
  closing_cash_minor bigint,
  total_sales_minor bigint not null default 0 check (total_sales_minor >= 0),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opened_by uuid references auth.users(id),
  unique (tenant_id, session_number)
);

create index if not exists pos_sessions_tenant_idx on public.pos_sessions (tenant_id, status, opened_at desc);
alter table public.pos_sessions enable row level security;

create policy "pos_sessions_select_rbac" on public.pos_sessions
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'pos', 'read')));
create policy "pos_sessions_insert_rbac" on public.pos_sessions
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'pos', 'write')));
create policy "pos_sessions_update_rbac" on public.pos_sessions
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'pos', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'pos', 'write')));

create table if not exists public.pos_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_id uuid not null references public.pos_sessions(id) on delete cascade,
  receipt_number text not null,
  customer_name text not null default 'Walk-in Customer',
  payment_method text not null check (payment_method in ('cash', 'upi', 'card', 'split')),
  subtotal_minor bigint not null default 0,
  discount_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  items jsonb not null default '[]'::jsonb,
  sales_order_id uuid references public.sales_orders(id) on delete set null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, receipt_number)
);

create index if not exists pos_txns_session_idx on public.pos_transactions (tenant_id, session_id, created_at desc);
alter table public.pos_transactions enable row level security;

create policy "pos_txns_select_rbac" on public.pos_transactions
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'pos', 'read')));
create policy "pos_txns_insert_rbac" on public.pos_transactions
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'pos', 'write')));

-- ---------------------------------------------------------------------------
-- 5. Documents Vault
-- ---------------------------------------------------------------------------
create table if not exists public.workspace_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doc_number text not null,
  title text not null,
  category text not null default 'Policy',
  linked_module text not null default 'general',
  linked_ref text not null default '',
  version integer not null default 1 check (version >= 1),
  file_url text not null default '',
  content_notes text not null default '',
  uploaded_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, doc_number)
);

create index if not exists workspace_documents_tenant_idx on public.workspace_documents (tenant_id, category, created_at desc);
alter table public.workspace_documents enable row level security;

create policy "workspace_docs_select_rbac" on public.workspace_documents
  for select to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'documents', 'read')));
create policy "workspace_docs_insert_rbac" on public.workspace_documents
  for insert to authenticated
  with check ((select private.has_tenant_permission(tenant_id, 'documents', 'write')));
create policy "workspace_docs_update_rbac" on public.workspace_documents
  for update to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'documents', 'write')))
  with check ((select private.has_tenant_permission(tenant_id, 'documents', 'write')));
create policy "workspace_docs_delete_rbac" on public.workspace_documents
  for delete to authenticated
  using ((select private.has_tenant_permission(tenant_id, 'documents', 'write')));

drop trigger if exists workspace_documents_set_updated_at on public.workspace_documents;
create trigger workspace_documents_set_updated_at
  before update on public.workspace_documents
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Phase 4 Transactional RPCs (Manufacturing Completion & POS Checkout)
-- ---------------------------------------------------------------------------
-- Adjust products/stock_movements RLS to permit production & pos stock deductions safely
drop policy if exists "products_update_rbac" on public.products;
create policy "products_update_rbac" on public.products
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'production', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'pos', 'write'))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'production', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'pos', 'write'))
  );

drop policy if exists "stock_movements_insert_rbac" on public.stock_movements;
create policy "stock_movements_insert_rbac" on public.stock_movements
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'inventory', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'production', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'pos', 'write'))
  );

-- Allow POS checkout to record an already-paid walk-in receipt inside sales_orders
drop policy if exists "sales_orders_insert_rbac" on public.sales_orders;
create policy "sales_orders_insert_rbac" on public.sales_orders
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'sales', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'pos', 'write'))
  );

create or replace function public.complete_work_order(
  p_tenant_id uuid,
  p_wo_id uuid,
  p_produced_qty integer,
  p_scrap_qty integer default 0,
  p_qc_status text default 'passed'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_wo public.work_orders%rowtype;
  v_bom public.boms%rowtype;
  v_line public.bom_lines%rowtype;
  v_raw_prev integer;
  v_raw_next integer;
  v_raw_name text;
  v_req_qty integer;
  v_fin_prev integer;
  v_fin_next integer;
  v_batches numeric;
begin
  if not (select private.has_tenant_permission(p_tenant_id, 'production', 'approve')) then
    raise exception 'Permission denied: production:approve required';
  end if;

  if p_produced_qty is null or p_produced_qty <= 0 then
    raise exception 'Produced quantity must be positive';
  end if;

  select * into v_wo
  from public.work_orders
  where id = p_wo_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Work order not found';
  end if;
  if v_wo.status in ('completed', 'cancelled') then
    raise exception 'Work order % is already %', v_wo.wo_number, v_wo.status;
  end if;

  select * into v_bom from public.boms where id = v_wo.bom_id and tenant_id = p_tenant_id;
  v_batches := greatest(1, p_produced_qty)::numeric / greatest(1, coalesce(v_bom.output_qty, 1))::numeric;

  -- Consume raw materials atomically
  for v_line in select * from public.bom_lines where bom_id = v_wo.bom_id and tenant_id = p_tenant_id
  loop
    v_req_qty := greatest(1, ceil(v_line.qty_per_batch * v_batches * (1 + v_line.scrap_pct / 100.0))::integer);

    select stock_quantity, name into v_raw_prev, v_raw_name
    from public.products
    where id = v_line.raw_product_id and tenant_id = p_tenant_id
    for update;

    if found then
      if v_raw_prev < v_req_qty then
        raise exception 'Insufficient raw material % (available %, required %)', v_raw_name, v_raw_prev, v_req_qty;
      end if;
      v_raw_next := v_raw_prev - v_req_qty;
      update public.products set stock_quantity = v_raw_next
      where id = v_line.raw_product_id and tenant_id = p_tenant_id;

      insert into public.stock_movements (
        tenant_id, product_id, warehouse_id, movement_type, quantity,
        previous_stock, new_stock, reference_type, reference_id, notes, created_by
      )
      values (
        p_tenant_id, v_line.raw_product_id, v_wo.warehouse_id, 'out', v_req_qty,
        v_raw_prev, v_raw_next, 'production_consume', v_wo.wo_number,
        'Raw material consumed for ' || v_wo.wo_number, v_uid
      );
    end if;
  end loop;

  -- Increment finished goods stock
  select stock_quantity into v_fin_prev
  from public.products
  where id = v_wo.finished_product_id and tenant_id = p_tenant_id
  for update;

  v_fin_next := coalesce(v_fin_prev, 0) + p_produced_qty;
  update public.products set stock_quantity = v_fin_next
  where id = v_wo.finished_product_id and tenant_id = p_tenant_id;

  insert into public.stock_movements (
    tenant_id, product_id, warehouse_id, movement_type, quantity,
    previous_stock, new_stock, reference_type, reference_id, notes, created_by
  )
  values (
    p_tenant_id, v_wo.finished_product_id, v_wo.warehouse_id, 'in', p_produced_qty,
    coalesce(v_fin_prev, 0), v_fin_next, 'production_output', v_wo.wo_number,
    'Finished goods output (' || coalesce(p_qc_status, 'passed') || ')', v_uid
  );

  update public.work_orders
    set produced_qty = p_produced_qty,
        scrap_qty = greatest(coalesce(p_scrap_qty, 0), 0),
        qc_status = coalesce(p_qc_status, 'passed'),
        status = 'completed',
        completed_at = now()
  where id = p_wo_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'wo_number', v_wo.wo_number,
    'produced_qty', p_produced_qty,
    'finished_new_stock', v_fin_next
  );
end;
$$;

create or replace function public.complete_pos_checkout(
  p_tenant_id uuid,
  p_session_id uuid,
  p_customer_name text,
  p_payment_method text,
  p_discount_minor bigint,
  p_gst_rate numeric,
  p_items jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session public.pos_sessions%rowtype;
  v_item jsonb;
  v_prod_id uuid;
  v_qty integer;
  v_prev integer;
  v_next integer;
  v_price_minor bigint;
  v_prod_name text;
  v_prod_sku text;
  v_wh_id uuid;
  v_subtotal_minor bigint := 0;
  v_taxable_minor bigint;
  v_tax_minor bigint;
  v_total_minor bigint;
  v_norm_items jsonb := '[]'::jsonb;
  v_so_id uuid;
  v_receipt_no text;
  v_txn_id uuid;
begin
  if not (select private.has_tenant_permission(p_tenant_id, 'pos', 'write')) then
    raise exception 'Permission denied: pos:write required';
  end if;

  select * into v_session
  from public.pos_sessions
  where id = p_session_id and tenant_id = p_tenant_id
  for update;

  if not found or v_session.status <> 'open' then
    raise exception 'No active open POS session selected';
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'POS cart is empty';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_prod_id := (v_item ->> 'productId')::uuid;
    v_qty := greatest(coalesce((v_item ->> 'qty')::integer, 0), 1);

    select stock_quantity, round(selling_price * 100)::bigint, name, sku, warehouse_id
      into v_prev, v_price_minor, v_prod_name, v_prod_sku, v_wh_id
    from public.products
    where id = v_prod_id and tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Product not found in POS catalog';
    end if;

    if v_prev < v_qty then
      raise exception 'Insufficient stock for % (available %, requested %)', v_prod_name, v_prev, v_qty;
    end if;

    v_next := v_prev - v_qty;
    update public.products set stock_quantity = v_next
    where id = v_prod_id and tenant_id = p_tenant_id;

    v_subtotal_minor := v_subtotal_minor + (v_qty * v_price_minor);
    v_norm_items := v_norm_items || jsonb_build_object(
      'product_id', v_prod_id,
      'sku', v_prod_sku,
      'name', v_prod_name,
      'qty', v_qty,
      'unit_price', round(v_price_minor::numeric / 100.0, 2),
      'line_total', round((v_qty * v_price_minor)::numeric / 100.0, 2)
    );
  end loop;

  v_taxable_minor := greatest(0, v_subtotal_minor - least(greatest(coalesce(p_discount_minor, 0), 0), v_subtotal_minor));
  v_tax_minor := round((v_taxable_minor * greatest(coalesce(p_gst_rate, 0), 0)) / 100.0)::bigint;
  v_total_minor := v_taxable_minor + v_tax_minor;
  v_receipt_no := 'POS-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.sales_orders (
    tenant_id, order_number, invoice_number, customer_name, status,
    subtotal, discount_amount, total_amount, items, dispatch_status, notes, custom_fields, created_by
  )
  values (
    p_tenant_id,
    v_receipt_no,
    v_receipt_no,
    coalesce(nullif(trim(p_customer_name), ''), 'Walk-in Customer'),
    'paid',
    round(v_subtotal_minor::numeric / 100.0, 2),
    round(least(greatest(coalesce(p_discount_minor, 0), 0), v_subtotal_minor)::numeric / 100.0, 2),
    round(v_total_minor::numeric / 100.0, 2),
    v_norm_items,
    'delivered',
    'POS Counter Checkout (' || upper(p_payment_method) || ')',
    jsonb_build_object('_gst_rate', p_gst_rate, '_tax_amount', round(v_tax_minor::numeric / 100.0, 2)),
    v_uid
  )
  returning id into v_so_id;

  -- Record stock_movements for each sold line item
  for v_item in select * from jsonb_array_elements(v_norm_items)
  loop
    v_prod_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'qty')::integer;
    select stock_quantity, warehouse_id into v_next, v_wh_id
    from public.products where id = v_prod_id and tenant_id = p_tenant_id;

    insert into public.stock_movements (
      tenant_id, product_id, warehouse_id, movement_type, quantity,
      previous_stock, new_stock, reference_type, reference_id, notes, created_by
    )
    values (
      p_tenant_id, v_prod_id, v_wh_id, 'out', v_qty,
      v_next + v_qty, v_next, 'pos_sale', v_receipt_no,
      'POS Receipt ' || v_receipt_no, v_uid
    );
  end loop;

  insert into public.pos_transactions (
    tenant_id, session_id, receipt_number, customer_name, payment_method,
    subtotal_minor, discount_minor, tax_minor, total_minor, items, sales_order_id, created_by
  )
  values (
    p_tenant_id, p_session_id, v_receipt_no,
    coalesce(nullif(trim(p_customer_name), ''), 'Walk-in Customer'),
    p_payment_method,
    v_subtotal_minor, least(greatest(coalesce(p_discount_minor, 0), 0), v_subtotal_minor), v_tax_minor, v_total_minor,
    v_norm_items, v_so_id, v_uid
  )
  returning id into v_txn_id;

  update public.pos_sessions
    set total_sales_minor = total_sales_minor + v_total_minor
  where id = p_session_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'transaction_id', v_txn_id,
    'receipt_number', v_receipt_no,
    'sales_order_id', v_so_id,
    'total_minor', v_total_minor
  );
end;
$$;

grant execute on function public.complete_work_order(uuid, uuid, integer, integer, text) to authenticated;
grant execute on function public.complete_pos_checkout(uuid, uuid, text, text, bigint, numeric, jsonb) to authenticated;
