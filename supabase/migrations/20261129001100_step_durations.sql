-- Per-step durations for the review pipeline.
--
-- `review_opened_at` already existed; `decision_started_at` is new so the
-- Requirements tracker can show how long an assignment sat in each step.
alter table smartgov.task_assignments
  add column if not exists decision_started_at timestamptz;

create or replace function smartgov.set_task_stage(p_session_token text, p_task_id uuid, p_unit_id uuid, p_stage text)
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
     set status = v_stage,
         review_opened_at = case when v_stage = 'under_review' then now() else review_opened_at end,
         review_opened_by = case when v_stage = 'under_review' then v_account.id else review_opened_by end,
         decision_started_at = case when v_stage = 'under_decision' then now() else decision_started_at end,
         updated_by = v_account.id,
         updated_at = now()
   where task_id = p_task_id and unit_id = p_unit_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='submit_for_review';
  d := replace(d, E'      review_opened_at = null,\n', E'      review_opened_at = null,\n      decision_started_at = null,\n');
  execute d;
end $$;

-- Expose both timestamps to the feed and the detail page.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='list_tasks';
  d := replace(d, E'            ''submittedAt'', ta.submitted_at,\n',
                  E'            ''submittedAt'', ta.submitted_at,\n            ''reviewStartedAt'', ta.review_opened_at,\n            ''decisionStartedAt'', ta.decision_started_at,\n');
  execute d;
end $$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='task_detail';
  d := replace(d, E'        ''submittedAt'', ta.submitted_at,\n',
                  E'        ''submittedAt'', ta.submitted_at,\n        ''reviewStartedAt'', ta.review_opened_at,\n        ''decisionStartedAt'', ta.decision_started_at,\n');
  execute d;
end $$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='list_unit_tasks';
  d := replace(d, E'      ''submitted_at'', ta.submitted_at,\n',
                  E'      ''submitted_at'', ta.submitted_at,\n      ''review_started_at'', ta.review_opened_at,\n      ''decision_started_at'', ta.decision_started_at,\n');
  execute d;
end $$;
