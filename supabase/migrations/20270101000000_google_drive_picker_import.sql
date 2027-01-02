-- Register user-selected existing Drive files without copying or mutating them.
-- RLS and browser table grants remain unchanged; only the privileged RPC can insert.

alter table public.drive_user_rate_limits drop constraint if exists drive_user_rate_limits_action_check;
alter table public.drive_user_rate_limits add constraint drive_user_rate_limits_action_check check (action in (
  'upload_intent', 'upload_chunk', 'upload_status', 'upload_resume', 'upload_complete',
  'drive_status', 'drive_download', 'drive_delete', 'drive_disconnect',
  'drive_oauth_start', 'drive_oauth_callback', 'drive_picker_token', 'drive_import'
));

create or replace function public.consume_drive_user_rate_limit(
  p_user_id uuid,
  p_action text
)
returns table (allowed boolean, retry_after_seconds integer, remaining_requests integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_window_seconds integer := 3600;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_invited boolean;
  v_window_started_at timestamptz;
  v_request_count integer;
  v_retry_after integer;
begin
  if p_user_id is null then raise exception 'Invalid Drive rate-limit user' using errcode = '22023'; end if;
  select auth_user.invited_at is not null into v_invited from auth.users auth_user where auth_user.id = p_user_id;
  if not coalesce(v_invited, false) then raise exception 'Drive rate limits require an invited user' using errcode = '42501'; end if;
  v_limit := case p_action
    when 'upload_intent' then 12 when 'upload_chunk' then 240 when 'upload_status' then 180
    when 'upload_resume' then 60 when 'upload_complete' then 20 when 'drive_status' then 60
    when 'drive_download' then 30 when 'drive_delete' then 20 when 'drive_disconnect' then 6
    when 'drive_oauth_start' then 12 when 'drive_oauth_callback' then 12
    when 'drive_picker_token' then 30 when 'drive_import' then 20 else null end;
  if v_limit is null then raise exception 'Invalid Drive rate-limit action' using errcode = '22023'; end if;
  insert into public.drive_user_rate_limits as current_limit (user_id, action, window_started_at, request_count, updated_at)
  values (p_user_id, p_action, v_now, 1, v_now)
  on conflict (user_id, action) do update
    set window_started_at = case when current_limit.window_started_at + pg_catalog.make_interval(secs => v_window_seconds) <= v_now then v_now else current_limit.window_started_at end,
        request_count = case when current_limit.window_started_at + pg_catalog.make_interval(secs => v_window_seconds) <= v_now then 1 else current_limit.request_count + 1 end,
        updated_at = v_now
    where current_limit.window_started_at + pg_catalog.make_interval(secs => v_window_seconds) <= v_now or current_limit.request_count < v_limit
  returning current_limit.window_started_at, current_limit.request_count into v_window_started_at, v_request_count;
  if found then return query select true, 0, greatest(0, v_limit - v_request_count); return; end if;
  select current_limit.window_started_at, current_limit.request_count into v_window_started_at, v_request_count
    from public.drive_user_rate_limits current_limit where current_limit.user_id = p_user_id and current_limit.action = p_action;
  v_retry_after := greatest(1, ceil(extract(epoch from (v_window_started_at + pg_catalog.make_interval(secs => v_window_seconds) - v_now)))::integer);
  return query select false, v_retry_after, 0;
end;
$$;

alter function public.consume_drive_user_rate_limit(uuid, text) owner to postgres;
revoke all on function public.consume_drive_user_rate_limit(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_drive_user_rate_limit(uuid, text) to service_role;

create or replace function public.register_imported_drive_game(
  p_user_id uuid,
  p_drive_file_id text,
  p_drive_permission_id text,
  p_file_name text,
  p_title text,
  p_console text,
  p_size_bytes bigint,
  p_md5_checksum text,
  p_game_metadata jsonb
)
returns table (registered_game_id uuid, registration_status text)
language plpgsql security definer set search_path = '' as $$
declare
  registered_id uuid;
  connected_permission_id text;
begin
  if p_user_id is null or p_drive_file_id is null or pg_catalog.char_length(p_drive_file_id) not between 1 and 256
    or p_drive_file_id !~ '^[A-Za-z0-9_-]+$'
    or p_drive_permission_id is null or pg_catalog.char_length(p_drive_permission_id) not between 1 and 256
    or p_file_name is null or pg_catalog.char_length(p_file_name) not between 1 and 255
    or p_title is null or pg_catalog.char_length(p_title) not between 1 and 160
    or p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 900000000
    or p_md5_checksum is null or p_md5_checksum !~ '^[a-f0-9]{32}$'
    or p_game_metadata is null or pg_catalog.jsonb_typeof(p_game_metadata) <> 'object'
    or pg_catalog.pg_column_size(p_game_metadata) > 32768
    or p_console is null or p_console not in ('gb', 'gbc', 'gba', 'nds', 'n64') then
    raise exception 'Invalid imported Drive game metadata' using errcode = '22023';
  end if;
  if not ((p_console = 'gb' and p_file_name ~* '[.]gb$') or (p_console = 'gbc' and p_file_name ~* '[.]gbc$')
      or (p_console = 'gba' and p_file_name ~* '[.]gba$') or (p_console = 'nds' and p_file_name ~* '[.]nds$')
      or (p_console = 'n64' and p_file_name ~* '[.](n64|z64|v64)$')) then
    raise exception 'Imported Drive format does not match console' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users invited_user where invited_user.id = p_user_id and invited_user.invited_at is not null) then
    raise exception 'Invited account required' using errcode = '42501';
  end if;
  select connection.drive_permission_id into connected_permission_id from public.drive_connections connection
    where connection.user_id = p_user_id for key share;
  if connected_permission_id is distinct from p_drive_permission_id then
    raise exception 'Drive account does not match selected file owner' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(740031, 1);
  select game.id into registered_id from public.games game where game.user_id = p_user_id
    and game.storage_provider = 'google_drive' and game.provider_account_id = p_drive_permission_id
    and game.provider_file_id = p_drive_file_id limit 1;
  if found then return query select registered_id, 'already_in_library'::text; return; end if;
  select game.id into registered_id from public.games game where game.user_id = p_user_id
    and game.storage_provider = 'google_drive' and game.provider_checksum = p_md5_checksum limit 1;
  if found then return query select registered_id, 'duplicate_content'::text; return; end if;

  perform public.assert_game_storage_quota(p_user_id, p_size_bytes);
  registered_id := pg_catalog.gen_random_uuid();
  insert into public.games (
    id, user_id, title, console, file_name, object_key, size_bytes, sha256,
    storage_provider, provider_file_id, provider_account_id, provider_checksum,
    game_metadata, cover_provider
  ) values (
    registered_id, p_user_id, p_title, p_console, p_file_name,
    'google-drive-import/' || p_user_id::text || '/' || p_drive_file_id, p_size_bytes, null,
    'google_drive', p_drive_file_id, p_drive_permission_id, p_md5_checksum,
    p_game_metadata || '{"driveImport":true}'::jsonb,
    case when p_game_metadata ? 'icon' then 'nds-rom-icon' else null end
  );
  return query select registered_id, 'imported'::text;
end;
$$;

alter function public.register_imported_drive_game(uuid, text, text, text, text, text, bigint, text, jsonb) owner to postgres;
revoke all on function public.register_imported_drive_game(uuid, text, text, text, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.register_imported_drive_game(uuid, text, text, text, text, text, bigint, text, jsonb) to service_role;
