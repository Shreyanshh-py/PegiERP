-- Pin search_path on private.set_updated_at() per Supabase security advisor.
alter function private.set_updated_at() set search_path = '';
