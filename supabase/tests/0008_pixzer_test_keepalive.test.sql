begin;
select plan(5);

select has_function('public', 'pixzer_keepalive_probe', array[]::text[],
  'test-only keep-alive RPC exists');
select is(public.pixzer_keepalive_probe(), 1,
  'keep-alive RPC executes a real read-only SELECT and returns a constant');
select ok((
  select not prosecdef
    and provolatile = 'i'
    and proconfig @> array['search_path=""']
  from pg_catalog.pg_proc
  where oid = 'public.pixzer_keepalive_probe()'::regprocedure
), 'RPC is immutable SECURITY INVOKER with an empty search_path');
select ok(has_function_privilege('anon', 'public.pixzer_keepalive_probe()', 'EXECUTE'),
  'only the anonymous API role can invoke the constant probe');
select ok(not has_function_privilege('authenticated', 'public.pixzer_keepalive_probe()', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.pixzer_keepalive_probe()', 'EXECUTE'),
  'authenticated and service roles receive no extra RPC grant');

select * from finish();
rollback;
