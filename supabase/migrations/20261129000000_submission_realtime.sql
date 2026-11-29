-- Submissions list realtime: broadcast a lightweight `task` signal to every
-- account that can see the affected submission. The client reloads through its
-- normal authenticated session endpoint, so no row data travels on the channel.

create or replace function public.sgv_broadcast_task_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org   uuid;
  v_task  uuid;
  v_unit  uuid;
  v_owner uuid;
  v_acct  uuid;
begin
  if TG_TABLE_NAME = 'tasks' then
    v_org   := NEW.organization_id;
    v_task  := NEW.id;
    v_owner := NEW.created_by;
  elsif TG_TABLE_NAME = 'task_assignments' then
    select t.organization_id into v_org from smartgov.tasks t where t.id = NEW.task_id;
    v_task  := NEW.task_id;
    v_unit  := NEW.unit_id;
  else
    -- task_requirement_submissions / task_requirement_reviews
    select t.organization_id, t.id into v_org, v_task
      from smartgov.task_requirements rq
      join smartgov.tasks t on t.id = rq.task_id
     where rq.id = NEW.requirement_id;
    v_unit := NEW.unit_id;
  end if;

  if v_org is null then
    return null;
  end if;

  -- USG reviewers (and the creator, when tasks changed) in the same org.
  for v_acct in
    select a.id
      from smartgov.accounts a
     where a.organization_id = v_org
       and (
         smartgov.is_usg(a.id, v_org)
         or (TG_TABLE_NAME = 'tasks' and a.id = v_owner)
       )
  loop
    perform public.sgov_broadcast_signal(v_acct, 'task');
  end loop;

  -- LSG accounts seated in the affected council, or in every assigned council
  -- when the task itself changed.
  if v_unit is not null then
    for v_acct in select a.id from smartgov.accounts a where a.unit_id = v_unit
    loop
      perform public.sgov_broadcast_signal(v_acct, 'task');
    end loop;
  elsif v_task is not null then
    for v_acct in
      select a.id
        from smartgov.task_assignments ta
        join smartgov.accounts a on a.unit_id = ta.unit_id
       where ta.task_id = v_task
    loop
      perform public.sgov_broadcast_signal(v_acct, 'task');
    end loop;
  end if;

  return null;
end;
$$;

revoke all on function public.sgv_broadcast_task_signal() from public;

drop trigger if exists sgv_tasks_broadcast on smartgov.tasks;
create trigger sgv_tasks_broadcast
  after insert or update on smartgov.tasks
  for each row execute function public.sgv_broadcast_task_signal();

drop trigger if exists sgv_task_assignments_broadcast on smartgov.task_assignments;
create trigger sgv_task_assignments_broadcast
  after insert or update on smartgov.task_assignments
  for each row execute function public.sgv_broadcast_task_signal();

drop trigger if exists sgv_req_submissions_broadcast on smartgov.task_requirement_submissions;
create trigger sgv_req_submissions_broadcast
  after insert or update on smartgov.task_requirement_submissions
  for each row execute function public.sgv_broadcast_task_signal();

drop trigger if exists sgv_req_reviews_broadcast on smartgov.task_requirement_reviews;
create trigger sgv_req_reviews_broadcast
  after insert on smartgov.task_requirement_reviews
  for each row execute function public.sgv_broadcast_task_signal();
