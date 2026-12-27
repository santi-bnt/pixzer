-- This migration is prepared for production review and must not be applied
-- until the project owner authorizes it. It creates only a constant SQL probe.
-- Intended project ref: pxxtzjpjtigikolauxwc. Verify the selected target before
-- applying: Supabase migrations are not intrinsically bound to a project ref.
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

revoke all on function public.pixzer_keepalive_probe()
  from public, anon, authenticated, service_role;
grant execute on function public.pixzer_keepalive_probe() to anon;
