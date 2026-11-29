-- Submission flow corrections.
--
-- 1. A turned-in assignment lands in `submitted` ("Turned in"), not
--    `under_review`. USG's Review action moves it to `under_review`, which is
--    the status both sides track.
-- 2. A denied assignment can be fixed and resubmitted.
-- 3. A closed post stops accepting new files, not just the turn-in call.
-- 4. The deny reason is stored on the decision note as well as the assignment
--    note so every surface can read it.

create or replace function smartgov.submit_for_review(p_session_token text, p_task_id uuid, p_unit_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $function$
declare
  v_account smartgov.accounts%rowtype;
  v_assignment smartgov.task_assignments%rowtype;
  v_task smartgov.tasks%rowtype;
  v_missing integer := 0;
  v_due_ts timestamptz;
  v_late boolean := false;
  v_submitted_at timestamptz := now();
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.unit_id is null or v_account.unit_id <> p_unit_id then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_assignment
  from smartgov.task_assignments
  where task_id = p_task_id and unit_id = p_unit_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_assigned');
  end if;
  if v_assignment.status not in ('draft','pending','returned','denied') then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;

  select * into v_task from smartgov.tasks where id = p_task_id;
  if not found or v_task.organization_id <> v_account.organization_id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if smartgov.task_is_locked(p_task_id) then return jsonb_build_object('ok', false, 'reason', 'task_closed'); end if;

  select count(*) into v_missing
  from smartgov.task_requirements tr
  where tr.task_id = p_task_id
    and tr.required = true
    and not exists (
      select 1 from smartgov.task_requirement_submissions trs
      where trs.requirement_id = tr.id
        and trs.unit_id = p_unit_id
        and (nullif(btrim(coalesce(trs.storage_path, '')), '') is not null
             or nullif(btrim(coalesce(trs.link_url, '')), '') is not null)
    );
  if v_missing > 0 then
    return jsonb_build_object('ok', false, 'reason', 'missing_requirements', 'missing', v_missing);
  end if;

  if v_task.due_date is not null then
    v_due_ts := (v_task.due_date + coalesce(v_task.due_time, time '23:59:59'))
                at time zone coalesce(nullif(btrim(coalesce(v_task.due_timezone, '')), ''), 'UTC');
    v_late := v_submitted_at > v_due_ts;
  end if;

  update smartgov.task_assignments
  set status = 'submitted',
      submitted_at = v_submitted_at,
      submitted_by = v_account.id,
      late = v_late,
      withdrawn_at = null,
      withdrawn_reason = '',
      opened_by_usg_at = null,
      review_opened_at = null,
      review_opened_by = null,
      decision_at = null,
      decision_by = null,
      decision_note = '',
      updated_by = v_account.id,
      updated_at = v_submitted_at,
      note = ''
  where task_id = p_task_id and unit_id = p_unit_id
    and status in ('draft','pending','returned','denied');

  if not found then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'task_submitted',
         'Task submitted for review: ' || v_task.title,
         'A task has been submitted for review.',
         '/usg/review?task=' || p_task_id::text || '&unit=' || p_unit_id::text
  from smartgov.accounts a
  where a.organization_id = v_account.organization_id
    and a.status = 'active'
    and smartgov.is_usg(a.id, a.organization_id);

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (v_account.organization_id, v_account.id, 'task_submitted', 'task', p_task_id,
          jsonb_build_object('unit_id', p_unit_id, 'late', v_late, 'submitted_at', v_submitted_at));

  return jsonb_build_object('ok', true, 'submitted_at', v_submitted_at, 'late', v_late);
end;
$function$;

-- A closed post takes no new files. Both overloads (with and without the
-- optional caption) need the guard.
do $$
declare d text;
begin
  for d in
    select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='smartgov' and p.proname='attach_task_response_file'
  loop
    d := replace(d,
      E'  if v_task.id is null then return jsonb_build_object(''ok'', false, ''reason'', ''not_found''); end if;\n',
      E'  if v_task.id is null then return jsonb_build_object(''ok'', false, ''reason'', ''not_found''); end if;\n  if smartgov.task_is_locked(p_task_id) then return jsonb_build_object(''ok'', false, ''reason'', ''task_closed''); end if;\n');
    execute d;
  end loop;
end $$;

-- Keep the deny reason in both note columns. `decision_note` is NOT NULL, so an
-- approval with no note stores an empty string.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='decide_task_response';
  d := replace(d,
    E'set status = v_verdict, note = coalesce(p_note,''''), decision_by = v_account.id, decision_at = now(),',
    E'set status = v_verdict, note = coalesce(p_note,''''), decision_note = btrim(coalesce(p_note,'''')), decision_by = v_account.id, decision_at = now(),');
  execute d;
end $$;
