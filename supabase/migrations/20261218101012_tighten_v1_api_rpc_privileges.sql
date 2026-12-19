-- Restrict v1 external API key RPC strictly to service_role (zero PostgREST anon/authenticated exposure)
revoke all on function public.read_workspace_v1_snapshot(text, text) from public, anon, authenticated;
grant execute on function public.read_workspace_v1_snapshot(text, text) to service_role;
