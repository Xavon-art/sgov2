-- 20261205000000_add_profile_settings.sql
-- Add profile_picture, theme_color, and theme_mode columns to accounts table.

alter table smartgov.accounts add column if not exists profile_picture text;
alter table smartgov.accounts add column if not exists theme_color text default '#16324f';
alter table smartgov.accounts add column if not exists theme_mode text default 'light';

-- Update the public.get_my_profile function to include the new columns.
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
    'profilePicture', v_account.profile_picture,
    'themeColor', v_account.theme_color,
    'themeMode', v_account.theme_mode,
    'canChangeCredentials', (not coalesce(v_account.is_unit_account, false)) or smartgov.budget_is_usg(v_account)
  );
end;
$$;

-- Update the public.set_my_avatar function to also accept and save profile_picture path.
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

  update smartgov.accounts set avatar_path = v_path, profile_picture = v_path where id = v_account.id;
  return jsonb_build_object('ok', true, 'avatarPath', v_path, 'profilePicture', v_path);
end;
$$;

-- Update the public.clear_my_avatar function to also clear profile_picture.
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
  update smartgov.accounts set avatar_path = null, profile_picture = null where id = v_account.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- Grant permissions for the new functions
revoke all on function smartgov.get_my_profile(text) from public;
revoke all on function smartgov.set_my_avatar(text, text, text, bigint) from public;
revoke all on function smartgov.clear_my_avatar(text) from public;
grant execute on function smartgov.get_my_profile(text) to anon, authenticated, service_role;
grant execute on function smartgov.set_my_avatar(text, text, text, bigint) to anon, authenticated, service_role;
grant execute on function smartgov.clear_my_avatar(text) to anon, authenticated, service_role;

-- New function to save appearance settings (theme_color and theme_mode)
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
  v_valid_modes constant text[] := array['light', 'dark', 'system'];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  -- Validate theme_mode
  if not (p_theme_mode = any(v_valid_modes)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_theme_mode');
  end if;

  -- Validate theme_color is a valid hex color
  if p_theme_color !~ '^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_theme_color');
  end if;

  update smartgov.accounts set theme_color = p_theme_color, theme_mode = p_theme_mode where id = v_account.id;
  return jsonb_build_object('ok', true, 'themeColor', p_theme_color, 'themeMode', p_theme_mode);
end;
$$;

-- Public wrapper for set_user_appearance
create or replace function public.set_user_appearance(
  p_session_token text,
  p_theme_color text,
  p_theme_mode text
)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_user_appearance($1, $2, $3); $$;

revoke all on function public.set_user_appearance(text, text, text) from public;
grant execute on function public.set_user_appearance(text, text, text) to anon, authenticated;

-- Also update the account_workspace function to include the new columns
create or replace function smartgov.account_workspace(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_org    public.organizations%rowtype;
  v_total  bigint;
  v_pending bigint;
  v_active bigint;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.organization_id is not null then
    select * into v_org
    from public.organizations o
    where o.id = v_account.organization_id;
  end if;

  select
    count(*),
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'activated')
  into v_total, v_pending, v_active
  from smartgov.invites i
  where i.organization_id = v_account.organization_id
    and i.status <> 'revoked';

  return jsonb_build_object(
    'ok', true,
    'email', v_account.email,
    'displayName', v_account.display_name,
    'accountKind', v_account.account_kind,
    'accountScope', v_account.account_scope,
    'universityName', coalesce(v_org.university_name, v_account.university_name),
    'campusName', v_account.campus_name,
    'organizationName', coalesce(v_org.name, ''),
    'charterNumber', coalesce(v_org.charter_number, ''),
    'academicYear', coalesce(v_org.academic_year, ''),
    'accent', coalesce(v_org.accent, '#16324f'),
    'governanceModel', v_org.governance_model,
    'inviteCount', v_total,
    'pendingCount', v_pending,
    'activatedCount', v_active,
    'profilePicture', v_account.profile_picture,
    'themeColor', v_account.theme_color,
    'themeMode', v_account.theme_mode
  );
end;
$$;

notify pgrst, 'reload schema';