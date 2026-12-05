-- Native structure deletion so Cloudflare Pages can serve the endpoint without
-- proxying to the legacy Netlify function.
--
-- Rules (mirrors the API contract):
--   * USG-side accounts may delete any structure in their organization.
--   * A council may delete its own structure in any status.
--   * Any other account may delete only draft/returned rows.

create or replace function smartgov.delete_gov_structure(
  p_session_token text,
  p_structure_id  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account          smartgov.accounts%rowtype;
  v_struct           smartgov.gov_structures%rowtype;
  v_unit_type        text;
  v_is_usg_side      boolean;
  v_is_usg_structure boolean;
  v_is_own_lsg       boolean;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  select * into v_struct
    from smartgov.gov_structures s
   where s.id = p_structure_id
     and s.organization_id = v_account.organization_id;

  if v_struct.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select gu.unit_type into v_unit_type
    from public.governance_units gu
   where gu.id = v_struct.unit_id;

  v_is_usg_side := v_account.account_kind <> 'lsg';
  v_is_usg_structure :=
    lower(coalesce(v_struct.author_kind, '')) = 'usg'
    or lower(coalesce(v_unit_type, '')) = 'usg';
  v_is_own_lsg :=
    v_account.account_kind = 'lsg'
    and v_struct.unit_id = v_account.unit_id;

  if not (v_is_usg_side or v_is_usg_structure or v_is_own_lsg) then
    if v_struct.status not in ('draft', 'returned') then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  end if;

  delete from smartgov.gov_structures where id = v_struct.id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function smartgov.delete_gov_structure(text, uuid) from public;

create or replace function public.delete_gov_structure(
  p_session_token text,
  p_structure_id  uuid
)
returns jsonb
language sql
security definer
set search_path = public, smartgov
as $$
  select smartgov.delete_gov_structure(p_session_token, p_structure_id);
$$;

revoke all on function public.delete_gov_structure(text, uuid) from public;
grant execute on function public.delete_gov_structure(text, uuid)
  to anon, authenticated, service_role;
