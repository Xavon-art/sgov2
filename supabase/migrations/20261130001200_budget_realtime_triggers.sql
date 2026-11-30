-- Realtime triggers: budget table changes broadcast signals so dashboards refresh.

-- Broadcast 'budget' to all USG-side accounts in the org after any allocation change.
create or replace function smartgov.trg_budget_allocation_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org uuid;
begin
  -- Use the trigger row directly: on DELETE the row is gone from the table by
  -- the time an AFTER trigger runs, so a re-select would find nothing.
  select organization_id into v_org
    from smartgov.budget_periods
   where id = COALESCE(NEW.period_id, OLD.period_id);
  perform smartgov.sgov_broadcast_budget_signal(v_org, 'budget');
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_budget_allocation_signal on smartgov.budget_allocations;
create trigger trg_budget_allocation_signal
after insert or update or delete on smartgov.budget_allocations
for each row execute function smartgov.trg_budget_allocation_signal();

-- Broadcast 'budget' to USG + unit after any request change.
create or replace function smartgov.trg_budget_request_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  perform smartgov.sgov_broadcast_budget_unit_signal(
    COALESCE(NEW.organization_id, OLD.organization_id),
    COALESCE(NEW.unit_id, OLD.unit_id),
    'budget'
  );
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_budget_request_signal on smartgov.budget_requests;
create trigger trg_budget_request_signal
after insert or update or delete on smartgov.budget_requests
for each row execute function smartgov.trg_budget_request_signal();

-- Broadcast 'budget' after any expense change.
create or replace function smartgov.trg_budget_expense_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  perform smartgov.sgov_broadcast_budget_unit_signal(
    COALESCE(NEW.organization_id, OLD.organization_id),
    COALESCE(NEW.unit_id, OLD.unit_id),
    'budget'
  );
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_budget_expense_signal on smartgov.budget_expenses;
create trigger trg_budget_expense_signal
after insert or update or delete on smartgov.budget_expenses
for each row execute function smartgov.trg_budget_expense_signal();

-- Broadcast 'budget' after any USG expense change.
create or replace function smartgov.trg_usg_expense_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  perform smartgov.sgov_broadcast_budget_signal(
    COALESCE(NEW.organization_id, OLD.organization_id),
    'budget'
  );
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_usg_expense_signal on smartgov.usg_expenses;
create trigger trg_usg_expense_signal
after insert or update or delete on smartgov.usg_expenses
for each row execute function smartgov.trg_usg_expense_signal();
