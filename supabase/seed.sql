-- PEGIERP Seed Reference
-- Safe placeholder seed script for local development.
-- Tenant rows are owned by real Supabase Auth users; run after creating your first user.

-- Example: verify core tables exist
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('profiles', 'tenants', 'tenant_members', 'erp_configs', 'onboarding_imports', 'audit_logs')
order by table_name;
