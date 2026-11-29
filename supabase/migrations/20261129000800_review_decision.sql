-- Review pipeline for the assignment feed: under review -> under decision ->
-- approved / denied. A denied submission returns to the LSG as `returned`.
alter table smartgov.task_assignments drop constraint if exists task_assignments_status_check;
alter table smartgov.task_assignments add constraint task_assignments_status_check
check (status = any (array['pending','draft','under_review','under_decision','returned','approved','denied','rejected','overdue','assigned','in_progress','submitted','done']::text[]));
create or replace function smartgov.set_task_stage(
  p_session_token text, p_task_id uuid, p_unit_id uuid, p_stage text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype; v_stage text := lower(trim(coalesce(p_stage,'')));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_stage not in ('under_review','under_decision','returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  update smartgov.task_assignments
     set status = v_stage, updated_by = v_account.id, updated_at = now()
   where task_id = p_task_id and unit_id = p_unit_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.decide_task_response(
  p_session_token text, p_task_id uuid, p_unit_id uuid, p_verdict text, p_note text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype; v_verdict text := lower(trim(coalesce(p_verdict,'')));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_verdict not in ('approved','denied') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if v_verdict = 'denied' and length(btrim(coalesce(p_note,''))) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'note_required');
  end if;
  update smartgov.task_assignments
     set status = v_verdict, note = coalesce(p_note,''), decision_by = v_account.id,
         decision_at = now(), updated_by = v_account.id, updated_at = now()
   where task_id = p_task_id and unit_id = p_unit_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'result', v_verdict);
end;
$$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='list_tasks';
  d := replace(d, E'            ''submittedAt'', ta.submitted_at\n',
                  E'            ''submittedAt'', ta.submitted_at,\n            ''decisionAt'', ta.decision_at,\n            ''decisionNote'', ta.decision_note\n');
  execute d;

  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='task_detail';
  d := replace(d, E'        ''updatedAt'', ta.updated_at,\n',
                  E'        ''updatedAt'', ta.updated_at,\n        ''submittedAt'', ta.submitted_at,\n        ''decisionAt'', ta.decision_at,\n        ''decisionNote'', ta.decision_note,\n');
  execute d;
end $$;

create or replace function public.set_task_stage(p_session_token text, p_task_id uuid, p_unit_id uuid, p_stage text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_task_stage(p_session_token, p_task_id, p_unit_id, p_stage); $$;

create or replace function public.decide_task_response(p_session_token text, p_task_id uuid, p_unit_id uuid, p_verdict text, p_note text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.decide_task_response(p_session_token, p_task_id, p_unit_id, p_verdict, p_note); $$;
