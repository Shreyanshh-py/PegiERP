-- Phase 2 Double-Entry Accounting, Tax Configuration, Fiscal Periods, Payments & Reconciliation
-- Follows Supabase & PostgreSQL Best Practices:
-- 1. Minor-unit (paise / cents) BIGINT columns for all monetary quantities (never float).
-- 2. Strict double-entry enforcement: total_debit_minor = total_credit_minor > 0.
-- 3. Immutable posted journal entries enforced by database BEFORE UPDATE/DELETE triggers.
-- 4. All tables use tenant_id FK, RLS TO authenticated, and pinned search_path functions.

-- ---------------------------------------------------------------------------
-- 1. Tax & Fiscal Configuration per Tenant
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_tax_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  legal_name text not null default '',
  gstin text not null default '',
  state_code text not null default '',
  state_name text not null default '',
  fiscal_year_start_month integer not null default 4 check (fiscal_year_start_month between 1 and 12),
  invoice_prefix text not null default 'INV',
  default_gst_rate numeric(5,2) not null default 18.00 check (default_gst_rate between 0 and 28),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tenant_tax_settings enable row level security;

create policy "tenant_tax_settings_select_rbac" on public.tenant_tax_settings
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "tenant_tax_settings_insert_rbac" on public.tenant_tax_settings
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "tenant_tax_settings_update_rbac" on public.tenant_tax_settings
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

drop trigger if exists tenant_tax_settings_set_updated_at on public.tenant_tax_settings;
create trigger tenant_tax_settings_set_updated_at
  before update on public.tenant_tax_settings
  for each row execute function private.set_updated_at();

create table if not exists public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  rate_percent numeric(5,2) not null check (rate_percent >= 0 and rate_percent <= 28),
  cgst_percent numeric(5,2) not null default 0 check (cgst_percent >= 0),
  sgst_percent numeric(5,2) not null default 0 check (sgst_percent >= 0),
  igst_percent numeric(5,2) not null default 0 check (igst_percent >= 0),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists tax_rates_tenant_idx on public.tax_rates (tenant_id, is_active);

alter table public.tax_rates enable row level security;

create policy "tax_rates_select_rbac" on public.tax_rates
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "tax_rates_write_rbac" on public.tax_rates
  for all to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

-- ---------------------------------------------------------------------------
-- 2. Fiscal Years & Fiscal Periods
-- ---------------------------------------------------------------------------
create table if not exists public.fiscal_years (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  label text not null,
  start_date date not null,
  end_date date not null,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  unique (tenant_id, label)
);

create index if not exists fiscal_years_tenant_idx on public.fiscal_years (tenant_id, start_date desc);
alter table public.fiscal_years enable row level security;

create policy "fiscal_years_select_rbac" on public.fiscal_years
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "fiscal_years_write_rbac" on public.fiscal_years
  for all to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years(id) on delete cascade,
  label text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  unique (tenant_id, label)
);

create index if not exists fiscal_periods_tenant_dates_idx
  on public.fiscal_periods (tenant_id, start_date, end_date);
create index if not exists fiscal_periods_fy_idx on public.fiscal_periods (fiscal_year_id);

alter table public.fiscal_periods enable row level security;

create policy "fiscal_periods_select_rbac" on public.fiscal_periods
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "fiscal_periods_write_rbac" on public.fiscal_periods
  for all to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

-- ---------------------------------------------------------------------------
-- 3. Chart of Accounts & Bank / Cash Accounts
-- ---------------------------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  account_type text not null check (account_type in ('asset', 'liability', 'equity', 'income', 'expense')),
  sub_type text not null default '',
  system_role text,
  opening_balance_minor bigint not null default 0,
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists accounts_tenant_type_idx
  on public.accounts (tenant_id, account_type, is_active);
create unique index if not exists accounts_tenant_system_role_idx
  on public.accounts (tenant_id, system_role)
  where system_role is not null;

alter table public.accounts enable row level security;

create policy "accounts_select_rbac" on public.accounts
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "accounts_insert_rbac" on public.accounts
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "accounts_update_rbac" on public.accounts
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

drop trigger if exists accounts_set_updated_at on public.accounts;
create trigger accounts_set_updated_at
  before update on public.accounts
  for each row execute function private.set_updated_at();

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete restrict,
  name text not null,
  account_kind text not null default 'bank' check (account_kind in ('bank', 'cash', 'upi')),
  bank_name text not null default '',
  account_number_last4 text not null default '',
  ifsc_code text not null default '',
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists bank_accounts_tenant_idx on public.bank_accounts (tenant_id, is_active);
create index if not exists bank_accounts_coa_idx on public.bank_accounts (account_id);

alter table public.bank_accounts enable row level security;

create policy "bank_accounts_select_rbac" on public.bank_accounts
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "bank_accounts_write_rbac" on public.bank_accounts
  for all to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

-- ---------------------------------------------------------------------------
-- 4. Journal Entries & Immutable Journal Lines
-- ---------------------------------------------------------------------------
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entry_number text not null,
  entry_date date not null default current_date,
  fiscal_period_id uuid references public.fiscal_periods(id) on delete restrict,
  status text not null default 'posted' check (status in ('draft', 'posted', 'reversed')),
  source_type text not null default 'manual' check (
    source_type in (
      'manual', 'sales_invoice', 'sales_payment', 'purchase_receipt',
      'supplier_payment', 'expense', 'credit_note', 'debit_note',
      'opening_balance', 'reversal'
    )
  ),
  source_id text,
  reference text not null default '',
  memo text not null default '',
  total_debit_minor bigint not null check (total_debit_minor > 0),
  total_credit_minor bigint not null check (total_credit_minor > 0),
  reversed_entry_id uuid references public.journal_entries(id),
  idempotency_key text,
  posted_at timestamptz not null default now(),
  posted_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (total_debit_minor = total_credit_minor),
  unique (tenant_id, entry_number)
);

create index if not exists journal_entries_tenant_date_idx
  on public.journal_entries (tenant_id, entry_date desc, created_at desc);
create index if not exists journal_entries_source_idx
  on public.journal_entries (tenant_id, source_type, source_id);
create index if not exists journal_entries_period_idx
  on public.journal_entries (fiscal_period_id);
create unique index if not exists journal_entries_tenant_idempotency_idx
  on public.journal_entries (tenant_id, idempotency_key)
  where idempotency_key is not null;

alter table public.journal_entries enable row level security;

create policy "journal_entries_select_rbac" on public.journal_entries
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "journal_entries_insert_rbac" on public.journal_entries
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (source_type = 'sales_invoice' and (select private.has_tenant_permission(tenant_id, 'sales', 'approve')))
    or (source_type = 'purchase_receipt' and (select private.has_tenant_permission(tenant_id, 'purchases', 'approve')))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "journal_entries_reverse_rbac" on public.journal_entries
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  journal_entry_id uuid not null references public.journal_entries(id) on delete cascade,
  line_number integer not null check (line_number >= 1),
  account_id uuid not null references public.accounts(id) on delete restrict,
  description text not null default '',
  debit_minor bigint not null default 0 check (debit_minor >= 0),
  credit_minor bigint not null default 0 check (credit_minor >= 0),
  contact_type text check (contact_type in ('customer', 'supplier')),
  contact_id uuid,
  hsn_sac text not null default '',
  created_at timestamptz not null default now(),
  check (not (debit_minor > 0 and credit_minor > 0)),
  check ((debit_minor + credit_minor) > 0)
);

create index if not exists journal_lines_tenant_account_idx
  on public.journal_lines (tenant_id, account_id, journal_entry_id);
create index if not exists journal_lines_entry_idx
  on public.journal_lines (journal_entry_id, line_number);

alter table public.journal_lines enable row level security;

create policy "journal_lines_select_rbac" on public.journal_lines
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'reports', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "journal_lines_insert_rbac" on public.journal_lines
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

-- Immutability guards for posted journal entries & lines
create or replace function private.guard_posted_journal_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed journal entries are immutable and cannot be deleted; create a reversal entry instead.';
    end if;
    return old;
  end if;

  if old.status = 'reversed' then
    raise exception 'Reversed journal entries cannot be modified.';
  end if;

  if old.status = 'posted' then
    if new.status <> 'reversed'
       or new.tenant_id <> old.tenant_id
       or new.entry_number <> old.entry_number
       or new.entry_date <> old.entry_date
       or new.total_debit_minor <> old.total_debit_minor
       or new.total_credit_minor <> old.total_credit_minor
       or new.reversed_entry_id is null then
      raise exception 'Posted journal entries are immutable except for marking reversed with a valid reversal entry.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists journal_entries_immutability on public.journal_entries;
create trigger journal_entries_immutability
  before update or delete on public.journal_entries
  for each row execute function private.guard_posted_journal_entry();

create or replace function private.guard_posted_journal_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select je.status into v_status
  from public.journal_entries je
  where je.id = old.journal_entry_id;

  if v_status in ('posted', 'reversed') then
    raise exception 'Lines belonging to posted or reversed journal entries are immutable.';
  end if;
  return old;
end;
$$;

drop trigger if exists journal_lines_immutability on public.journal_lines;
create trigger journal_lines_immutability
  before update or delete on public.journal_lines
  for each row execute function private.guard_posted_journal_line();

-- ---------------------------------------------------------------------------
-- 5. Payments, Allocations, Bank Reconciliation, Expenses & Credit/Debit Notes
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payment_number text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  party_type text not null check (party_type in ('customer', 'supplier')),
  party_id uuid,
  party_name text not null,
  bank_account_id uuid not null references public.bank_accounts(id) on delete restrict,
  payment_method text not null default 'bank_transfer' check (
    payment_method in ('upi', 'neft_rtgs', 'bank_transfer', 'cash', 'cheque', 'card')
  ),
  reference_no text not null default '',
  payment_date date not null default current_date,
  amount_minor bigint not null check (amount_minor > 0),
  allocated_minor bigint not null default 0 check (allocated_minor >= 0 and allocated_minor <= amount_minor),
  status text not null default 'posted' check (status in ('posted', 'voided')),
  journal_entry_id uuid references public.journal_entries(id),
  idempotency_key text,
  notes text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, payment_number)
);

create index if not exists payments_tenant_date_idx on public.payments (tenant_id, payment_date desc);
create index if not exists payments_party_idx on public.payments (tenant_id, party_type, party_id);
create unique index if not exists payments_tenant_idempotency_idx
  on public.payments (tenant_id, idempotency_key)
  where idempotency_key is not null;

alter table public.payments enable row level security;

create policy "payments_select_rbac" on public.payments
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "payments_insert_rbac" on public.payments
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "payments_update_rbac" on public.payments
  for update to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'approve'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  target_type text not null check (target_type in ('sales_order', 'purchase_order')),
  target_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  created_at timestamptz not null default now(),
  unique (payment_id, target_type, target_id)
);

create index if not exists payment_allocations_target_idx
  on public.payment_allocations (tenant_id, target_type, target_id);

alter table public.payment_allocations enable row level security;

create policy "payment_allocations_select_rbac" on public.payment_allocations
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "payment_allocations_insert_rbac" on public.payment_allocations
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts(id) on delete cascade,
  txn_date date not null,
  description text not null,
  reference text not null default '',
  amount_minor bigint not null check (amount_minor <> 0),
  reconciled boolean not null default false,
  matched_payment_id uuid references public.payments(id) on delete set null,
  matched_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  reconciled_at timestamptz,
  reconciled_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists bank_stmt_tenant_bank_idx
  on public.bank_statement_lines (tenant_id, bank_account_id, reconciled, txn_date desc);

alter table public.bank_statement_lines enable row level security;

create policy "bank_stmt_select_rbac" on public.bank_statement_lines
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "bank_stmt_write_rbac" on public.bank_statement_lines
  for all to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  )
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  expense_number text not null,
  expense_date date not null default current_date,
  vendor_name text not null,
  category_account_id uuid not null references public.accounts(id) on delete restrict,
  paid_from_bank_id uuid not null references public.bank_accounts(id) on delete restrict,
  subtotal_minor bigint not null check (subtotal_minor > 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null check (total_minor > 0),
  gst_rate numeric(5,2) not null default 0 check (gst_rate between 0 and 28),
  hsn_sac text not null default '',
  notes text not null default '',
  status text not null default 'posted' check (status in ('posted', 'voided')),
  journal_entry_id uuid references public.journal_entries(id),
  idempotency_key text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, expense_number)
);

create index if not exists expenses_tenant_date_idx on public.expenses (tenant_id, expense_date desc);
create unique index if not exists expenses_tenant_idempotency_idx
  on public.expenses (tenant_id, idempotency_key)
  where idempotency_key is not null;

alter table public.expenses enable row level security;

create policy "expenses_select_rbac" on public.expenses
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "expenses_insert_rbac" on public.expenses
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

create table if not exists public.credit_debit_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  note_number text not null,
  note_type text not null check (note_type in ('credit_note', 'debit_note')),
  party_type text not null check (party_type in ('customer', 'supplier')),
  party_id uuid,
  party_name text not null,
  reference_order_id uuid,
  issue_date date not null default current_date,
  subtotal_minor bigint not null check (subtotal_minor > 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null check (total_minor > 0),
  gst_rate numeric(5,2) not null default 0 check (gst_rate between 0 and 28),
  supply_type text not null default 'intra_state' check (supply_type in ('intra_state', 'inter_state')),
  reason text not null default '',
  status text not null default 'posted' check (status in ('posted')),
  journal_entry_id uuid references public.journal_entries(id),
  idempotency_key text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, note_number)
);

create index if not exists credit_debit_notes_tenant_idx
  on public.credit_debit_notes (tenant_id, note_type, issue_date desc);
create unique index if not exists credit_debit_notes_idempotency_idx
  on public.credit_debit_notes (tenant_id, idempotency_key)
  where idempotency_key is not null;

alter table public.credit_debit_notes enable row level security;

create policy "credit_debit_notes_select_rbac" on public.credit_debit_notes
  for select to authenticated
  using (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'sales', 'read'))
    or (select private.has_tenant_permission(tenant_id, 'purchases', 'read'))
    or (select private.is_tenant_owner(tenant_id))
  );

create policy "credit_debit_notes_insert_rbac" on public.credit_debit_notes
  for insert to authenticated
  with check (
    (select private.has_tenant_permission(tenant_id, 'accounting', 'write'))
    or (select private.is_tenant_owner(tenant_id))
  );

-- ---------------------------------------------------------------------------
-- 6. Atomic Double-Entry Initialization & Posting RPCs (SECURITY INVOKER)
-- ---------------------------------------------------------------------------
create or replace function public.initialize_tenant_accounting(p_tenant_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tenant public.tenants%rowtype;
  v_cash_acct_id uuid;
  v_bank_acct_id uuid;
  v_fy_id uuid;
  v_fy_start date;
  v_fy_end date;
  v_fy_label text;
  v_month integer;
  v_period_start date;
  v_period_end date;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_tenant_permission(p_tenant_id, 'accounting', 'read'))
    or (select private.has_tenant_permission(p_tenant_id, 'sales', 'approve'))
    or (select private.has_tenant_permission(p_tenant_id, 'purchases', 'approve'))
  ) then
    raise exception 'Permission denied to initialize accounting';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id;
  if not found then
    raise exception 'Tenant not found';
  end if;

  insert into public.tenant_tax_settings (tenant_id, legal_name, fiscal_year_start_month)
  values (
    p_tenant_id,
    v_tenant.name,
    case when v_tenant.currency = 'INR' then 4 else 1 end
  )
  on conflict (tenant_id) do nothing;

  -- Seed standard double-entry Chart of Accounts
  insert into public.accounts (tenant_id, code, name, account_type, sub_type, system_role, is_system)
  values
    (p_tenant_id, '1000', 'Cash on Hand', 'asset', 'Cash & Bank', 'cash', true),
    (p_tenant_id, '1010', 'Primary Operating Bank', 'asset', 'Cash & Bank', 'bank', true),
    (p_tenant_id, '1100', 'Accounts Receivable', 'asset', 'Current Asset', 'accounts_receivable', true),
    (p_tenant_id, '1200', 'Inventory Asset', 'asset', 'Current Asset', 'inventory', true),
    (p_tenant_id, '1300', 'Input GST Credit', 'asset', 'Tax Asset', 'gst_input_credit', true),
    (p_tenant_id, '2000', 'Accounts Payable', 'liability', 'Current Liability', 'accounts_payable', true),
    (p_tenant_id, '2110', 'Output CGST Payable', 'liability', 'Tax Liability', 'gst_output_cgst', true),
    (p_tenant_id, '2120', 'Output SGST Payable', 'liability', 'Tax Liability', 'gst_output_sgst', true),
    (p_tenant_id, '2130', 'Output IGST Payable', 'liability', 'Tax Liability', 'gst_output_igst', true),
    (p_tenant_id, '3000', 'Owner Capital & Opening Equity', 'equity', 'Equity', 'owners_equity', true),
    (p_tenant_id, '4000', 'Sales Revenue', 'income', 'Operating Revenue', 'sales_revenue', true),
    (p_tenant_id, '5000', 'Cost of Goods Sold', 'expense', 'Direct Cost', 'cogs', true),
    (p_tenant_id, '5100', 'Operating & Admin Expenses', 'expense', 'Indirect Expense', 'operating_expense', true)
  on conflict (tenant_id, code) do nothing;

  select id into v_cash_acct_id
  from public.accounts
  where tenant_id = p_tenant_id and system_role = 'cash'
  limit 1;

  select id into v_bank_acct_id
  from public.accounts
  where tenant_id = p_tenant_id and system_role = 'bank'
  limit 1;

  if v_cash_acct_id is not null then
    insert into public.bank_accounts (tenant_id, account_id, name, account_kind, is_default)
    values (p_tenant_id, v_cash_acct_id, 'Petty Cash Register', 'cash', false)
    on conflict (tenant_id, name) do nothing;
  end if;

  if v_bank_acct_id is not null then
    insert into public.bank_accounts (tenant_id, account_id, name, account_kind, is_default)
    values (p_tenant_id, v_bank_acct_id, 'Primary Current Account', 'bank', true)
    on conflict (tenant_id, name) do nothing;
  end if;

  insert into public.tax_rates (tenant_id, name, rate_percent, cgst_percent, sgst_percent, igst_percent, is_default)
  values
    (p_tenant_id, 'GST 0% (Exempt)', 0, 0, 0, 0, false),
    (p_tenant_id, 'GST 5%', 5, 2.5, 2.5, 5, false),
    (p_tenant_id, 'GST 12%', 12, 6, 6, 12, false),
    (p_tenant_id, 'GST 18%', 18, 9, 9, 18, true),
    (p_tenant_id, 'GST 28%', 28, 14, 14, 28, false)
  on conflict (tenant_id, name) do nothing;

  -- Create current Fiscal Year & 12 open monthly periods if none exist
  if not exists (select 1 from public.fiscal_years fy where fy.tenant_id = p_tenant_id) then
    if v_tenant.currency = 'INR' then
      if extract(month from current_date) >= 4 then
        v_fy_start := make_date(extract(year from current_date)::integer, 4, 1);
      else
        v_fy_start := make_date((extract(year from current_date)::integer) - 1, 4, 1);
      end if;
      v_fy_end := (v_fy_start + interval '1 year - 1 day')::date;
      v_fy_label := format('FY %s-%s', to_char(v_fy_start, 'YYYY'), to_char(v_fy_end, 'YY'));
    else
      v_fy_start := make_date(extract(year from current_date)::integer, 1, 1);
      v_fy_end := make_date(extract(year from current_date)::integer, 12, 31);
      v_fy_label := format('FY %s', to_char(v_fy_start, 'YYYY'));
    end if;

    insert into public.fiscal_years (tenant_id, label, start_date, end_date)
    values (p_tenant_id, v_fy_label, v_fy_start, v_fy_end)
    on conflict (tenant_id, label) do update set label = excluded.label
    returning id into v_fy_id;

    for v_month in 0..11 loop
      v_period_start := (v_fy_start + (v_month || ' months')::interval)::date;
      v_period_end := (v_period_start + interval '1 month - 1 day')::date;
      insert into public.fiscal_periods (tenant_id, fiscal_year_id, label, start_date, end_date, status)
      values (
        p_tenant_id,
        v_fy_id,
        to_char(v_period_start, 'Mon YYYY'),
        v_period_start,
        v_period_end,
        'open'
      )
      on conflict (tenant_id, label) do nothing;
    end loop;
  end if;

  return jsonb_build_object('initialized', true);
end;
$$;

create or replace function public.post_journal_entry(
  p_tenant_id uuid,
  p_entry_date date,
  p_source_type text,
  p_source_id text,
  p_reference text,
  p_memo text,
  p_lines jsonb,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.journal_entries%rowtype;
  v_period public.fiscal_periods%rowtype;
  v_entry_id uuid;
  v_entry_no text;
  v_line jsonb;
  v_idx integer := 0;
  v_total_debit bigint := 0;
  v_total_credit bigint := 0;
  v_debit bigint;
  v_credit bigint;
  v_account_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_tenant_permission(p_tenant_id, 'accounting', 'write'))
    or (p_source_type = 'sales_invoice' and (select private.has_tenant_permission(p_tenant_id, 'sales', 'approve')))
    or (p_source_type = 'purchase_receipt' and (select private.has_tenant_permission(p_tenant_id, 'purchases', 'approve')))
  ) then
    raise exception 'Permission denied to post journal entry';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing
    from public.journal_entries je
    where je.tenant_id = p_tenant_id
      and je.idempotency_key = p_idempotency_key;

    if found then
      return jsonb_build_object(
        'journal_entry_id', v_existing.id,
        'entry_number', v_existing.entry_number,
        'idempotent_replay', true,
        'total_minor', v_existing.total_debit_minor
      );
    end if;
  end if;

  perform public.initialize_tenant_accounting(p_tenant_id);

  -- Lock & verify fiscal period if covering p_entry_date exists
  select * into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_entry_date between fp.start_date and fp.end_date
  limit 1;

  if found and v_period.status = 'closed' then
    raise exception 'Fiscal period % is closed; cannot post entries dated %', v_period.label, p_entry_date;
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'A double-entry journal requires at least 2 lines.';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_debit := coalesce((v_line ->> 'debit_minor')::bigint, 0);
    v_credit := coalesce((v_line ->> 'credit_minor')::bigint, 0);
    v_account_id := (v_line ->> 'account_id')::uuid;

    if v_debit < 0 or v_credit < 0 or (v_debit > 0 and v_credit > 0) or (v_debit + v_credit) = 0 then
      raise exception 'Each journal line must have strictly positive debit OR credit (not both or zero).';
    end if;

    if not exists (
      select 1 from public.accounts a
      where a.id = v_account_id and a.tenant_id = p_tenant_id and a.is_active = true
    ) then
      raise exception 'Account % is missing or inactive for this workspace.', v_account_id;
    end if;

    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  end loop;

  if v_total_debit <= 0 or v_total_debit <> v_total_credit then
    raise exception 'Unbalanced journal entry: Total Debits (%) must equal Total Credits (%).', v_total_debit, v_total_credit;
  end if;

  v_entry_no := 'JE-' || to_char(p_entry_date, 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.journal_entries (
    tenant_id, entry_number, entry_date, fiscal_period_id, status,
    source_type, source_id, reference, memo, total_debit_minor, total_credit_minor,
    idempotency_key, posted_at, posted_by, created_by
  )
  values (
    p_tenant_id, v_entry_no, p_entry_date, v_period.id, 'posted',
    p_source_type, p_source_id, coalesce(p_reference, ''), coalesce(p_memo, ''),
    v_total_debit, v_total_credit, p_idempotency_key, now(), v_uid, v_uid
  )
  returning id into v_entry_id;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_idx := v_idx + 1;
    insert into public.journal_lines (
      tenant_id, journal_entry_id, line_number, account_id, description,
      debit_minor, credit_minor, contact_type, contact_id, hsn_sac
    )
    values (
      p_tenant_id,
      v_entry_id,
      v_idx,
      (v_line ->> 'account_id')::uuid,
      coalesce(v_line ->> 'description', ''),
      coalesce((v_line ->> 'debit_minor')::bigint, 0),
      coalesce((v_line ->> 'credit_minor')::bigint, 0),
      nullif(v_line ->> 'contact_type', ''),
      case when (v_line ->> 'contact_id') ~* '^[0-9a-f-]{36}$' then (v_line ->> 'contact_id')::uuid else null end,
      coalesce(v_line ->> 'hsn_sac', '')
    );
  end loop;

  return jsonb_build_object(
    'journal_entry_id', v_entry_id,
    'entry_number', v_entry_no,
    'idempotent_replay', false,
    'total_minor', v_total_debit
  );
end;
$$;

create or replace function public.reverse_journal_entry(
  p_tenant_id uuid,
  p_entry_id uuid,
  p_reason text default 'Manual reversal'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_orig public.journal_entries%rowtype;
  v_rev_lines jsonb;
  v_rev_result jsonb;
  v_rev_id uuid;
begin
  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_tenant_permission(p_tenant_id, 'accounting', 'approve'))
  ) then
    raise exception 'Permission denied: accounting:approve required to reverse journal entries.';
  end if;

  select * into v_orig
  from public.journal_entries
  where id = p_entry_id and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Journal entry not found';
  end if;

  if v_orig.status <> 'posted' then
    raise exception 'Only posted journal entries can be reversed (current status: %).', v_orig.status;
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'account_id', jl.account_id,
      'description', 'Reversal: ' || jl.description,
      'debit_minor', jl.credit_minor,
      'credit_minor', jl.debit_minor,
      'contact_type', jl.contact_type,
      'contact_id', jl.contact_id,
      'hsn_sac', jl.hsn_sac
    )
    order by jl.line_number
  )
  into v_rev_lines
  from public.journal_lines jl
  where jl.journal_entry_id = p_entry_id and jl.tenant_id = p_tenant_id;

  v_rev_result := public.post_journal_entry(
    p_tenant_id,
    current_date,
    'reversal',
    p_entry_id::text,
    v_orig.entry_number,
    coalesce(nullif(trim(p_reason), ''), 'Reversal of ' || v_orig.entry_number),
    v_rev_lines,
    'reversal:' || p_entry_id::text
  );

  v_rev_id := (v_rev_result ->> 'journal_entry_id')::uuid;

  update public.journal_entries
     set status = 'reversed',
         reversed_entry_id = v_rev_id
   where id = p_entry_id and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'original_entry_id', p_entry_id,
    'reversal_entry_id', v_rev_id,
    'reversal_entry_number', v_rev_result ->> 'entry_number'
  );
end;
$$;

create or replace function public.record_accounting_payment(
  p_tenant_id uuid,
  p_direction text,
  p_party_type text,
  p_party_id uuid,
  p_party_name text,
  p_bank_account_id uuid,
  p_payment_method text,
  p_reference_no text,
  p_payment_date date,
  p_amount_minor bigint,
  p_allocate_order_id uuid default null,
  p_notes text default '',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.payments%rowtype;
  v_bank public.bank_accounts%rowtype;
  v_ar_acct uuid;
  v_ap_acct uuid;
  v_payment_id uuid;
  v_payment_no text;
  v_alloc_minor bigint := 0;
  v_order public.sales_orders%rowtype;
  v_po public.purchase_orders%rowtype;
  v_already_alloc bigint := 0;
  v_order_total_minor bigint := 0;
  v_je_res jsonb;
  v_je_id uuid;
  v_lines jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not (
    (select private.is_tenant_owner(p_tenant_id))
    or (select private.has_tenant_permission(p_tenant_id, 'accounting', 'write'))
  ) then
    raise exception 'Permission denied: accounting:write required';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be positive';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing
    from public.payments p
    where p.tenant_id = p_tenant_id and p.idempotency_key = p_idempotency_key;

    if found then
      return jsonb_build_object(
        'payment_id', v_existing.id,
        'payment_number', v_existing.payment_number,
        'journal_entry_id', v_existing.journal_entry_id,
        'idempotent_replay', true
      );
    end if;
  end if;

  perform public.initialize_tenant_accounting(p_tenant_id);

  select * into v_bank
  from public.bank_accounts ba
  where ba.id = p_bank_account_id and ba.tenant_id = p_tenant_id and ba.is_active = true;

  if not found then
    raise exception 'Selected bank or cash account is not active in this workspace';
  end if;

  select id into v_ar_acct
  from public.accounts
  where tenant_id = p_tenant_id and system_role = 'accounts_receivable'
  limit 1;

  select id into v_ap_acct
  from public.accounts
  where tenant_id = p_tenant_id and system_role = 'accounts_payable'
  limit 1;

  if v_ar_acct is null or v_ap_acct is null then
    raise exception 'Missing AR or AP control account';
  end if;

  v_payment_no := case when p_direction = 'inbound' then 'RCPT-' else 'PAY-' end
    || to_char(p_payment_date, 'YYMMDD') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  -- Check optional invoice / PO allocation with row locking
  if p_allocate_order_id is not null and p_direction = 'inbound' then
    select * into v_order
    from public.sales_orders so
    where so.id = p_allocate_order_id and so.tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Target sales invoice not found';
    end if;
    if v_order.status = 'cancelled' then
      raise exception 'Cannot allocate payment to a cancelled sales order';
    end if;

    v_order_total_minor := round(v_order.total_amount * 100)::bigint;
    select coalesce(sum(pa.amount_minor), 0) into v_already_alloc
    from public.payment_allocations pa
    where pa.tenant_id = p_tenant_id
      and pa.target_type = 'sales_order'
      and pa.target_id = p_allocate_order_id;

    v_alloc_minor := least(p_amount_minor, greatest(0, v_order_total_minor - v_already_alloc));
  elsif p_allocate_order_id is not null and p_direction = 'outbound' then
    select * into v_po
    from public.purchase_orders po
    where po.id = p_allocate_order_id and po.tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Target purchase order not found';
    end if;
    if v_po.status = 'cancelled' then
      raise exception 'Cannot allocate payment to a cancelled purchase order';
    end if;

    v_order_total_minor := round(v_po.total_amount * 100)::bigint;
    select coalesce(sum(pa.amount_minor), 0) into v_already_alloc
    from public.payment_allocations pa
    where pa.tenant_id = p_tenant_id
      and pa.target_type = 'purchase_order'
      and pa.target_id = p_allocate_order_id;

    v_alloc_minor := least(p_amount_minor, greatest(0, v_order_total_minor - v_already_alloc));
  end if;

  if p_direction = 'inbound' then
    v_lines := jsonb_build_array(
      jsonb_build_object(
        'account_id', v_bank.account_id,
        'description', 'Payment received from ' || p_party_name,
        'debit_minor', p_amount_minor,
        'credit_minor', 0,
        'contact_type', p_party_type,
        'contact_id', p_party_id
      ),
      jsonb_build_object(
        'account_id', v_ar_acct,
        'description', 'Receivable settlement: ' || p_party_name,
        'debit_minor', 0,
        'credit_minor', p_amount_minor,
        'contact_type', p_party_type,
        'contact_id', p_party_id
      )
    );
  else
    v_lines := jsonb_build_array(
      jsonb_build_object(
        'account_id', v_ap_acct,
        'description', 'Payable settlement: ' || p_party_name,
        'debit_minor', p_amount_minor,
        'credit_minor', 0,
        'contact_type', p_party_type,
        'contact_id', p_party_id
      ),
      jsonb_build_object(
        'account_id', v_bank.account_id,
        'description', 'Payment issued to ' || p_party_name,
        'debit_minor', 0,
        'credit_minor', p_amount_minor,
        'contact_type', p_party_type,
        'contact_id', p_party_id
      )
    );
  end if;

  v_je_res := public.post_journal_entry(
    p_tenant_id,
    p_payment_date,
    case when p_direction = 'inbound' then 'sales_payment' else 'supplier_payment' end,
    p_allocate_order_id::text,
    coalesce(nullif(trim(p_reference_no), ''), v_payment_no),
    coalesce(nullif(trim(p_notes), ''), 'Payment ' || v_payment_no || ' — ' || p_party_name),
    v_lines,
    case when p_idempotency_key is not null then 'payment_je:' || p_idempotency_key else null end
  );
  v_je_id := (v_je_res ->> 'journal_entry_id')::uuid;

  insert into public.payments (
    tenant_id, payment_number, direction, party_type, party_id, party_name,
    bank_account_id, payment_method, reference_no, payment_date,
    amount_minor, allocated_minor, status, journal_entry_id, idempotency_key, notes, created_by
  )
  values (
    p_tenant_id, v_payment_no, p_direction, p_party_type, p_party_id, p_party_name,
    p_bank_account_id, p_payment_method, coalesce(p_reference_no, ''), p_payment_date,
    p_amount_minor, v_alloc_minor, 'posted', v_je_id, p_idempotency_key, coalesce(p_notes, ''), v_uid
  )
  returning id into v_payment_id;

  if v_alloc_minor > 0 and p_allocate_order_id is not null then
    insert into public.payment_allocations (tenant_id, payment_id, target_type, target_id, amount_minor)
    values (
      p_tenant_id,
      v_payment_id,
      case when p_direction = 'inbound' then 'sales_order' else 'purchase_order' end,
      p_allocate_order_id,
      v_alloc_minor
    );

    if p_direction = 'inbound' and (v_already_alloc + v_alloc_minor) >= v_order_total_minor and v_order.status = 'invoiced' then
      update public.sales_orders
        set status = 'paid'
      where id = p_allocate_order_id and tenant_id = p_tenant_id;
    end if;
  end if;

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'payment_number', v_payment_no,
    'journal_entry_id', v_je_id,
    'allocated_minor', v_alloc_minor,
    'idempotent_replay', false
  );
end;
$$;

grant execute on function public.initialize_tenant_accounting(uuid) to authenticated;
grant execute on function public.post_journal_entry(uuid, date, text, text, text, text, jsonb, text) to authenticated;
grant execute on function public.reverse_journal_entry(uuid, uuid, text) to authenticated;
grant execute on function public.record_accounting_payment(uuid, text, text, uuid, text, uuid, text, text, date, bigint, uuid, text, text) to authenticated;
