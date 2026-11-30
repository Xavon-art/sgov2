-- USG can file budget for an event it created. The legacy submit_event_budget
-- delegates to the LSG-only RPC, which rejects USG. This wrapper files against
-- the USG root unit and the organization pool.

create or replace function smartgov.public_submit_event_budget(
  p_session_token text, p_event_id uuid, p_title text,
  p_justification text, p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_unit uuid;
  v_period uuid;
  v_budget uuid;
  v_total numeric;
  v_title text := btrim(coalesce(p_title, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if not smartgov.budget_is_usg(v_account) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_event_id is null or length(v_title) < 4 or length(v_title) > 140 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if not exists (
    select 1 from smartgov.events e
     where e.id = p_event_id
       and e.organization_id = v_account.organization_id
       and coalesce(e.status, '') not in ('cancelled', 'rejected')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select gu.id into v_unit
    from public.governance_units gu
   where gu.organization_id = v_account.organization_id
     and gu.unit_type = 'usg'
     and gu.parent_id is null
   order by gu.name
   limit 1;
  if v_unit is null then
    return jsonb_build_object('ok', false, 'reason', 'no_unit');
  end if;

  v_period := smartgov.budget_default_period_id(v_account.organization_id);
  if not smartgov.budget_period_is_open(v_period) then
    return jsonb_build_object('ok', false, 'reason', 'period_closed');
  end if;

  insert into smartgov.budget_requests (
    organization_id, event_id, unit_id, period_id, requested_by,
    title, justification, status
  )
  values (
    v_account.organization_id, p_event_id, v_unit, v_period, v_account.id,
    v_title, btrim(coalesce(p_justification, '')), 'under_review'
  )
  returning id into v_budget;

  v_total := smartgov.budget_write_items(v_budget, p_items);
  if v_total is null or v_total <= 0 then
    delete from smartgov.budget_requests where id = v_budget;
    return jsonb_build_object('ok', false, 'reason', 'invalid_items');
  end if;
  update smartgov.budget_requests set requested_total = v_total where id = v_budget;

  perform smartgov.budget_audit(
    v_account, 'budget_request.submitted', 'budget_request', v_budget,
    jsonb_build_object('eventId', p_event_id, 'periodId', v_period, 'requestedTotal', v_total)
  );
  return jsonb_build_object('ok', true, 'id', v_budget, 'eventId', p_event_id, 'requestedTotal', v_total);
end;
$$;

create or replace function public.public_submit_event_budget(
  p_session_token text, p_event_id uuid, p_title text,
  p_justification text, p_items jsonb
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.public_submit_event_budget($1, $2, $3, $4, $5); $$;

revoke all on function public.public_submit_event_budget(text, uuid, text, text, jsonb) from public;
grant execute on function public.public_submit_event_budget(text, uuid, text, text, jsonb) to anon, authenticated, service_role;
