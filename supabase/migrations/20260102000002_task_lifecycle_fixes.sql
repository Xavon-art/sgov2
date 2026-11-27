create or replace function smartgov.submit_for_review(p_session_token text, p_task_id uuid, p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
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
  if v_assignment.status not in ('draft','pending','returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_status');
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
  set status = 'under_review',
      submitted_at = v_submitted_at,
      submitted_by = v_account.id,
      late = v_late,
      withdrawn_at = null,
      withdrawn_reason = '',
      opened_by_usg_at = null,
      review_opened_at = null,
      review_opened_by = null,
      updated_by = v_account.id,
      updated_at = v_submitted_at,
      note = ''
  where task_id = p_task_id and unit_id = p_unit_id
    and status in ('draft','pending','returned');

  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_status'); end if;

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
$$;

create or replace function smartgov.withdraw_submission(p_session_token text, p_task_id uuid, p_unit_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_account smartgov.accounts%rowtype;
  v_assignment smartgov.task_assignments%rowtype;
  v_task smartgov.tasks%rowtype;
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
  if v_assignment.status <> 'under_review' or v_assignment.opened_by_usg_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'cannot_withdraw');
  end if;

  select * into v_task from smartgov.tasks where id = p_task_id;
  if not found or v_task.organization_id <> v_account.organization_id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  update smartgov.task_assignments
  set status = 'draft',
      submitted_at = null,
      submitted_by = null,
      late = false,
      withdrawn_at = now(),
      withdrawn_reason = coalesce(p_reason, ''),
      updated_by = v_account.id,
      updated_at = now()
  where task_id = p_task_id and unit_id = p_unit_id
    and status = 'under_review' and opened_by_usg_at is null;

  if not found then return jsonb_build_object('ok', false, 'reason', 'cannot_withdraw'); end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'task_withdrawn',
         'Submission withdrawn: ' || v_task.title,
         'An LSG withdrew a submission before review.',
         '/usg/review?task=' || p_task_id::text || '&unit=' || p_unit_id::text
  from smartgov.accounts a
  where a.organization_id = v_account.organization_id
    and a.status = 'active'
    and smartgov.is_usg(a.id, a.organization_id);

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (v_account.organization_id, v_account.id, 'task_withdrawn', 'task', p_task_id,
          jsonb_build_object('unit_id', p_unit_id, 'reason', coalesce(p_reason, '')));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.mark_task_opened_by_usg(p_session_token text, p_task_id uuid, p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update smartgov.task_assignments
  set opened_by_usg_at = coalesce(opened_by_usg_at, now()),
      updated_at = now()
  where task_id = p_task_id
    and unit_id = p_unit_id
    and status = 'under_review'
    and exists (select 1 from smartgov.tasks t where t.id = task_id and t.organization_id = v_account.organization_id);

  if not found then return jsonb_build_object('ok', false, 'reason', 'not_under_review'); end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.send_task_decision(p_session_token text, p_task_id uuid, p_unit_id uuid, p_overall_remark text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
  v_result text;
  v_missing integer := 0;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_task from smartgov.tasks where id = p_task_id;
  if not found or v_task.organization_id <> v_account.organization_id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select count(*) into v_missing
  from smartgov.task_requirements tr
  where tr.task_id = p_task_id and tr.required = true
    and not exists (
      select 1 from smartgov.task_requirement_submissions trs
      where trs.requirement_id = tr.id and trs.unit_id = p_unit_id
        and trs.review_status in ('approved','returned','rejected')
    );
  if v_missing > 0 then
    return jsonb_build_object('ok', false, 'reason', 'incomplete_review', 'missing', v_missing);
  end if;

  if exists (
    select 1 from smartgov.task_requirements tr
    join smartgov.task_requirement_submissions trs on trs.requirement_id = tr.id and trs.unit_id = p_unit_id
    where tr.task_id = p_task_id and tr.required = true and trs.review_status = 'rejected'
  ) then
    v_result := 'rejected';
  elsif exists (
    select 1 from smartgov.task_requirements tr
    join smartgov.task_requirement_submissions trs on trs.requirement_id = tr.id and trs.unit_id = p_unit_id
    where tr.task_id = p_task_id and tr.required = true and trs.review_status = 'returned'
  ) then
    v_result := 'returned';
  else
    v_result := 'approved';
  end if;

  update smartgov.task_assignments
  set status = v_result,
      updated_by = v_account.id,
      updated_at = now(),
      note = coalesce(p_overall_remark, '')
  where task_id = p_task_id and unit_id = p_unit_id
    and status = 'under_review';

  if not found then return jsonb_build_object('ok', false, 'reason', 'not_under_review'); end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'task_decision',
         'Task decision: ' || v_task.title,
         coalesce(p_overall_remark, 'Decision recorded.'),
         '/lsg/tasks/' || p_task_id::text
  from smartgov.accounts a
  where a.unit_id = p_unit_id
    and a.status = 'active';

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (v_account.organization_id, v_account.id, 'task_decision', 'task', p_task_id,
          jsonb_build_object('unit_id', p_unit_id, 'result', v_result, 'remark', coalesce(p_overall_remark, '')));

  return jsonb_build_object('ok', true, 'result', v_result);
end;
$$;

create or replace function smartgov.publish_task(p_session_token text, p_task_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_task from smartgov.tasks where id = p_task_id;
  if not found or v_task.organization_id <> v_account.organization_id or v_task.created_by <> v_account.id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  update smartgov.task_assignments
  set status = 'pending',
      updated_by = v_account.id,
      updated_at = now()
  where task_id = p_task_id
    and status = 'draft';

  if not found then return jsonb_build_object('ok', false, 'reason', 'not_draft'); end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'task_assigned',
         'New task assigned: ' || v_task.title,
         'A new task has been published for your unit.',
         '/lsg/tasks/' || p_task_id::text
  from smartgov.accounts a
  join smartgov.task_assignments ta on ta.unit_id = a.unit_id
  where ta.task_id = p_task_id
    and a.status = 'active';

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (v_account.organization_id, v_account.id, 'task_published', 'task', p_task_id, jsonb_build_object('task_id', p_task_id));

  return jsonb_build_object('ok', true);
end;
$$;
