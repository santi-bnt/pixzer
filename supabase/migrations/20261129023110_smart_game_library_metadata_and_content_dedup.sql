-- Proposal only. Requires 0001-0006 and explicit review/application.
-- Metadata is display-only; ROM bytes never enter PostgreSQL.
alter table public.games
  add column if not exists game_metadata jsonb not null default '{}'::jsonb,
  add column if not exists cover_provider text,
  add column if not exists cover_image_id text;

do $$ begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.games'::regclass and conname = 'games_game_metadata_object_check') then
    alter table public.games add constraint games_game_metadata_object_check
      check (pg_catalog.jsonb_typeof(game_metadata) = 'object' and pg_catalog.pg_column_size(game_metadata) <= 32768);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.games'::regclass and conname = 'games_cover_provider_check') then
    alter table public.games add constraint games_cover_provider_check
      check (cover_provider is null or cover_provider in ('nds-rom-icon', 'igdb', 'console-default'));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.games'::regclass and conname = 'games_cover_image_id_check') then
    alter table public.games add constraint games_cover_image_id_check
      check (cover_image_id is null or cover_image_id ~ '^[A-Za-z0-9_-]{1,128}$');
  end if;
end $$;

alter table public.drive_upload_sessions
  add column if not exists expected_md5_checksum text,
  add column if not exists expected_sha256 text,
  add column if not exists game_metadata jsonb not null default '{}'::jsonb;

do $$ begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.drive_upload_sessions'::regclass and conname = 'drive_upload_expected_checksum_check') then
    alter table public.drive_upload_sessions add constraint drive_upload_expected_checksum_check
      check ((expected_md5_checksum is null or expected_md5_checksum ~ '^[a-f0-9]{32}$')
        and (expected_sha256 is null or expected_sha256 ~ '^[a-f0-9]{64}$')
        and pg_catalog.jsonb_typeof(game_metadata) = 'object'
        and pg_catalog.pg_column_size(game_metadata) <= 32768);
  end if;
end $$;

create unique index if not exists drive_upload_active_md5_reservation_idx
  on public.drive_upload_sessions (user_id, expected_md5_checksum)
  where expected_md5_checksum is not null and status in ('pending', 'uploading') and object_cleanup_completed_at is null;

create or replace function public.reserve_drive_game_upload_with_hash(
  p_user_id uuid, p_idempotency_key uuid, p_file_name text, p_title text,
  p_console text, p_expected_size_bytes bigint, p_md5_checksum text,
  p_sha256 text, p_game_metadata jsonb
)
returns table (reserved_upload_id uuid, reserved_game_id uuid, reserved_expires_at timestamptz, reserved_status text, drive_permission_id text)
language plpgsql security definer set search_path = '' as $$
declare
  prior public.drive_upload_sessions%rowtype;
  reserved record;
begin
  if p_md5_checksum is null or p_md5_checksum !~ '^[a-f0-9]{32}$'
    or p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$'
    or p_game_metadata is null or pg_catalog.jsonb_typeof(p_game_metadata) <> 'object'
    or pg_catalog.pg_column_size(p_game_metadata) > 32768 then
    raise exception 'Invalid game fingerprint or metadata' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(740031, 1);
  select session.* into prior from public.drive_upload_sessions session
    where session.user_id = p_user_id and session.idempotency_key = p_idempotency_key for update;
  if found then
    if prior.expected_md5_checksum is distinct from p_md5_checksum
      or prior.expected_sha256 is distinct from p_sha256
      or prior.file_name <> p_file_name or prior.title <> p_title
      or prior.console <> p_console or prior.expected_size_bytes <> p_expected_size_bytes then
      raise exception 'Drive upload idempotency key reused with different content' using errcode = '22023';
    end if;
    return query select prior.id, prior.game_id, prior.expires_at, prior.status, prior.drive_permission_id;
    return;
  end if;
  if exists (select 1 from public.games game where game.user_id = p_user_id and (
      (game.storage_provider = 'google_drive' and game.provider_checksum = p_md5_checksum)
      or (game.storage_provider = 'r2' and game.sha256 = p_sha256))) then
    raise exception 'Game content already exists in this library' using errcode = '23505';
  end if;
  if exists (select 1 from public.drive_upload_sessions session where session.user_id = p_user_id
      and session.expected_md5_checksum = p_md5_checksum and session.status in ('pending','uploading')
      and session.object_cleanup_completed_at is null) then
    raise exception 'Game content already has an active upload' using errcode = '23505';
  end if;
  select * into reserved from public.reserve_drive_game_upload(
    p_user_id, p_idempotency_key, p_file_name, p_title, p_console, p_expected_size_bytes
  );
  update public.drive_upload_sessions session set expected_md5_checksum = p_md5_checksum,
    expected_sha256 = p_sha256, game_metadata = p_game_metadata
    where session.id = reserved.reserved_upload_id and session.user_id = p_user_id;
  return query select reserved.reserved_upload_id, reserved.reserved_game_id,
    reserved.reserved_expires_at, reserved.reserved_status, reserved.drive_permission_id;
end $$;

alter function public.reserve_drive_game_upload_with_hash(uuid, uuid, text, text, text, bigint, text, text, jsonb) owner to postgres;
revoke all on function public.reserve_drive_game_upload_with_hash(uuid, uuid, text, text, text, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_drive_game_upload_with_hash(uuid, uuid, text, text, text, bigint, text, text, jsonb) to service_role;

create or replace function public.complete_drive_game_upload(
  p_user_id uuid, p_upload_id uuid, p_drive_file_id text,
  p_verified_size_bytes bigint, p_md5_checksum text
)
returns table (completed_game_id uuid, completed_size_bytes bigint)
language plpgsql security definer set search_path = '' as $$
declare upload public.drive_upload_sessions%rowtype; completed_game public.games%rowtype;
begin
  if p_user_id is null or p_upload_id is null or p_drive_file_id is null
    or pg_catalog.char_length(p_drive_file_id) not between 1 and 256
    or p_verified_size_bytes is null or p_verified_size_bytes < 1
    or p_md5_checksum is null or p_md5_checksum !~ '^[a-f0-9]{32}$' then
    raise exception 'Invalid verified Drive upload metadata' using errcode = '22023';
  end if;
  select session.* into upload from public.drive_upload_sessions session
    where session.id = p_upload_id and session.user_id = p_user_id for update;
  if not found then raise exception 'Drive upload unavailable' using errcode = '42501'; end if;
  if upload.status = 'completed' then
    select game.* into completed_game from public.games game where game.id = upload.game_id and game.user_id = p_user_id for update;
    if not found then raise exception 'Completed Drive upload has no associated game record' using errcode = 'P0002'; end if;
    if completed_game.storage_provider <> 'google_drive' or completed_game.provider_file_id <> p_drive_file_id
      or completed_game.provider_account_id <> upload.drive_permission_id or upload.expected_size_bytes <> p_verified_size_bytes
      or completed_game.size_bytes <> p_verified_size_bytes or completed_game.provider_checksum <> pg_catalog.lower(p_md5_checksum)
      or completed_game.object_key <> 'google-drive/' || p_user_id::text || '/' || p_drive_file_id then
      raise exception 'Completed Drive upload metadata does not match the stored game' using errcode = '22023';
    end if;
    return query select completed_game.id, completed_game.size_bytes; return;
  end if;
  if upload.status not in ('pending','uploading') or upload.expires_at <= pg_catalog.clock_timestamp()
    or upload.expected_size_bytes <> p_verified_size_bytes then raise exception 'Drive upload is not eligible for completion' using errcode = '22023'; end if;
  if upload.expected_md5_checksum is not null and upload.expected_md5_checksum <> pg_catalog.lower(p_md5_checksum) then
    raise exception 'Verified provider checksum differs from the analyzed file' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users invited_user where invited_user.id = p_user_id and invited_user.invited_at is not null) then
    raise exception 'Invited account required' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(740031, 1);
  if exists (select 1 from public.games game where game.user_id = p_user_id and game.storage_provider = 'google_drive'
    and game.provider_checksum = pg_catalog.lower(p_md5_checksum)) then
    raise exception 'Game content already exists in this library' using errcode = '23505';
  end if;
  insert into public.games (id,user_id,title,console,file_name,object_key,size_bytes,sha256,storage_provider,provider_file_id,provider_account_id,provider_checksum,game_metadata,cover_provider)
  values (upload.game_id,p_user_id,upload.title,upload.console,upload.file_name,
    'google-drive/' || p_user_id::text || '/' || p_drive_file_id,p_verified_size_bytes,null,'google_drive',p_drive_file_id,
    upload.drive_permission_id,pg_catalog.lower(p_md5_checksum),upload.game_metadata,
    case when upload.game_metadata ? 'icon' then 'nds-rom-icon' else null end);
  update public.drive_upload_sessions set status='completed',updated_at=pg_catalog.clock_timestamp() where id=upload.id;
  return query select upload.game_id,p_verified_size_bytes;
end $$;

alter function public.complete_drive_game_upload(uuid, uuid, text, bigint, text) owner to postgres;
revoke all on function public.complete_drive_game_upload(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.complete_drive_game_upload(uuid, uuid, text, bigint, text) to service_role;
