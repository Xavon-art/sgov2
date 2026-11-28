-- 04500 -- Real-time signals for dashboard data (tasks, budgets, events).
--
-- Inserts a tiny row into public.realtime_events when a submission, budget
-- request, or event changes. The channel is the affected account UUID and the
-- kind is task/budget/event. Subscribers call the normal authenticated API to
-- read the actual data; leaking "something changed" is harmless.

create or replace function public.sgov_queue_task_events()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account_id uuid;
begin
  select submitted_by into v_account_id
  from smartgov.tasks
  where id = NEW.id;

  if v_account_id is not null then
    insert into public.realtime_events (channel, kind)
    values (v_account_id, 'task');
  end if;

  -- Also notify organization reviewers (USG) so dashboards refresh.
  insert into public.realtime_events (channel, kind)
  select a.id, 'task'
  from smartgov.accounts a
  where a.organization_id = (
    select organization_id from smartgov.accounts where id = v_account_id
  )
    and smartgov.is_usg(a.id, a.organization_id)
    and a.id is distinct from v_account_id;

  delete from public.realtime_events where created_at < now() - interval '2 hours';
  return null;
end;
$$;

drop trigger if exists sgov_tasks_realtime on smartgov.tasks;
create trigger sgov_tasks_realtime
after insert or update of status, submitted_by on smartgov.tasks
for each row execute function public.sgov_queue_task_events();

-- Budget request signals: notify USG reviewers and the requesting account.
create or replace function public.sgov_queue_budget_events()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account_id uuid;
begin
  select recorded_by into v_account_id
  from smartgov.budget_requests
  where id = NEW.id;

  if v_account_id is not null then
    insert into public.realtime_events (channel, kind)
    values (v_account_id, 'budget');
  end if;

  insert into public.realtime_events (channel, kind)
  select a.id, 'budget'
  from smartgov.accounts a
  where a.organization_id = (
    select organization_id from smartgov.accounts where id = v_account_id
  )
    and smartgov.is_usg(a.id, a.organization_id)
    and a.id is distinct from v_account_id;

  delete from public.realtime_events where created_at < now() - interval '2 hours';
  return null;
end;
$$;

drop trigger if exists sgov_budget_requests_realtime on smartgov.budget_requests;
create trigger sgov_budget_requests_realtime
after insert or update of status on smartgov.budget_requests
for each row execute function public.sgov_queue_budget_events();

-- Event signals: notify organization members.
create or replace function public.sgov_queue_event_events()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org_id uuid;
begin
  select organization_id into v_org_id
  from smartgov.events
  where id = NEW.id;

  insert into public.realtime_events (channel, kind)
  select a.id, 'event'
  from smartgov.accounts a
  where a.organization_id = v_org_id;

  delete from public.realtime_events where created_at < now() - interval '2 hours';
  return null;
end;
$$;

drop trigger if exists sgov_events_realtime on smartgov.events;
create trigger sgov_events_realtime
after insert or update on smartgov.events
for each row execute function public.sgov_queue_event_events();

notify pgrst, 'reload schema';