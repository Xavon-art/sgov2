-- Per-account profile read and avatar lifecycle. Avatar bytes are stored by
-- the existing chunked document pipeline; only the path is kept on the row.

alter table smartgov.accounts add column if not exists avatar_path text;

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
    'canChangeCredentials', (not coalesce(v_account.is_unit_account, false)) or smartgov.budget_is_usg(v_account)
  );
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
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file_type');
  end if;
  if left(v_path, length('avatars/' || v_account.id::text || '/')) <> 'avatars/' || v_account.id::text || '/' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update smartgov.document_uploads
     set confirmed_at = now()
   where storage_path = v_path and uploaded_by = v_account.id;

  update smartgov.accounts set avatar_path = v_path where id = v_account.id;
  return jsonb_build_object('ok', true, 'avatarPath', v_path);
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
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  update smartgov.accounts set avatar_path = null where id = v_account.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.get_my_profile(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_my_profile($1); $$;

create or replace function public.set_my_avatar(p_session_token text, p_storage_path text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_my_avatar($1, $2, $3, $4); $$;

create or replace function public.clear_my_avatar(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.clear_my_avatar($1); $$;

revoke all on function public.get_my_profile(text) from public;
revoke all on function public.set_my_avatar(text, text, text, bigint) from public;
revoke all on function public.clear_my_avatar(text) from public;
grant execute on function public.get_my_profile(text) to anon, authenticated, service_role;
grant execute on function public.set_my_avatar(text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.clear_my_avatar(text) to anon, authenticated, service_role;

alter table smartgov.document_uploads
  alter column requirement_item drop not null;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'write_document_chunk';
  if d is not null and position('10485760' in d) > 0 then
    execute replace(d, '10485760', '26214400');
  end if;
end $$;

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
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  v_prefix := 'avatars/' || v_account.id::text || '/';
  if left(btrim(coalesce(p_storage_path, '')), length(v_prefix)) <> v_prefix then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_original_name is null or length(btrim(p_original_name)) not between 1 and 128
     or position('/' in p_original_name) > 0 or position('\' in p_original_name) > 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file_type');
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;

  insert into smartgov.document_uploads (
    storage_path, organization_id, uploaded_by, requirement_item,
    original_name, mime_type, size_bytes
  ) values (
    btrim(p_storage_path), v_account.organization_id, v_account.id, null,
    btrim(p_original_name), v_mime, p_size_bytes
  );
  return jsonb_build_object('ok', true, 'storagePath', btrim(p_storage_path));
end;
$$;

create or replace function smartgov.get_my_avatar_bytes(p_session_token text, p_storage_path text)
returns bytea
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_oid     bigint;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return null; end if;
  select d.large_object_oid into v_oid
    from smartgov.document_uploads d
   where d.storage_path = p_storage_path
     and d.uploaded_by = v_account.id
     and d.organization_id = v_account.organization_id
     and d.large_object_oid is not null;
  if v_oid is null then return null; end if;
  return lo_get(v_oid::oid);
end;
$$;

create or replace function public.claim_avatar_upload(p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.claim_avatar_upload($1, $2, $3, $4, $5); $$;

create or replace function public.get_my_avatar_bytes(p_session_token text, p_storage_path text)
returns bytea language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_my_avatar_bytes($1, $2); $$;

revoke all on function public.claim_avatar_upload(text, text, text, text, bigint) from public;
revoke all on function public.get_my_avatar_bytes(text, text) from public;
grant execute on function public.claim_avatar_upload(text, text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.get_my_avatar_bytes(text, text) to anon, authenticated, service_role;
