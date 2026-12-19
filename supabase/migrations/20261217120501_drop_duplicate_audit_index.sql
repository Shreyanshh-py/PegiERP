-- Drop redundant audit_logs index (audit_logs_tenant_created_idx already covers tenant_id, created_at desc)
drop index if exists public.audit_logs_tenant_created_at_idx;
