-- SLICE 2A: task lifecycle core
alter table smartgov.task_assignments
  add column if not exists submitted_at timestamptz,
  add column if not exists submitted_by uuid references smartgov.accounts(id) on delete set null,
  add column if not exists opened_by_usg_at timestamptz,
  add column if not exists late boolean not null default false,
  add column if not exists withdrawn_at timestamptz,
  add column if not exists withdrawn_reason text not null default '';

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
      updated_by = v_account.id,
      updated_at = v_submitted_at,
      note = ''
  where task_id = p_task_id and unit_id = p_unit_id;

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
  where task_id = p_task_id and unit_id = p_unit_id;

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
    and exists (select 1 from smartgov.tasks t where t.id = task_id and t.organization_id = v_account.organization_id);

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
  where task_id = p_task_id and unit_id = p_unit_id;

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

create or replace function smartgov.create_task_draft(p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_result jsonb;
  v_task uuid;
begin
  v_result := smartgov.create_task_v2(p_session_token, p_title, p_details, p_due_date, p_due_time, p_due_timezone, p_priority, p_auto_close, p_unit_ids, p_requirements);
  if not coalesce((v_result ->> 'ok')::boolean, false) then
    return v_result;
  end if;
  v_task := (v_result ->> 'taskId')::uuid;
  update smartgov.task_assignments set status = 'draft' where task_id = v_task;
  return v_result;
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

create or replace function smartgov.discard_task(p_session_token text, p_task_id uuid)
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
  if exists (select 1 from smartgov.task_assignments where task_id = p_task_id and status <> 'draft') then
    return jsonb_build_object('ok', false, 'reason', 'not_draft');
  end if;

  delete from smartgov.tasks where id = p_task_id;

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (v_account.organization_id, v_account.id, 'task_discarded', 'task', p_task_id, jsonb_build_object('task_id', p_task_id));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.list_unit_tasks(p_session_token text, p_status text, p_due_from date, p_due_to date, p_overdue boolean, p_search text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.unit_id is null then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'task_id', t.id,
      'title', t.title,
      'details', t.details,
      'due_date', t.due_date,
      'due_time', t.due_time,
      'due_timezone', t.due_timezone,
      'priority', t.priority,
      'status', ta.status,
      'submitted_at', ta.submitted_at,
      'late', ta.late,
      'opened_by_usg_at', ta.opened_by_usg_at,
      'requirement_count', (select count(*) from smartgov.task_requirements tr where tr.task_id = t.id),
      'answered_count', (select count(*) from smartgov.task_requirement_submissions trs join smartgov.task_requirements tr on tr.id = trs.requirement_id where tr.task_id = t.id and trs.unit_id = v_account.unit_id and (nullif(btrim(coalesce(trs.storage_path,'')),'') is not null or nullif(btrim(coalesce(trs.link_url,'')),'') is not null))
    ) order by t.created_at desc)
    from smartgov.tasks t
    join smartgov.task_assignments ta on ta.task_id = t.id
    where ta.unit_id = v_account.unit_id
      and t.organization_id = v_account.organization_id
      and (p_status is null or p_status = '' or ta.status = p_status)
      and (p_due_from is null or t.due_date >= p_due_from)
      and (p_due_to is null or t.due_date <= p_due_to)
      and (p_overdue is not true or (t.due_date is not null and t.due_date < current_date and ta.status not in ('approved','rejected')))
      and (p_search is null or p_search = '' or t.title ilike '%' || p_search || '%' or t.details ilike '%' || p_search || '%')
  ), '[]'::jsonb);
end;
$$;

create or replace function smartgov.list_review_queue(p_session_token text, p_status text, p_campus text, p_unit_id uuid, p_due_from date, p_due_to date, p_overdue boolean, p_late boolean)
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

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'task_id', t.id,
      'title', t.title,
      'unit_id', ta.unit_id,
      'unit_name', gu.name,
      'status', ta.status,
      'submitted_at', ta.submitted_at,
      'late', ta.late,
      'opened_by_usg_at', ta.opened_by_usg_at,
      'due_date', t.due_date,
      'due_time', t.due_time,
      'due_timezone', t.due_timezone,
      'requirement_count', (select count(*) from smartgov.task_requirements tr where tr.task_id = t.id),
      'reviewed_count', (select count(*) from smartgov.task_requirement_submissions trs join smartgov.task_requirements tr on tr.id = trs.requirement_id where tr.task_id = t.id and trs.unit_id = ta.unit_id and trs.review_status in ('approved','returned','rejected'))
    ) order by ta.submitted_at desc nulls last, t.created_at desc)
    from smartgov.tasks t
    join smartgov.task_assignments ta on ta.task_id = t.id
    join public.governance_units gu on gu.id = ta.unit_id
    where t.organization_id = v_account.organization_id
      and (p_status is null or p_status = '' or ta.status = p_status)
      and (p_unit_id is null or ta.unit_id = p_unit_id)
      and (p_due_from is null or t.due_date >= p_due_from)
      and (p_due_to is null or t.due_date <= p_due_to)
      and (p_overdue is not true or (t.due_date is not null and t.due_date < current_date and ta.status not in ('approved','rejected')))
      and (p_late is not true or ta.late = true)
  ), '[]'::jsonb);
end;
$$;

-- public wrappers
create or replace function public.submit_for_review(p_session_token text, p_task_id uuid, p_unit_id uuid) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.submit_for_review($1,$2,$3); $$;
create or replace function public.withdraw_submission(p_session_token text, p_task_id uuid, p_unit_id uuid, p_reason text) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.withdraw_submission($1,$2,$3,$4); $$;
create or replace function public.mark_task_opened_by_usg(p_session_token text, p_task_id uuid, p_unit_id uuid) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.mark_task_opened_by_usg($1,$2,$3); $$;
create or replace function public.send_task_decision(p_session_token text, p_task_id uuid, p_unit_id uuid, p_overall_remark text) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.send_task_decision($1,$2,$3,$4); $$;
create or replace function public.create_task_draft(p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.create_task_draft($1,$2,$3,$4,$5,$6,$7,$8,$9,$10); $$;
create or replace function public.publish_task(p_session_token text, p_task_id uuid) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.publish_task($1,$2); $$;
create or replace function public.discard_task(p_session_token text, p_task_id uuid) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.discard_task($1,$2); $$;
create or replace function public.list_unit_tasks(p_session_token text, p_status text, p_due_from date, p_due_to date, p_overdue boolean, p_search text) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.list_unit_tasks($1,$2,$3,$4,$5,$6); $$;
create or replace function public.list_review_queue(p_session_token text, p_status text, p_campus text, p_unit_id uuid, p_due_from date, p_due_to date, p_overdue boolean, p_late boolean) returns jsonb language sql security definer set search_path to 'public', 'extensions', 'smartgov', 'pg_temp' as $$ select smartgov.list_review_queue($1,$2,$3,$4,$5,$6,$7,$8); $$;

-- grants
grant execute on function public.submit_for_review(text, uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.withdraw_submission(text, uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.mark_task_opened_by_usg(text, uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.send_task_decision(text, uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.create_task_draft(text, text, text, date, time without time zone, text, text, boolean, jsonb, jsonb) to anon, authenticated, service_role;
grant execute on function public.publish_task(text, uuid) to anon, authenticated, service_role;
grant execute on function public.discard_task(text, uuid) to anon, authenticated, service_role;
grant execute on function public.list_unit_tasks(text, text, date, date, boolean, text) to anon, authenticated, service_role;
grant execute on function public.list_review_queue(text, text, text, uuid, date, date, boolean, boolean) to anon, authenticated, service_role;

revoke all on function smartgov.submit_for_review(text, uuid, uuid) from public;
revoke all on function smartgov.withdraw_submission(text, uuid, uuid, text) from public;
revoke all on function smartgov.mark_task_opened_by_usg(text, uuid, uuid) from public;
revoke all on function smartgov.send_task_decision(text, uuid, uuid, text) from public;
revoke all on function smartgov.create_task_draft(text, text, text, date, time without time zone, text, text, boolean, jsonb, jsonb) from public;
revoke all on function smartgov.publish_task(text, uuid) from public;
revoke all on function smartgov.discard_task(text, uuid) from public;
revoke all on function smartgov.list_unit_tasks(text, text, date, date, boolean, text) from public;
revoke all on function smartgov.list_review_queue(text, text, text, uuid, date, date, boolean, boolean) from public;
