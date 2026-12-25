-- Restore federated LSG unit-account and roster/membership handling that the
-- unitary invite-permissions migration dropped, while keeping position titles
-- and per-module permission grants on both governance models.

create or replace function smartgov.create_invite(
  p_session_token text,
  p_email text,
  p_campus_name text,
  p_unit_type text,
  p_unit_id uuid default null,
  p_position_id uuid default null,
  p_position_title text default '',
  p_permissions jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_raw text := encode(extensions.gen_random_bytes(24), 'hex');
  v_unit public.unit_type := 'lsg';
  v_invite_id uuid;
  v_org_name text;
  v_roster_id uuid;
  v_membership_id uuid;
  v_model text;
  v_root uuid;
  v_is_unit boolean := false;
  v_resolved_unit_id uuid := p_unit_id;
  v_campus text := trim(coalesce(p_campus_name, ''));
  v_perms jsonb := coalesce(p_permissions, '[]'::jsonb);
  v_perm text;
  v_allowed text[] := array['can_invite','budget.read','budget.write','submissions.read','submissions.write','org.read','org.write','settings.read','settings.write'];
  v_expires_at timestamptz := now() + interval '14 days';
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.account_scope <> 'owner'
     and not smartgov.is_central_manager(v_account)
     and not exists (
       select 1 from smartgov.account_permissions ap
        where ap.account_id = v_account.id
          and ap.organization_id = v_account.organization_id
          and ap.permission in ('can_invite', 'org.write')
     ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;
  if v_email = '' or position('@' in v_email) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_email');
  end if;
  if not smartgov.consume_rate_limit('invite:session:' || v_account.id::text, 30, interval '1 hour')
     or not smartgov.consume_rate_limit('invite:email:' || v_email, 5, interval '1 hour') then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  if exists (select 1 from smartgov.accounts a where lower(a.email) = v_email) then
    return jsonb_build_object('ok', false, 'reason', 'already_registered');
  end if;

  if jsonb_typeof(v_perms) <> 'array' then
    v_perms := '[]'::jsonb;
  end if;
  for v_perm in select jsonb_array_elements_text(v_perms) loop
    if not (v_perm = any(v_allowed)) then
      return jsonb_build_object('ok', false, 'reason', 'unknown_permission');
    end if;
  end loop;
  v_perms := (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements_text(v_perms) as t(x));

  if p_unit_type in ('lsg', 'college', 'campus', 'council', 'department') then
    v_unit := p_unit_type::public.unit_type;
  end if;

  if p_unit_id is null and p_position_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select o.governance_model::text into v_model
    from public.organizations o where o.id = v_account.organization_id;
  v_root := smartgov.gov_root_unit(v_account.organization_id);

  -- Auto-resolve campus_name to a unit: look up existing unit by name (case-insensitive)
  if v_resolved_unit_id is null and v_campus <> '' then
    if exists (
      select 1 from public.governance_units gu
       where gu.organization_id = v_account.organization_id
         and lower(btrim(gu.name)) = lower(btrim(v_campus))
    ) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_unit_name');
    end if;
    select gu.id into v_resolved_unit_id
      from public.governance_units gu
     where gu.organization_id = v_account.organization_id
       and lower(btrim(gu.name)) = lower(v_campus)
     limit 1;

    if v_resolved_unit_id is null then
      begin
        perform smartgov.add_unit(p_session_token, v_campus, 'lsg');
        select gu.id into v_resolved_unit_id
          from public.governance_units gu
         where gu.organization_id = v_account.organization_id
           and lower(btrim(gu.name)) = lower(v_campus)
         limit 1;
      exception when others then
        v_resolved_unit_id := null;
      end;
    end if;
  end if;

  v_is_unit := coalesce(v_resolved_unit_id is not null and (v_root is null or v_resolved_unit_id <> v_root), false);

  if v_resolved_unit_id is not null then
    if not exists (
      select 1 from public.governance_units gu
       where gu.id = v_resolved_unit_id and gu.organization_id = v_account.organization_id
    ) or (
      p_position_id is not null
      and not exists (
        select 1 from smartgov.org_positions op
         where op.id = p_position_id and op.organization_id = v_account.organization_id
      )
    ) then
      return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;

    if v_campus <> '' then
      update public.governance_units
         set address = coalesce(nullif(address, ''), v_campus)
       where id = v_resolved_unit_id
         and organization_id = v_account.organization_id;
    end if;

    -- A council may hold only one unit account; a further invitee joins as an officer.
    if v_is_unit and exists (
      select 1 from smartgov.accounts a
       where a.unit_id = v_resolved_unit_id
         and coalesce(a.is_unit_account, false)
         and a.status in ('active', 'pending')
    ) then
      v_is_unit := false;
    end if;

    if p_position_id is not null then
      if not exists (
        select 1 from smartgov.unit_positions up
         where up.unit_id = v_resolved_unit_id and up.position_id = p_position_id
      ) then
        return jsonb_build_object('ok', false, 'reason', 'seat_not_enabled');
      end if;
      if exists (
        select 1 from smartgov.unit_memberships m
         where m.unit_id = v_resolved_unit_id and m.position_id = p_position_id and m.end_date is null
      ) then
        return jsonb_build_object('ok', false, 'reason', 'seat_occupied');
      end if;
    end if;
  end if;

  update smartgov.invites
     set status = 'revoked'
   where organization_id = v_account.organization_id
     and lower(email) = v_email
     and status = 'pending';

  insert into smartgov.invites (
    organization_id, email, campus_name, unit_type, unit_id, position_id,
    token_hash, invited_by, expires_at, is_unit_account,
    position_title, permission_grants
  )
  values (
    v_account.organization_id, v_email, v_campus,
    v_unit, v_resolved_unit_id, p_position_id,
    smartgov.sha256(v_raw), v_account.display_name, v_expires_at, v_is_unit,
    trim(coalesce(p_position_title, '')), v_perms
  )
  returning id into v_invite_id;

  if v_resolved_unit_id is not null then
    insert into smartgov.roster (organization_id, full_name, email)
    values (v_account.organization_id, v_email, v_email)
    on conflict (organization_id, lower(email)) do update set email = excluded.email
    returning id into v_roster_id;

    if not exists (
      select 1 from smartgov.unit_memberships m
       where m.unit_id = v_resolved_unit_id
         and m.roster_id = v_roster_id
         and m.position_id is not distinct from p_position_id
         and m.end_date is null
    ) then
      insert into smartgov.unit_memberships (roster_id, unit_id, position_id)
      values (v_roster_id, v_resolved_unit_id, p_position_id)
      returning id into v_membership_id;
    end if;
  end if;

  select o.name into v_org_name
    from public.organizations o where o.id = v_account.organization_id;

  return jsonb_build_object(
    'ok', true,
    'token', v_raw,
    'inviteId', v_invite_id,
    'email', v_email,
    'unitId', v_resolved_unit_id,
    'isUnitAccount', v_is_unit,
    'governanceModel', v_model,
    'organizationName', v_org_name,
    'universityName', v_account.university_name,
    'campusName', v_campus,
    'rosterId', v_roster_id,
    'membershipId', v_membership_id,
    'positionTitle', trim(coalesce(p_position_title, '')),
    'permissions', v_perms,
    'expiresAt', v_expires_at
  );
end;
$$;
revoke all on function smartgov.create_invite(text, text, text, text, uuid, uuid, text, jsonb) from public, anon, authenticated;

-- Single 8-arg entry point with defaults covers both legacy 6-arg and new 8-arg calls.
drop function if exists smartgov.create_invite(text, text, text, text, uuid, uuid);

create or replace function smartgov.accept_invite(p_token text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_invite smartgov.invites%rowtype;
  v_target smartgov.accounts%rowtype;
  v_account_id uuid;
  v_kind smartgov.account_kind;
  v_org_name text;
  v_university text;
  v_model text;
  v_root uuid;
  v_is_unit boolean;
  v_perm text;
begin
  if p_token is null or p_token = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_invite');
  end if;
  if p_password is null or length(p_password) < 8 then
    return jsonb_build_object('ok', false, 'reason', 'weak_password');
  end if;

  select i.* into v_invite
    from smartgov.invites i
   where i.token_hash = smartgov.sha256(p_token)
     and i.status = 'pending'
     and i.expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid_invite');
  end if;

  if v_invite.handover_account_id is not null then
    select * into v_target
      from smartgov.accounts
     where id = v_invite.handover_account_id
       and organization_id = v_invite.organization_id;
    if v_target.id is null or v_target.status not in ('suspended', 'pending') then
      return jsonb_build_object('ok', false, 'reason', 'invalid_invite');
    end if;
    if exists (
      select 1 from smartgov.accounts a
       where lower(a.email) = lower(v_invite.email) and a.id <> v_target.id
    ) then
      return jsonb_build_object('ok', false, 'reason', 'already_registered');
    end if;
    update smartgov.accounts
       set email = v_invite.email,
           password_hash = smartgov.hash_password(p_password),
           display_name = v_invite.email,
           position_title = coalesce(nullif(trim(coalesce(v_invite.position_title, '')), ''), position_title),
           status = 'pending',
           otp_hash = null,
           otp_expires_at = null,
           otp_attempts = 0
     where id = v_target.id;
    for v_perm in select jsonb_array_elements_text(coalesce(v_invite.permission_grants, '[]'::jsonb)) loop
      insert into smartgov.account_permissions (organization_id, account_id, permission, granted_by)
      values (v_invite.organization_id, v_target.id, v_perm, null)
      on conflict (account_id, permission) do nothing;
    end loop;
    select coalesce(o.name, '') into v_org_name
      from public.organizations o where o.id = v_invite.organization_id;
    return jsonb_build_object(
      'ok', true,
      'accountId', v_target.id,
      'email', v_invite.email,
      'accountKind', v_target.account_kind,
      'campusName', v_target.campus_name,
      'organizationName', v_org_name,
      'universityName', v_target.university_name,
      'positionTitle', coalesce(nullif(trim(coalesce(v_invite.position_title, '')), ''), v_target.position_title),
      'permissions', coalesce(v_invite.permission_grants, '[]'::jsonb),
      'handover', true
    );
  end if;

  if exists (select 1 from smartgov.accounts a where lower(a.email) = v_invite.email) then
    return jsonb_build_object('ok', false, 'reason', 'already_registered');
  end if;

  select o.governance_model::text, coalesce(o.name, ''), coalesce(o.university_name, '')
    into v_model, v_org_name, v_university
    from public.organizations o where o.id = v_invite.organization_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid_invite');
  end if;

  v_root := smartgov.gov_root_unit(v_invite.organization_id);
  v_is_unit := coalesce(v_invite.is_unit_account, false)
               or coalesce(
                 v_invite.unit_id is not null and (v_root is null or v_invite.unit_id <> v_root),
                 false
               );

  if v_is_unit then
    v_kind := 'lsg';
  elsif coalesce(v_model, '') = 'unitary' then
    v_kind := 'central';
  else
    v_kind := 'usg';
  end if;

  insert into smartgov.accounts (
    email, password_hash, display_name, account_kind, account_scope,
    organization_id, university_name, campus_name, status,
    unit_id, governance_model, is_unit_account, position_title
  )
  values (
    v_invite.email, smartgov.hash_password(p_password), v_invite.email,
    v_kind, 'invited', v_invite.organization_id, v_university,
    v_invite.campus_name, 'pending',
    case when v_is_unit then v_invite.unit_id else null end,
    v_model::public.governance_model, v_is_unit,
    trim(coalesce(v_invite.position_title, ''))
  )
  returning id into v_account_id;

  for v_perm in select jsonb_array_elements_text(coalesce(v_invite.permission_grants, '[]'::jsonb)) loop
    insert into smartgov.account_permissions (organization_id, account_id, permission, granted_by)
    values (v_invite.organization_id, v_account_id, v_perm, null)
    on conflict (account_id, permission) do nothing;
  end loop;

  update smartgov.roster
     set account_id = v_account_id
   where organization_id = v_invite.organization_id
     and lower(email) = lower(v_invite.email);

  return jsonb_build_object(
    'ok', true,
    'accountId', v_account_id,
    'email', v_invite.email,
    'accountKind', v_kind,
    'campusName', v_invite.campus_name,
    'organizationName', v_org_name,
    'universityName', v_university,
    'unitId', case when v_is_unit then v_invite.unit_id else null end,
    'governanceModel', v_model,
    'isUnitAccount', v_is_unit,
    'positionTitle', trim(coalesce(v_invite.position_title, '')),
    'permissions', coalesce(v_invite.permission_grants, '[]'::jsonb)
  );
end;
$$;
revoke all on function smartgov.accept_invite(text, text) from public, anon, authenticated;

create or replace function smartgov.list_invites(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_rows jsonb;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if v_account.account_scope <> 'owner' or v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'email', i.email,
    'campusName', i.campus_name,
    'unitType', i.unit_type,
    'unitId', i.unit_id,
    'isUnitAccount', i.is_unit_account,
    'positionId', i.position_id,
    'status', i.status,
    'invitedBy', i.invited_by,
    'createdAt', i.created_at,
    'activatedAt', i.activated_at,
    'expiresAt', i.expires_at,
    'positionTitle', coalesce(i.position_title, ''),
    'permissions', coalesce(i.permission_grants, '[]'::jsonb)
  ) order by i.created_at desc), '[]'::jsonb) into v_rows
  from smartgov.invites i
  where i.organization_id = v_account.organization_id and i.status <> 'revoked';
  return jsonb_build_object('ok', true, 'invites', v_rows);
end;
$$;
revoke all on function smartgov.list_invites(text) from public, anon, authenticated;

create or replace function public.create_invite(
  p_session_token text, p_email text, p_campus_name text, p_unit_type text,
  p_unit_id uuid default null, p_position_id uuid default null,
  p_position_title text default '', p_permissions jsonb default '[]'::jsonb
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.create_invite(
    p_session_token::text, p_email::text, p_campus_name::text, p_unit_type::text,
    p_unit_id::uuid, p_position_id::uuid, p_position_title::text, p_permissions::jsonb
  );
$$;
revoke all on function public.create_invite(text, text, text, text, uuid, uuid, text, jsonb) from public;
grant execute on function public.create_invite(text, text, text, text, uuid, uuid, text, jsonb) to anon, authenticated;

drop function if exists public.create_invite(text, text, text, text, uuid, uuid);

create or replace function public.accept_invite(p_token text, p_password text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.accept_invite(p_token, p_password); $$;
revoke all on function public.accept_invite(text, text) from public;
grant execute on function public.accept_invite(text, text) to anon, authenticated;

create or replace function public.list_invites(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.list_invites(p_session_token); $$;
revoke all on function public.list_invites(text) from public;
grant execute on function public.list_invites(text) to anon, authenticated;
