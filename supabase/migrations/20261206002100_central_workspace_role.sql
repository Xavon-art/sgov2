-- Centralized accounts all work in the same council workspace; their granted
-- module permissions decide what they may see/do.
create or replace function smartgov.account_workspace_role(p_session_token text)
returns jsonb language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp as $$
declare
  v_account smartgov.accounts%rowtype;
  v_perms   text[];
  v_unit    uuid;
  v_unitname text;
  v_is_org  boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  v_perms := smartgov.permissions_for(v_account);
  v_is_org := v_account.account_scope = 'owner'
           or v_account.account_kind in ('usg','central')
           or smartgov.is_org_reviewer(v_account.id, v_account.organization_id);
  select t.u into v_unit from (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) as u) t order by t.u limit 1;
  select gu.name into v_unitname from public.governance_units gu where gu.id = v_unit;
  return jsonb_build_object('ok', true, 'side', case when v_is_org then 'usg' else 'lsg' end,
    'isAdmin', v_account.account_scope = 'owner',
    'canInvite', v_account.account_scope = 'owner' or 'can_invite' = any (v_perms) or 'org.write' = any (v_perms),
    'permissions', to_jsonb(v_perms), 'positionTitle', coalesce(v_account.position_title,''),
    'unitId', v_unit, 'unitName', v_unitname, 'accountScope', v_account.account_scope, 'accountKind', v_account.account_kind);
end; $$;
create or replace function public.account_workspace_role(p_session_token text)
returns jsonb language sql security definer set search_path = public, extensions, smartgov, pg_temp as $$
  select smartgov.account_workspace_role(p_session_token);
$$;
revoke all on function public.account_workspace_role(text) from public;
grant execute on function public.account_workspace_role(text) to anon, authenticated;
