-- Executive reports group proposals by council. `list_proposals` already scopes
-- the rows correctly but only returned the unit name, which is not unique across
-- campuses. Add the stable unit id so the report can join proposals to the
-- budget units without guessing by name.

create or replace function smartgov.list_proposals(p_session_token text)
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
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'status', p.status,
        'authorKind', p.author_kind,
        'activityType', p.activity_type,
        'eventDate', p.event_date,
        'createdAt', p.created_at,
        'programName', (select pr.name from smartgov.programs pr where pr.id = p.program_id),
        'unitId', p.unit_id,
        'unitName', (select u.name from public.governance_units u where u.id = p.unit_id),
        'version', v.maxver,
        'latestDecision', rv.decision,
        'latestRemark', rv.remark
      ) order by p.created_at desc)
      from smartgov.proposals p
      join lateral (
        select max(pv.version_number) as maxver
          from smartgov.proposal_versions pv
         where pv.proposal_id = p.id
      ) v on true
      left join lateral (
        select rev.decision, rev.remark
          from smartgov.reviews rev
          join smartgov.proposal_versions pv2
            on pv2.id = rev.version_id
         where pv2.proposal_id = p.id
           and pv2.version_number = v.maxver
      ) rv on true
      where p.organization_id = v_account.organization_id
        and (
          v_account.account_scope = 'owner'
          or smartgov.is_org_reviewer(v_account.id, v_account.organization_id)
          or p.created_by = v_account.id
          or (p.unit_id is not null and p.unit_id in (
                select u from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u
              ))
        )
    ), jsonb '[]')
  );
end;
$$;

notify pgrst, 'reload schema';
