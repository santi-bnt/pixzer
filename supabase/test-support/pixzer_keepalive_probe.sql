-- Test-project-only helper. Do not add this to production migration history.
-- This callable RPC performs a real Postgres query but reads or changes no data.
create or replace function public.pixzer_keepalive_probe()
returns integer
language sql
immutable
parallel safe
security invoker
set search_path = ''
as $$
  select 1;
$$;

revoke all on function public.pixzer_keepalive_probe() from public, anon, authenticated, service_role;
grant execute on function public.pixzer_keepalive_probe() to anon;
