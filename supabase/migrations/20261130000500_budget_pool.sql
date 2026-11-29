-- Budget pool: USG sets a total amount and deadline per period, then allocates
-- it to councils. Allocations may never exceed the pool.

alter table smartgov.budget_periods
  add column if not exists total_amount numeric(14,2) not null default 0
  check (total_amount >= 0);

-- Seed the pool from existing allocations so the UI starts with real numbers.
update smartgov.budget_periods bp
   set total_amount = greatest(
     bp.total_amount,
     coalesce((select sum(ba.allocated_amount) from smartgov.budget_allocations ba where ba.period_id = bp.id), 0)
   )
 where bp.total_amount = 0;

create or replace function smartgov.create_budget_period(
  p_session_token text,
  p_label text,
  p_starts_on date,
  p_ends_on date,
  p_total_amount numeric,
  p_status text default 'open'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_label   text := btrim(coalesce(p_label, ''));
  v_status  text := lower(btrim(coalesce(p_status, 'open')));
  v_id      uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if length(v_label) < 1 or length(v_label) > 120 then return jsonb_build_object('ok', false, 'reason', 'invalid_title'); end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  end if;
  if p_total_amount is null or p_total_amount < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if v_status not in ('draft', 'open', 'closed') then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  if exists (
    select 1 from smartgov.budget_periods bp
     where bp.organization_id = v_account.organization_id and lower(bp.label) = lower(v_label)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'duplicate');
  end if;

  insert into smartgov.budget_periods (organization_id, label, starts_on, ends_on, status, total_amount)
  values (v_account.organization_id, v_label, p_starts_on, p_ends_on, v_status, p_total_amount)
  returning id into v_id;

  perform smartgov.budget_audit(
    v_account,
    'budget_period.created',
    'budget_period',
    v_id,
    jsonb_build_object('label', v_label, 'startsOn', p_starts_on, 'endsOn', p_ends_on, 'totalAmount', p_total_amount, 'status', v_status)
  );

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function smartgov.update_budget_period(
  p_session_token text,
  p_period_id uuid,
  p_label text,
  p_starts_on date,
  p_ends_on date,
  p_total_amount numeric,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account   smartgov.accounts%rowtype;
  v_period    smartgov.budget_periods%rowtype;
  v_label     text := btrim(coalesce(p_label, ''));
  v_status    text := lower(btrim(coalesce(p_status, 'open')));
  v_allocated numeric;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = p_period_id and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  if length(v_label) < 1 or length(v_label) > 120 then return jsonb_build_object('ok', false, 'reason', 'invalid_title'); end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  end if;
  if p_total_amount is null or p_total_amount < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if v_status not in ('draft', 'open', 'closed') then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;

  select coalesce(sum(ba.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations ba where ba.period_id = v_period.id;
  if p_total_amount < v_allocated then
    return jsonb_build_object('ok', false, 'reason', 'pool_below_allocations', 'allocatedTotal', v_allocated);
  end if;

  update smartgov.budget_periods
     set label = v_label,
         starts_on = p_starts_on,
         ends_on = p_ends_on,
         total_amount = p_total_amount,
         status = v_status
   where id = v_period.id;

  perform smartgov.budget_audit(
    v_account,
    'budget_period.updated',
    'budget_period',
    v_period.id,
    jsonb_build_object('label', v_label, 'startsOn', p_starts_on, 'endsOn', p_ends_on, 'totalAmount', p_total_amount, 'status', v_status)
  );

  return jsonb_build_object('ok', true, 'id', v_period.id);
end;
$$;

-- Re-apply the allocation guard so the sum of allocations never exceeds the
-- period pool. A pool of 0 means "not configured yet" and is not enforced.
create or replace function smartgov.set_budget_allocation(
  p_session_token text,
  p_period_id uuid,
  p_unit_id uuid,
  p_amount numeric,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account  smartgov.accounts%rowtype;
  v_period   smartgov.budget_periods%rowtype;
  v_unit     public.governance_units%rowtype;
  v_note     text := btrim(coalesce(p_note, ''));
  v_previous numeric(14,2);
  v_total    numeric(14,2);
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount is null or p_amount < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if length(v_note) < 2 then return jsonb_build_object('ok', false, 'reason', 'remark_required'); end if;

  select bp.* into v_period from smartgov.budget_periods bp where bp.id = p_period_id and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select gu.* into v_unit from public.governance_units gu where gu.id = p_unit_id and gu.organization_id = v_account.organization_id;
  if v_unit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select ba.allocated_amount into v_previous from smartgov.budget_allocations ba where ba.period_id = p_period_id and ba.unit_id = p_unit_id;

  if v_period.total_amount > 0 then
    select coalesce(sum(ba.allocated_amount), 0) into v_total
      from smartgov.budget_allocations ba
     where ba.period_id = p_period_id and ba.unit_id <> p_unit_id;
    if v_total + p_amount > v_period.total_amount then
      return jsonb_build_object('ok', false, 'reason', 'pool_exceeded', 'poolTotal', v_period.total_amount, 'allocatedTotal', v_total);
    end if;
  end if;

  insert into smartgov.budget_allocations (period_id, unit_id, allocated_amount, set_by, set_at, note)
  values (p_period_id, p_unit_id, p_amount, v_account.id, now(), v_note)
  on conflict (period_id, unit_id)
  do update set allocated_amount = excluded.allocated_amount,
                set_by = excluded.set_by,
                set_at = excluded.set_at,
                note = excluded.note;

  perform smartgov.budget_audit(
    v_account,
    case when v_previous is null then 'budget_allocation.set' else 'budget_allocation.adjusted' end,
    'governance_unit',
    p_unit_id,
    jsonb_build_object('periodId', p_period_id, 'previousAmount', v_previous, 'allocatedAmount', p_amount, 'remark', v_note)
  );

  return jsonb_build_object('ok', true, 'allocatedAmount', p_amount, 'previousAmount', v_previous);
end;
$$;

create or replace function smartgov.list_budget_periods(p_session_token text)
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

  return jsonb_build_object(
    'ok', true,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', bp.id,
        'label', bp.label,
        'startsOn', bp.starts_on,
        'endsOn', bp.ends_on,
        'status', bp.status,
        'isDefault', bp.id = smartgov.budget_default_period_id(v_account.organization_id),
        'totalAmount', bp.total_amount,
        'allocatedTotal', coalesce((
          select sum(ba.allocated_amount) from smartgov.budget_allocations ba where ba.period_id = bp.id
        ), 0),
        'committedTotal', coalesce((
          select sum(smartgov.budget_committed(bp.id, gu.id, null))
            from public.governance_units gu
           where gu.organization_id = bp.organization_id
        ), 0),
        'spentTotal', coalesce((
          select sum(coalesce(b.actual_spent, 0))
            from smartgov.budget_requests b
           where b.period_id = bp.id and b.status = 'approved'
        ), 0),
        'requestCount', (
          select count(*) from smartgov.budget_requests b
           where b.period_id = bp.id and b.status <> 'rejected'
        ),
        'daysLeft', greatest(0, bp.ends_on - current_date)
      ) order by bp.starts_on desc)
        from smartgov.budget_periods bp
       where bp.organization_id = v_account.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

-- LSG dashboard: expose the active period's pool so councils can see the
-- deadline and how much of the pool is assigned to them.
create or replace function smartgov.lsg_budget_dashboard(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account   smartgov.accounts%rowtype;
  v_units     uuid[];
  v_period    uuid;
  v_period_row smartgov.budget_periods%rowtype;
  v_allocated numeric := 0;
  v_approved  numeric := 0;
  v_spent     numeric := 0;
  v_committed numeric := 0;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select coalesce(array_agg(u), '{}'::uuid[]) into v_units from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;
  v_period := smartgov.budget_default_period_id(v_account.organization_id);
  select bp.* into v_period_row from smartgov.budget_periods bp where bp.id = v_period;

  select coalesce(sum(coalesce(ba.allocated_amount, 0)), 0) into v_allocated
    from unnest(v_units) u(unit_id)
    left join smartgov.budget_allocations ba on ba.period_id = v_period and ba.unit_id = u.unit_id;

  select coalesce(sum(coalesce(b.approved_total, 0)), 0), coalesce(sum(coalesce(b.actual_spent, 0)), 0)
    into v_approved, v_spent
    from smartgov.budget_requests b
   where b.period_id = v_period and b.unit_id = any (v_units) and b.status = 'approved';

  select coalesce(sum(smartgov.budget_committed(v_period, u.unit_id, null)), 0) into v_committed
    from unnest(v_units) u(unit_id);

  return jsonb_build_object(
    'ok', true,
    'totalSpent', v_spent,
    'allocated', v_allocated,
    'approved', v_approved,
    'committed', v_committed,
    'remaining', v_allocated - v_committed,
    'remainingApproved', v_approved - v_spent,
    'requestCount', (
      select count(*) from smartgov.budget_requests b
       where b.period_id = v_period and b.unit_id = any (v_units) and b.status <> 'rejected'
    ),
    'approvedCount', (
      select count(*) from smartgov.budget_requests b
       where b.period_id = v_period and b.unit_id = any (v_units) and b.status = 'approved'
    ),
    'period', case when v_period_row.id is null then null else jsonb_build_object(
      'id', v_period_row.id,
      'label', v_period_row.label,
      'startsOn', v_period_row.starts_on,
      'endsOn', v_period_row.ends_on,
      'status', v_period_row.status,
      'totalAmount', v_period_row.total_amount,
      'daysLeft', greatest(0, v_period_row.ends_on - current_date)
    ) end,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label', bp.label,
        'startsOn', bp.starts_on,
        'endsOn', bp.ends_on,
        'requested', (select coalesce(sum(b.requested_total), 0) from smartgov.budget_requests b where b.period_id = bp.id and b.unit_id = any (v_units) and b.status <> 'rejected'),
        'approved', (select coalesce(sum(coalesce(b.approved_total, 0)), 0) from smartgov.budget_requests b where b.period_id = bp.id and b.unit_id = any (v_units) and b.status = 'approved'),
        'spent', (select coalesce(sum(coalesce(b.actual_spent, 0)), 0) from smartgov.budget_requests b where b.period_id = bp.id and b.unit_id = any (v_units) and b.status = 'approved')
      ) order by bp.starts_on desc)
        from smartgov.budget_periods bp
       where bp.organization_id = v_account.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

-- Public wrappers (the app calls these through PostgREST RPC).
create or replace function public.create_budget_period(
  p_session_token text, p_label text, p_starts_on date, p_ends_on date, p_total_amount numeric, p_status text
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.create_budget_period($1, $2, $3, $4, $5, $6); $$;

create or replace function public.update_budget_period(
  p_session_token text, p_period_id uuid, p_label text, p_starts_on date, p_ends_on date, p_total_amount numeric, p_status text
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.update_budget_period($1, $2, $3, $4, $5, $6, $7); $$;

revoke all on function public.create_budget_period(text, text, date, date, numeric, text) from public;
revoke all on function public.update_budget_period(text, uuid, text, date, date, numeric, text) from public;
grant execute on function public.create_budget_period(text, text, date, date, numeric, text) to anon, authenticated, service_role;
grant execute on function public.update_budget_period(text, uuid, text, date, date, numeric, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
