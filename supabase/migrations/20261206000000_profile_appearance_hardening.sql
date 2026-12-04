-- 20261206000000_profile_appearance_hardening.sql
-- Hardens profile picture + appearance settings to match product spec:
-- - JPG/JPEG/PNG/WEBP only, max 2MB
-- - per-user theme_color/theme_mode persisted on smartgov.accounts
-- - old avatar upload/blob cleaned up on replace/clear
-- - stable RPC surface for profile/appearance

alter table smartgov.accounts add column if not exists avatar_path text;
alter table smartgov.accounts add column if not exists profile_picture text;
alter table smartgov.accounts add column if not exists theme_color text default '#16324f';
alter table smartgov.accounts add column if not exists theme_mode text default 'light';

-- Backfill profile_picture from avatar_path when missing.
update smartgov.accounts
   set profile_picture = avatar_path
 where profile_picture is null and avatar_path is not null;

create or replace function smartgov.get_my_profile(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  return jsonb_build_object(
    'ok', true,
    'displayName', v_account.display_name,
    'fullName', coalesce(v_account.full_name, ''),
    'campusDepartment', coalesce(v_account.campus_department, ''),
    'program', coalesce(v_account.program, ''),
    'position', coalesce(v_account.position, ''),
    'email', v_account.email,
    'avatarPath', v_account.avatar_path,
    'profilePicture', coalesce(v_account.profile_picture, v_account.avatar_path),
    'themeColor', coalesce(v_account.theme_color, '#16324f'),
    'themeMode', coalesce(v_account.theme_mode, 'light'),
    'canChangeCredentials', (not coalesce(v_account.is_unit_account, false)) or smartgov.budget_is_usg(v_account)
  );
end;
$$;

-- Internal helper: delete a stored avatar upload (bytes + row) owned by account.
create or replace function smartgov.delete_my_avatar_file(
  p_account_id uuid,
  p_organization_id uuid,
  p_storage_path text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_oid bigint;
  v_path text := btrim(coalesce(p_storage_path, ''));
begin
  if v_path = '' then
    return;
  end if;
  if left(v_path, length('avatars/' || p_account_id::text || '/')) <> 'avatars/' || p_account_id::text || '/' then
    return;
  end if;

  select d.large_object_oid into v_oid
    from smartgov.document_uploads d
   where d.storage_path = v_path
     and d.uploaded_by = p_account_id
     and d.organization_id = p_organization_id
   for update;

  if v_oid is not null then
    begin
      perform lo_unlink(v_oid::oid);
    exception when others then
      -- best-effort cleanup; row removal below still prevents reuse
      null;
    end;
  end if;

  delete from smartgov.document_uploads d
   where d.storage_path = v_path
     and d.uploaded_by = p_account_id
     and d.organization_id = p_organization_id;
end;
$$;

create or replace function smartgov.claim_avatar_upload(
  p_session_token text,
  p_storage_path text,
  p_original_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_prefix  text;
  v_mime    text := lower(btrim(coalesce(p_mime_type, '')));
  v_path    text := btrim(coalesce(p_storage_path, ''));
  v_name    text := btrim(coalesce(p_original_name, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  v_prefix := 'avatars/' || v_account.id::text || '/';
  if left(v_path, length(v_prefix)) <> v_prefix then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_name = '' or length(v_name) > 128
     or position('/' in v_name) > 0 or position(chr(92) in v_name) > 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file_type');
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 2097152 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;

  insert into smartgov.document_uploads (
    storage_path, organization_id, uploaded_by, requirement_item,
    original_name, mime_type, size_bytes
  ) values (
    v_path, v_account.organization_id, v_account.id, null,
    v_name, v_mime, p_size_bytes
  );

  return jsonb_build_object('ok', true, 'storagePath', v_path);
end;
$$;

create or replace function smartgov.set_my_avatar(
  p_session_token text,
  p_storage_path text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_path    text := btrim(coalesce(p_storage_path, ''));
  v_mime    text := lower(btrim(coalesce(p_mime_type, '')));
  v_old     text;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 2097152 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file_type');
  end if;
  if left(v_path, length('avatars/' || v_account.id::text || '/')) <> 'avatars/' || v_account.id::text || '/' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select coalesce(a.profile_picture, a.avatar_path)
    into v_old
    from smartgov.accounts a
   where a.id = v_account.id;

  update smartgov.document_uploads
     set confirmed_at = now()
   where storage_path = v_path and uploaded_by = v_account.id;

  update smartgov.accounts
     set avatar_path = v_path,
         profile_picture = v_path
   where id = v_account.id;

  if v_old is not null and v_old <> v_path then
    perform smartgov.delete_my_avatar_file(v_account.id, v_account.organization_id, v_old);
  end if;

  return jsonb_build_object('ok', true, 'avatarPath', v_path, 'profilePicture', v_path);
end;
$$;

create or replace function smartgov.clear_my_avatar(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_old     text;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  select coalesce(a.profile_picture, a.avatar_path)
    into v_old
    from smartgov.accounts a
   where a.id = v_account.id;

  update smartgov.accounts
     set avatar_path = null,
         profile_picture = null
   where id = v_account.id;

  if v_old is not null then
    perform smartgov.delete_my_avatar_file(v_account.id, v_account.organization_id, v_old);
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.set_user_appearance(
  p_session_token text,
  p_theme_color text,
  p_theme_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_color text := lower(btrim(coalesce(p_theme_color, '')));
  v_mode  text := lower(btrim(coalesce(p_theme_mode, '')));
  v_valid_modes constant text[] := array['light', 'dark', 'system'];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if not (v_mode = any(v_valid_modes)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_theme_mode');
  end if;

  if v_color !~ '^#([a-f0-9]{6})$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_theme_color');
  end if;

  update smartgov.accounts
     set theme_color = v_color,
         theme_mode = v_mode
   where id = v_account.id;

  return jsonb_build_object('ok', true, 'themeColor', v_color, 'themeMode', v_mode);
end;
$$;

-- Public wrappers (idempotent)
create or replace function public.get_my_profile(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_my_profile($1); $$;

create or replace function public.claim_avatar_upload(p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.claim_avatar_upload($1, $2, $3, $4, $5); $$;

create or replace function public.set_my_avatar(p_session_token text, p_storage_path text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_my_avatar($1, $2, $3, $4); $$;

create or replace function public.clear_my_avatar(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.clear_my_avatar($1); $$;

create or replace function public.get_my_avatar_bytes(p_session_token text, p_storage_path text)
returns bytea language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_my_avatar_bytes($1, $2); $$;

create or replace function public.set_user_appearance(p_session_token text, p_theme_color text, p_theme_mode text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_user_appearance($1, $2, $3); $$;

revoke all on function public.get_my_profile(text) from public;
revoke all on function public.claim_avatar_upload(text, text, text, text, bigint) from public;
revoke all on function public.set_my_avatar(text, text, text, bigint) from public;
revoke all on function public.clear_my_avatar(text) from public;
revoke all on function public.get_my_avatar_bytes(text, text) from public;
revoke all on function public.set_user_appearance(text, text, text) from public;

grant execute on function public.get_my_profile(text) to anon, authenticated, service_role;
grant execute on function public.claim_avatar_upload(text, text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.set_my_avatar(text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.clear_my_avatar(text) to anon, authenticated, service_role;
grant execute on function public.get_my_avatar_bytes(text, text) to anon, authenticated, service_role;
grant execute on function public.set_user_appearance(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
