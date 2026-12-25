-- Unitary invite: position + per-module permissions (none/read/read-write).
alter table smartgov.invites
  add column if not exists position_title text not null default '',
  add column if not exists permission_grants jsonb not null default '[]'::jsonb;
alter table smartgov.accounts
  add column if not exists position_title text not null default '';

alter table smartgov.account_permissions drop constraint if exists account_permissions_known;
alter table smartgov.account_permissions
  add constraint account_permissions_known check (permission in (
    'can_invite',
    'budget.read','budget.write',
    'submissions.read','submissions.write',
    'org.read','org.write',
    'settings.read','settings.write'
  ));

create or replace function smartgov.create_invite(
  p_session_token text,
  p_email          text,
  p_campus_name    text,
  p_unit_type      text,
  p_unit_id        uuid default null,
  p_position_id    uuid default null,
  p_position_title text default '',
  p_permissions    jsonb default '[]'::jsonb
)
returns jsonb language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp as $$
declare
  v_account  smartgov.accounts%rowtype;
  v_email    text := lower(trim(coalesce(p_email, '')));
  v_raw      text := encode(extensions.gen_random_bytes(24), 'hex');
  v_unit     public.unit_type := 'lsg';
  v_invite_id uuid;
  v_org_name text;
  v_perms    jsonb := coalesce(p_permissions, '[]'::jsonb);
  v_perm     text;
  v_allowed  text[] := array['can_invite','budget.read','budget.write','submissions.read','submissions.write','org.read','org.write','settings.read','settings.write'];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if v_account.account_scope <> 'owner' then
    if not exists (select 1 from smartgov.account_permissions ap where ap.account_id = v_account.id and ap.permission in ('can_invite','org.write') and ap.organization_id = v_account.organization_id) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  end if;
  if v_account.organization_id is null then return jsonb_build_object('ok', false, 'reason', 'no_organization'); end if;
  if v_email = '' or position('@' in v_email) = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_email'); end if;
  if exists (select 1 from smartgov.accounts a where lower(a.email) = v_email) then return jsonb_build_object('ok', false, 'reason', 'already_registered'); end if;
  if p_unit_type in ('lsg', 'college', 'campus', 'council') then v_unit := p_unit_type::public.unit_type; end if;
  if jsonb_typeof(v_perms) <> 'array' then v_perms := '[]'::jsonb; end if;
  for v_perm in select jsonb_array_elements_text(v_perms) loop
    if not (v_perm = any(v_allowed)) then return jsonb_build_object('ok', false, 'reason', 'unknown_permission'); end if;
  end loop;
  update smartgov.invites set status = 'revoked'
   where organization_id = v_account.organization_id and lower(email) = v_email and status = 'pending';
  insert into smartgov.invites (organization_id, email, campus_name, unit_type, token_hash, invited_by, expires_at, position_title, permission_grants)
  values (v_account.organization_id, v_email, trim(coalesce(p_campus_name, '')), v_unit, smartgov.sha256(v_raw), v_account.display_name, now() + interval '14 days', trim(coalesce(p_position_title,'')),
    (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements_text(v_perms) as t(x)))
  returning id into v_invite_id;
  select o.name into v_org_name from public.organizations o where o.id = v_account.organization_id;
  return jsonb_build_object('ok', true,'token', v_raw,'inviteId', v_invite_id,'email', v_email,'organizationName', v_org_name,'universityName', v_account.university_name,'expiresAt', (now() + interval '14 days'));
end; $$;

create or replace function smartgov.accept_invite(p_token text, p_password text)
returns jsonb language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp as $$
declare
  v_invite    smartgov.invites%rowtype;
  v_account_id uuid;
  v_kind      smartgov.account_kind;
  v_org_name  text;
  v_university text;
  v_perm      text;
begin
  if p_token is null or p_token = '' then return jsonb_build_object('ok', false, 'reason', 'invalid_invite'); end if;
  if p_password is null or length(p_password) < 8 then return jsonb_build_object('ok', false, 'reason', 'weak_password'); end if;
  select i.* into v_invite from smartgov.invites i where i.token_hash = smartgov.sha256(p_token) and i.status = 'pending' and i.expires_at > now();
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_invite'); end if;
  if exists (select 1 from smartgov.accounts a where lower(a.email) = v_invite.email) then return jsonb_build_object('ok', false, 'reason', 'already_registered'); end if;
  select case when o.governance_model = 'unitary' then 'central'::smartgov.account_kind else 'usg'::smartgov.account_kind end,
         coalesce(o.name, ''), coalesce(o.university_name, '')
    into v_kind, v_org_name, v_university from public.organizations o where o.id = v_invite.organization_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_invite'); end if;
  insert into smartgov.accounts (email, password_hash, display_name, account_kind, account_scope, organization_id, university_name, campus_name, status, position_title)
  values (v_invite.email, smartgov.hash_password(p_password), v_invite.email, v_kind, 'invited', v_invite.organization_id, v_university, v_invite.campus_name, 'pending', coalesce(v_invite.position_title,''))
  returning id into v_account_id;
  for v_perm in select jsonb_array_elements_text(coalesce(v_invite.permission_grants,'[]'::jsonb)) loop
    insert into smartgov.account_permissions (organization_id, account_id, permission, granted_by)
    values (v_invite.organization_id, v_account_id, v_perm, null) on conflict (account_id, permission) do nothing;
  end loop;
  return jsonb_build_object('ok', true,'accountId', v_account_id,'email', v_invite.email,'accountKind', v_kind,'campusName', v_invite.campus_name,'organizationName', v_org_name,'universityName', v_university,'positionTitle', coalesce(v_invite.position_title,''));
end; $$;

create or replace function smartgov.list_invites(p_session_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, smartgov, pg_temp as $$
declare v_account smartgov.accounts%rowtype; v_rows jsonb; begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if v_account.account_scope <> 'owner' or v_account.organization_id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,'email', i.email,'campusName', i.campus_name,'unitType', i.unit_type,'status', i.status,
    'invitedBy', i.invited_by,'createdAt', i.created_at,'activatedAt', i.activated_at,'expiresAt', i.expires_at,
    'positionTitle', coalesce(i.position_title,''), 'permissions', coalesce(i.permission_grants,'[]'::jsonb)
  ) order by i.created_at desc), '[]'::jsonb) into v_rows
  from smartgov.invites i where i.organization_id = v_account.organization_id and i.status <> 'revoked';
  return jsonb_build_object('ok', true, 'invites', v_rows);
end; $$;

create or replace function smartgov.account_workspace_role(p_session_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, smartgov, pg_temp as $$
declare v_account smartgov.accounts%rowtype; v_perms text[]; v_unit uuid; v_unitname text; v_is_org boolean; begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  v_perms := smartgov.permissions_for(v_account);
  v_is_org := v_account.account_scope = 'owner' or smartgov.is_org_reviewer(v_account.id, v_account.organization_id);
  select t.u into v_unit from (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) as u) t order by t.u limit 1;
  select gu.name into v_unitname from public.governance_units gu where gu.id = v_unit;
  return jsonb_build_object('ok', true, 'side', case when v_is_org then 'usg' else 'lsg' end,
    'isAdmin', v_account.account_scope = 'owner',
    'canInvite', v_account.account_scope = 'owner' or 'can_invite' = any (v_perms) or 'org.write' = any (v_perms),
    'permissions', to_jsonb(v_perms), 'positionTitle', coalesce(v_account.position_title,''),
    'unitId', v_unit, 'unitName', v_unitname, 'accountScope', v_account.account_scope, 'accountKind', v_account.account_kind);
end; $$;

create or replace function public.create_invite(p_session_token text, p_email text, p_campus_name text, p_unit_type text, p_unit_id uuid default null, p_position_id uuid default null, p_position_title text default '', p_permissions jsonb default '[]'::jsonb)
returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$
  select smartgov.create_invite(p_session_token,p_email,p_campus_name,p_unit_type,p_unit_id,p_position_id,p_position_title,p_permissions);
$$;
revoke all on function public.create_invite(text,text,text,text,uuid,uuid,text,jsonb) from public;
grant execute on function public.create_invite(text,text,text,text,uuid,uuid,text,jsonb) to anon, authenticated;
create or replace function public.create_invite(p_session_token text, p_email text, p_campus_name text, p_unit_type text, p_unit_id uuid default null, p_position_id uuid default null)
returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$
  select smartgov.create_invite(p_session_token,p_email,p_campus_name,p_unit_type,p_unit_id,p_position_id,'','[]'::jsonb);
$$;
revoke all on function public.create_invite(text,text,text,text,uuid,uuid) from public;
grant execute on function public.create_invite(text,text,text,text,uuid,uuid) to anon, authenticated;
create or replace function public.accept_invite(p_token text, p_password text) returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$ select smartgov.accept_invite(p_token,p_password); $$;
revoke all on function public.accept_invite(text,text) from public; grant execute on function public.accept_invite(text,text) to anon, authenticated;
create or replace function public.list_invites(p_session_token text) returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$ select smartgov.list_invites(p_session_token); $$;
revoke all on function public.list_invites(text) from public; grant execute on function public.list_invites(text) to anon, authenticated;
create or replace function public.account_workspace_role(p_session_token text) returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$ select smartgov.account_workspace_role(p_session_token); $$;
revoke all on function public.account_workspace_role(text) from public; grant execute on function public.account_workspace_role(text) to anon, authenticated;
