begin;
select plan(16);

select has_function('public', 'register_imported_drive_game', array['uuid','text','text','text','text','text','bigint','text','jsonb'],
  'existing Drive records have a privileged import registration RPC');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
  where oid = 'public.register_imported_drive_game(uuid,text,text,text,text,text,bigint,text,jsonb)'::regprocedure),
  'import registration is SECURITY DEFINER with an empty search_path');
select ok(not has_function_privilege('anon', 'public.register_imported_drive_game(uuid,text,text,text,text,text,bigint,text,jsonb)', 'EXECUTE'),
  'anon cannot register imported games');
select ok(not has_function_privilege('authenticated', 'public.register_imported_drive_game(uuid,text,text,text,text,text,bigint,text,jsonb)', 'EXECUTE'),
  'browser users cannot call the privileged import RPC');
select ok((select relrowsecurity from pg_catalog.pg_class where oid = 'public.games'::regclass),
  'game RLS remains enabled');

insert into auth.users (id, email, invited_at, raw_user_meta_data) values
  ('2a000000-0000-4000-8000-000000000001', 'picker-a@example.invalid', pg_catalog.now(), '{}'::jsonb),
  ('2a000000-0000-4000-8000-000000000002', 'picker-b@example.invalid', pg_catalog.now(), '{}'::jsonb),
  ('2a000000-0000-4000-8000-000000000003', 'picker-uninvited@example.invalid', null, '{}'::jsonb);
insert into public.drive_connections (user_id, drive_permission_id, refresh_token_ciphertext, refresh_token_nonce,
  refresh_token_tag, token_key_version, granted_scope, connected_at) values
  ('2a000000-0000-4000-8000-000000000001', 'picker-owner-a', 'cipher', 'nonce', 'tag', 1,
    'https://www.googleapis.com/auth/drive.file', pg_catalog.now()),
  ('2a000000-0000-4000-8000-000000000002', 'picker-owner-b', 'cipher', 'nonce', 'tag', 1,
    'https://www.googleapis.com/auth/drive.file', pg_catalog.now());

select is((select registration_status from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_file_a', 'picker-owner-a', 'homebrew.gb', 'Homebrew', 'gb', 512,
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{"detectedTitle":"Homebrew"}'::jsonb)), 'imported',
  'an authorized owner can register an existing supported Drive file');
select ok((select object_key = 'google-drive-import/2a000000-0000-4000-8000-000000000001/picker_file_a'
  and storage_provider = 'google_drive' from public.games where provider_file_id = 'picker_file_a'),
  'imported records are marked for non-destructive library removal');
select is((select registration_status from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_file_a', 'picker-owner-a', 'homebrew.gb', 'Homebrew', 'gb', 512,
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb)), 'already_in_library',
  'reimporting the same Drive file is idempotent');
select is((select registration_status from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_file_b', 'picker-owner-a', 'duplicate.gb', 'Duplicate', 'gb', 512,
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb)), 'duplicate_content',
  'same-account duplicate content is not registered twice');
select throws_ok($$select * from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_foreign', 'picker-owner-b', 'foreign.gb', 'Foreign', 'gb', 512,
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '{}'::jsonb)$$, '42501', null,
  'a file selected from a different connected Drive owner is rejected');
select throws_ok($$select * from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000003', 'picker_uninvited', 'picker-owner-a', 'uninvited.gb', 'No', 'gb', 512,
  'cccccccccccccccccccccccccccccccc', '{}'::jsonb)$$, '42501', null,
  'uninvited users cannot register files');
select throws_ok($$select * from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_bad_extension', 'picker-owner-a', 'notes.pdf', 'No', 'gb', 512,
  'dddddddddddddddddddddddddddddddd', '{}'::jsonb)$$, '22023', null,
  'filename extension and console must agree');
select throws_ok($$select * from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000001', 'picker_too_large', 'picker-owner-a', 'large.gb', 'Large', 'gb', 900000001,
  'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', '{}'::jsonb)$$, '22023', null,
  'files above the supported size are rejected');
insert into public.games (id, user_id, title, console, file_name, object_key, size_bytes, sha256)
values ('2a000000-0000-4000-8000-000000000011', '2a000000-0000-4000-8000-000000000002',
  'Existing', 'gb', 'existing.gb', 'users/2a000000-0000-4000-8000-000000000002/games/2a000000-0000-4000-8000-000000000011/rom/original',
  900000000, pg_catalog.repeat('f', 64));
select throws_ok($$select * from public.register_imported_drive_game(
  '2a000000-0000-4000-8000-000000000002', 'picker_quota', 'picker-owner-b', 'extra.gb', 'Extra', 'gb', 1,
  'ffffffffffffffffffffffffffffffff', '{}'::jsonb)$$, '23514', null,
  'existing-file imports use the shared account quota');
select is((select allowed from public.consume_drive_user_rate_limit(
  '2a000000-0000-4000-8000-000000000001', 'drive_import')), true,
  'Drive import has a dedicated bounded rate-limit bucket');
select throws_ok($$select * from public.consume_drive_user_rate_limit(
  '2a000000-0000-4000-8000-000000000001', 'unknown_picker_action')$$, '22023', null,
  'unknown rate-limit actions remain rejected');
select * from finish();
rollback;
