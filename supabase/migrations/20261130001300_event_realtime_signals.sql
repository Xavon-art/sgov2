-- Realtime: event changes broadcast signals so calendars and dashboards refresh.

-- Broadcast 'event' to all active accounts in the organization when an event
-- is created, updated, or cancelled.
create or replace function smartgov.trg_event_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  r record;
  v_org uuid := COALESCE(NEW.organization_id, OLD.organization_id);
begin
  -- AFTER DELETE cannot re-select the row, so read the org from OLD/NEW.
  for r in
    select a.id
      from smartgov.accounts a
     where a.organization_id = v_org
       and a.status = 'active'
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, 'event');
    exception when others then
      null;
    end;
  end loop;
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_event_signal on smartgov.events;
create trigger trg_event_signal
after insert or update or delete on smartgov.events
for each row execute function smartgov.trg_event_signal();
