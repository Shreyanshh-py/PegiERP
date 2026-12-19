-- Phase 5 Universal AI Assistant Logs & Document Intelligence Drafts
-- Follows Supabase & PostgreSQL Best Practices:
-- 1. All tables strictly tenant-isolated via tenant_id FK and explicit RBAC/ownership RLS policies.
-- 2. AI document extraction records remain isolated in `draft_review` state until human approval.

create table if not exists public.ai_action_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id),
  role_key text not null,
  active_module text not null default 'dashboard',
  user_prompt text not null,
  intent_summary text not null default '',
  tool_name text not null,
  risk_tier text not null check (risk_tier in ('read_only', 'reversible_draft', 'approval_required', 'sensitive_confirm')),
  tool_args jsonb not null default '{}'::jsonb,
  approval_status text not null check (approval_status in ('auto_executed', 'pending_approval', 'approved', 'rejected', 'executed', 'failed')),
  execution_result jsonb not null default '{}'::jsonb,
  records_affected integer not null default 0,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists ai_action_logs_tenant_created_idx
  on public.ai_action_logs (tenant_id, created_at desc);
create index if not exists ai_action_logs_actor_idx
  on public.ai_action_logs (tenant_id, actor_user_id, created_at desc);

alter table public.ai_action_logs enable row level security;

create policy "ai_action_logs_select_scoped" on public.ai_action_logs
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (
      actor_user_id = (select auth.uid())
      and (select private.is_tenant_member(tenant_id))
    )
  );

create policy "ai_action_logs_insert_scoped" on public.ai_action_logs
  for insert to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.is_tenant_member(tenant_id))
    )
  );

create policy "ai_action_logs_update_scoped" on public.ai_action_logs
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (
      actor_user_id = (select auth.uid())
      and approval_status = 'pending_approval'
    )
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or actor_user_id = (select auth.uid())
  );

create table if not exists public.ai_document_extractions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  document_kind text not null check (
    document_kind in ('supplier_bill', 'purchase_order', 'sales_quote', 'product_catalog', 'receipt')
  ),
  file_name text not null default 'uploaded-document',
  raw_excerpt text not null default '',
  extracted_data jsonb not null default '{}'::jsonb,
  confidence_notes text not null default '',
  status text not null default 'draft_review' check (status in ('draft_review', 'approved_imported', 'discarded')),
  created_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists ai_doc_extractions_tenant_idx
  on public.ai_document_extractions (tenant_id, status, created_at desc);

alter table public.ai_document_extractions enable row level security;

create policy "ai_doc_extractions_select_scoped" on public.ai_document_extractions
  for select to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or (select private.is_tenant_member(tenant_id))
  );

create policy "ai_doc_extractions_insert_scoped" on public.ai_document_extractions
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (select private.is_tenant_owner(tenant_id))
      or (select private.is_tenant_member(tenant_id))
    )
  );

create policy "ai_doc_extractions_update_scoped" on public.ai_document_extractions
  for update to authenticated
  using (
    (select private.is_tenant_owner(tenant_id))
    or created_by = (select auth.uid())
  )
  with check (
    (select private.is_tenant_owner(tenant_id))
    or created_by = (select auth.uid())
  );
