-- Budget period validity is now enforced on new requests: the filing date must
-- fall inside the pool's window and the period must still be open.

create or replace function smartgov.budget_period_is_open(p_period uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select exists (
    select 1
      from smartgov.budget_periods bp
     where bp.id = p_period
       and bp.status = 'open'
       and current_date >= bp.starts_on::date
       and current_date <= bp.ends_on::date
  );
$$;

create or replace function smartgov.trg_budget_request_period_guard()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  if not smartgov.budget_period_is_open(NEW.period_id) then
    raise exception using
      message = 'period_closed',
      errcode = '23514';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_budget_request_period_guard on smartgov.budget_requests;
create trigger trg_budget_request_period_guard
before insert on smartgov.budget_requests
for each row execute function smartgov.trg_budget_request_period_guard();
