-- 20261206000100_profile_avatar_any_image_10mb.sql
-- Allow common image formats (including GIF) and raise avatar limit to 10MB.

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
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif', 'image/tiff') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file_type');
  end if;
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 10485760 then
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
  if coalesce(p_size_bytes, 0) < 1 or p_size_bytes > 10485760 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif', 'image/tiff') then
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

-- refresh public wrappers (signatures unchanged)
create or replace function public.claim_avatar_upload(p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.claim_avatar_upload($1, $2, $3, $4, $5); $$;

create or replace function public.set_my_avatar(p_session_token text, p_storage_path text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_my_avatar($1, $2, $3, $4); $$;

grant execute on function public.claim_avatar_upload(text, text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.set_my_avatar(text, text, text, bigint) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
