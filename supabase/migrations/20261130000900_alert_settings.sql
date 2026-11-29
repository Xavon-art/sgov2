-- Per-organization SLA alert thresholds. Defaults live in the RPC so an
-- organization without a row still gets sensible values.

create table if not exists smartgov.alert_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  verification_stuck_days integer not null default 5 check (verification_stuck_days between 1 and 90),
  liquidation_overdue_days integer not null default 7 check (liquidation_overdue_days between 1 and 180),
  upcoming_deadline_days integer not null default 3 check (upcoming_deadline_days between 1 and 90),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create or replace function smartgov.get_alert_settings(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.alert_settings%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select * into v_row from smartgov.alert_settings where organization_id = v_account.organization_id;
  return jsonb_build_object(
    'ok', true,
    'settings', jsonb_build_object(
      'verificationStuckDays', coalesce(v_row.verification_stuck_days, 5),
      'liquidationOverdueDays', coalesce(v_row.liquidation_overdue_days, 7),
      'upcomingDeadlineDays', coalesce(v_row.upcoming_deadline_days, 3)
    )
  );
end;
$$;

create or replace function smartgov.set_alert_settings(
  p_session_token text,
  p_verification_stuck_days integer,
  p_liquidation_overdue_days integer,
  p_upcoming_deadline_days integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_verification_stuck_days not between 1 and 90
     or p_liquidation_overdue_days not between 1 and 180
     or p_upcoming_deadline_days not between 1 and 90 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  insert into smartgov.alert_settings as s (
    organization_id, verification_stuck_days, liquidation_overdue_days, upcoming_deadline_days, updated_by, updated_at
  ) values (
    v_account.organization_id, p_verification_stuck_days, p_liquidation_overdue_days, p_upcoming_deadline_days, v_account.id, now()
  )
  on conflict (organization_id) do update
    set verification_stuck_days = excluded.verification_stuck_days,
        liquidation_overdue_days = excluded.liquidation_overdue_days,
        upcoming_deadline_days = excluded.upcoming_deadline_days,
        updated_by = excluded.updated_by,
        updated_at = now();

  perform smartgov.log_audit(
    p_session_token, 'alert_settings.updated', 'organization', v_account.organization_id,
    jsonb_build_object(
      'verificationStuckDays', p_verification_stuck_days,
      'liquidationOverdueDays', p_liquidation_overdue_days,
      'upcomingDeadlineDays', p_upcoming_deadline_days
    )
  );
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.get_alert_settings(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_alert_settings($1); $$;

create or replace function public.set_alert_settings(
  p_session_token text, p_verification_stuck_days integer, p_liquidation_overdue_days integer, p_upcoming_deadline_days integer
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.set_alert_settings($1, $2, $3, $4); $$;

revoke all on function public.get_alert_settings(text) from public;
revoke all on function public.set_alert_settings(text, integer, integer, integer) from public;
grant execute on function public.get_alert_settings(text) to anon, authenticated, service_role;
grant execute on function public.set_alert_settings(text, integer, integer, integer) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

