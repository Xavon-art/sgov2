create or replace function smartgov.review_requirement_answer(
  p_session_token text,
  p_requirement_id uuid,
  p_unit_id uuid,
  p_verdict text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_req smartgov.task_requirements%rowtype;
  v_sub smartgov.task_requirement_submissions%rowtype;
  v_assign smartgov.task_assignments%rowtype;
  v_task smartgov.tasks%rowtype;
  v_note text;
  v_verdict text := lower(trim(coalesce(p_verdict, '')));
  v_required integer;
  v_approved integer;
  v_has_rejected boolean;
  v_has_returned boolean;
  v_item_status text := 'under_review';
  v_unit_name text;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  if v_verdict = 'flagged' then v_verdict := 'rejected'; end if;
  if v_verdict not in ('approved', 'rejected', 'returned') then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;

  v_note := btrim(coalesce(p_note, ''));
  if v_verdict in ('returned', 'rejected') and length(v_note) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'note_required');
  end if;
  if length(v_note) > 2000 then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;

  select rq.* into v_req
    from smartgov.task_requirements rq
    join smartgov.tasks t on t.id = rq.task_id
   where rq.id = p_requirement_id
     and t.organization_id = v_account.organization_id;
  if v_req.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select s.* into v_sub
    from smartgov.task_requirement_submissions s
   where s.requirement_id = p_requirement_id and s.unit_id = p_unit_id;
  if v_sub.requirement_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select ta.* into v_assign
    from smartgov.task_assignments ta
   where ta.task_id = v_req.task_id and ta.unit_id = p_unit_id;
  if v_assign.task_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_assign.status <> 'under_review' then return jsonb_build_object('ok', false, 'reason', 'not_under_review'); end if;

  select t.* into v_task from smartgov.tasks t where t.id = v_req.task_id;
  select gu.name into v_unit_name from public.governance_units gu where gu.id = p_unit_id;

  update smartgov.task_assignments
     set review_opened_at = coalesce(review_opened_at, now()),
         review_opened_by = coalesce(review_opened_by, v_account.id),
         updated_at = now()
   where task_id = v_req.task_id and unit_id = p_unit_id and review_opened_at is null;
  if found then
    perform smartgov.review_timeline_add(
      v_req.task_id, p_unit_id, 'under_review', 'under_review', '', v_account.id,
      v_req.task_id::text || ':' || p_unit_id::text || ':under_review', now()
    );
  end if;

  update smartgov.task_requirement_submissions
     set review_status = v_verdict,
         review_note = v_note,
         reviewed_by = v_account.id,
         reviewed_at = now()
   where requirement_id = p_requirement_id and unit_id = p_unit_id;

  insert into smartgov.task_requirement_reviews
    (requirement_id, unit_id, verdict, note, reviewer_id)
  values
    (p_requirement_id, p_unit_id, v_verdict, v_note, v_account.id);

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values
    (v_task.organization_id, v_account.id, 'task_requirement.reviewed', 'task_requirement', v_req.id,
     jsonb_build_object('taskId', v_req.task_id, 'unitId', p_unit_id, 'verdict', v_verdict, 'note', v_note));

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select distinct a.id, v_task.organization_id, 'task_requirement_' || v_verdict,
         'Requirement ' || v_verdict,
         v_task.title || ' / ' || v_req.label || ' was ' || v_verdict || '.' ||
         case when v_note = '' then '' else ' Remark: ' || v_note end,
         '/lsg/tasks/' || v_req.task_id::text
    from smartgov.unit_memberships m
    join smartgov.roster r on r.id = m.roster_id and r.account_id is not null
    join smartgov.accounts a on a.id = r.account_id
   where m.unit_id = p_unit_id
     and (m.end_date is null or m.end_date >= current_date)
     and a.status = 'active';

  if v_assign.submitted_by is not null then
    insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
    values
      (v_assign.submitted_by, v_task.organization_id, 'task_requirement_' || v_verdict,
       'Requirement ' || v_verdict,
       v_task.title || ' / ' || v_req.label || ' was ' || v_verdict || '.' ||
       case when v_note = '' then '' else ' Remark: ' || v_note end,
       '/lsg/tasks/' || v_req.task_id::text)
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'verdict', v_verdict,
    'itemStatus', v_item_status,
    'unitName', v_unit_name
  );
end;
$$;

create or replace function public.review_requirement_answer(p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_verdict text, p_note text) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.review_requirement_answer($1,$2,$3,$4,$5); $$;

revoke all on function public.review_requirement_answer(text, uuid, uuid, text, text) from public;
grant execute on function public.review_requirement_answer(text, uuid, uuid, text, text) to anon, authenticated, service_role;
