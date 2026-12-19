-- Phase 7 Hardening: Composite indexes for subscription quota enforcement & observability
create index if not exists erp_configs_tenant_created_at_idx
  on public.erp_configs (tenant_id, created_at desc);

create index if not exists employees_tenant_status_idx
  on public.employees (tenant_id, status);

create index if not exists audit_logs_tenant_created_at_idx
  on public.audit_logs (tenant_id, created_at desc);
