-- Signal producers that were missing: survey/invite/unit/audit/compliance/
-- alert_settings, plus task deletions. Signals carry only a kind.

create or replace function public.sgov_broadcast_org_signal(
  p_org uuid, p_kind text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare r record;
begin
  if p_org is null or p_kind is null then return; end if;
  for r in
    select a.id from smartgov.accounts a
     where a.organization_id = p_org and a.status = 'active'
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, p_kind);
    exception when others then null;
    end;
  end loop;
end;
$$;

create or replace function smartgov.sgov_broadcast_admin_signal(
  p_organization_id uuid, p_kind text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare r record;
begin
  if p_organization_id is null or p_kind is null then return; end if;
  for r in
    select a.id from smartgov.accounts a
     where a.organization_id = p_organization_id
       and a.status = 'active'
       and (not coalesce(a.is_unit_account, false) or smartgov.budget_is_usg(a))
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, p_kind);
    exception when others then null;
    end;
  end loop;
end;
$$;

create or replace function smartgov.trg_audit_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ begin
  perform smartgov.sgov_broadcast_admin_signal(NEW.organization_id, 'audit');
  return coalesce(NEW, OLD);
end; $$;

drop trigger if exists trg_audit_signal on smartgov.audit_log;
create trigger trg_audit_signal after insert or update on smartgov.audit_log
for each row execute function smartgov.trg_audit_signal();

create or replace function smartgov.trg_alert_settings_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ begin
  perform smartgov.sgov_broadcast_admin_signal(
    coalesce(NEW.organization_id, OLD.organization_id), 'alert_settings');
  return coalesce(NEW, OLD);
end; $$;

drop trigger if exists trg_alert_settings_signal on smartgov.alert_settings;
create trigger trg_alert_settings_signal after insert or update on smartgov.alert_settings
for each row execute function smartgov.trg_alert_settings_signal();

create or replace function smartgov.trg_compliance_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ begin
  perform smartgov.sgov_broadcast_admin_signal(NEW.organization_id, 'compliance');
  return NEW;
end; $$;

drop trigger if exists trg_compliance_signal on smartgov.notifications;
create trigger trg_compliance_signal after insert on smartgov.notifications
for each row when (NEW.kind like 'compliance%')
execute function smartgov.trg_compliance_signal();

create or replace function smartgov.trg_invite_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ begin
  perform smartgov.sgov_broadcast_admin_signal(
    coalesce(NEW.organization_id, OLD.organization_id), 'invite');
  return coalesce(NEW, OLD);
end; $$;

drop trigger if exists trg_invite_signal on smartgov.invites;
create trigger trg_invite_signal after insert or update or delete on smartgov.invites
for each row execute function smartgov.trg_invite_signal();

create or replace function smartgov.trg_unit_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ begin
  perform public.sgov_broadcast_org_signal(
    coalesce(NEW.organization_id, OLD.organization_id), 'unit');
  return coalesce(NEW, OLD);
end; $$;

drop trigger if exists trg_unit_signal on public.governance_units;
create trigger trg_unit_signal after insert or update or delete on public.governance_units
for each row execute function smartgov.trg_unit_signal();

create or replace function smartgov.trg_task_delete_signal()
returns trigger language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare r record;
begin
  for r in
    select a.id from smartgov.accounts a
     where a.organization_id = OLD.organization_id and a.status = 'active'
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, 'task');
    exception when others then null;
    end;
  end loop;
  return OLD;
end; $$;

drop trigger if exists trg_task_delete_signal on smartgov.tasks;
create trigger trg_task_delete_signal after delete on smartgov.tasks
for each row execute function smartgov.trg_task_delete_signal();

