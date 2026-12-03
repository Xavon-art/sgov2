-- Allocation scope: each tranche can now be tied to an event, and an expired
-- scope returns its unspent balance to the university pool automatically.

alter table smartgov.budget_allocation_entries
  add column if not exists event_id uuid references smartgov.events (id) on delete set null,
  add column if not exists released_at timestamptz,
  add column if not exists released_amount numeric(14,2) not null default 0;

create index if not exists budget_allocation_entries_event_idx
  on smartgov.budget_allocation_entries (event_id) where event_id is not null;

-- Events available to fund: upcoming or happening today, with their scope.
create or replace function smartgov.list_budget_fund_events(p_session_token text)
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
  return jsonb_build_object(
    'ok', true,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'eventDate', e.event_date,
        'scope', e.scope,
        'unitId', e.unit_id,
        'unitName', gu.name,
        'status', e.status,
        'honorStatus', e.honor_status
      ) order by e.event_date, e.title)
        from smartgov.events e
        left join public.governance_units gu on gu.id = e.unit_id
       where e.organization_id = v_account.organization_id
         and e.event_date >= current_date
         and e.cancelled_at is null
         and e.status not in ('rejected')
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function smartgov.list_budget_fund_events(text) from public;

-- Return the unspent balance of every closed spend window to the pool.
-- A tranche is released once; `released_amount` keeps the audit honest.
create or replace function smartgov.reclaim_expired_budget_allocations(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  e record;
  v_spent numeric;
  v_left numeric;
  v_total numeric := 0;
  v_count integer := 0;
  v_unit_type text;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  for e in
    select en.*, bp.starts_on, bp.ends_on, gu.unit_type::text as kind
      from smartgov.budget_allocation_entries en
      join smartgov.budget_periods bp on bp.id = en.period_id
      join public.governance_units gu on gu.id = en.unit_id
     where en.organization_id = v_account.organization_id
       and en.spend_to is not null
       and en.spend_to < current_date
       and en.released_at is null
  loop
    v_spent := 0;
    if e.kind = 'usg' then
      select coalesce(sum(x.amount), 0) into v_spent
        from smartgov.usg_expenses x
       where x.period_id = e.period_id
         and x.recorded_at::date between coalesce(e.spend_from, e.starts_on) and e.spend_to;
    else
      select coalesce(sum(x.amount), 0) into v_spent
        from smartgov.budget_expenses x
        join smartgov.budget_requests r on r.id = x.request_id
       where r.period_id = e.period_id
         and x.unit_id = e.unit_id
         and x.recorded_at::date between coalesce(e.spend_from, e.starts_on) and e.spend_to;
    end if;

    v_left := greatest(0, e.amount - v_spent);
    update smartgov.budget_allocation_entries
       set released_at = now(), released_amount = v_left
     where id = e.id;
    if v_left > 0 then
      update smartgov.budget_allocations
         set allocated_amount = greatest(0, allocated_amount - v_left), set_at = now()
       where period_id = e.period_id and unit_id = e.unit_id;
      v_total := v_total + v_left;
      v_count := v_count + 1;
      perform smartgov.budget_audit(v_account, 'budget_allocation.scope_released', 'governance_unit', e.unit_id,
        jsonb_build_object('entryId', e.id, 'amount', v_left, 'spendTo', e.spend_to, 'periodId', e.period_id));
    end if;
  end loop;

  if v_count > 0 then
    perform smartgov.sgov_broadcast_budget_signal(v_account.organization_id, 'budget');
  end if;
  return jsonb_build_object('ok', true, 'reclaimed', v_total, 'entries', v_count);
end;
$$;
revoke all on function smartgov.reclaim_expired_budget_allocations(text) from public;

-- Add a tranche with an optional event link. Validates the pool, the month
-- scope, and that the event falls inside that scope.
create or replace function smartgov.add_budget_fund_allocation_v2(
  p_session_token text,
  p_period_id uuid,
  p_unit_id uuid,
  p_amount numeric,
  p_spend_from date,
  p_spend_to date,
  p_note text,
  p_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_unit public.governance_units%rowtype;
  v_event smartgov.events%rowtype;
  v_from date := p_spend_from;
  v_to date := p_spend_to;
  v_note text := btrim(coalesce(p_note, ''));
  v_allocated numeric;
  v_scope_ok boolean := true;
  v_entry uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = p_period_id and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select gu.* into v_unit from public.governance_units gu
   where gu.id = p_unit_id and gu.organization_id = v_account.organization_id;
  if v_unit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  -- Closed scopes release their unspent balance before any new allocation.
  perform smartgov.reclaim_expired_budget_allocations(p_session_token);
  select bp.* into v_period from smartgov.budget_periods bp where bp.id = p_period_id;

  if v_period.total_amount <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'pool_empty');
  end if;
  if v_from is not null and v_to is not null and v_to < v_from then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  end if;
  if v_from is not null and v_period.spend_from is not null and v_from < v_period.spend_from then
    return jsonb_build_object('ok', false, 'reason', 'scope_outside');
  end if;
  if v_to is not null and v_period.spend_to is not null and v_to > v_period.spend_to then
    return jsonb_build_object('ok', false, 'reason', 'scope_outside');
  end if;

  if p_event_id is not null then
    select e.* into v_event from smartgov.events e
     where e.id = p_event_id and e.organization_id = v_account.organization_id;
    if v_event.id is null or v_event.cancelled_at is not null or v_event.status = 'rejected' then
      return jsonb_build_object('ok', false, 'reason', 'invalid_event');
    end if;
    if v_event.event_date < current_date then
      return jsonb_build_object('ok', false, 'reason', 'event_past');
    end if;
    if v_from is null and v_to is null then
      v_from := v_event.event_date;
      v_to := v_event.event_date;
    end if;
    if v_from is not null and v_event.event_date < v_from then
      return jsonb_build_object('ok', false, 'reason', 'event_outside_scope');
    end if;
    if v_to is not null and v_event.event_date > v_to then
      return jsonb_build_object('ok', false, 'reason', 'event_outside_scope');
    end if;
    if v_event.scope = 'unit' and v_event.unit_id is not null and v_event.unit_id <> v_unit.id then
      v_scope_ok := false;
    end if;
    if exists (select 1 from smartgov.event_scopes s where s.event_id = v_event.id) then
      select coalesce(bool_or(
        (s.unit_id = v_unit.id)
        or (s.unit_id is null and (s.unit_type is null or s.unit_type::text = v_unit.unit_type::text))
      ), false) into v_scope_ok
        from smartgov.event_scopes s where s.event_id = v_event.id;
    end if;
    if not v_scope_ok then
      return jsonb_build_object('ok', false, 'reason', 'event_scope');
    end if;
  end if;

  select coalesce(sum(ba.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations ba where ba.period_id = v_period.id;
  if v_allocated + p_amount > v_period.total_amount then
    return jsonb_build_object('ok', false, 'reason', 'pool_exceeded',
      'remaining', greatest(0, v_period.total_amount - v_allocated));
  end if;

  insert into smartgov.budget_allocation_entries
    (organization_id, period_id, unit_id, amount, spend_from, spend_to, note, event_id, created_by)
  values
    (v_account.organization_id, v_period.id, v_unit.id, p_amount, v_from, v_to,
     case when v_note = '' and v_event.id is not null then v_event.title else v_note end,
     v_event.id, v_account.id)
  returning id into v_entry;

  insert into smartgov.budget_allocations
    (period_id, unit_id, allocated_amount, set_by, set_at, note)
  values
    (v_period.id, v_unit.id, p_amount, v_account.id, now(),
     coalesce(nullif(v_note, ''), 'Allocated via fund ledger'))
  on conflict (period_id, unit_id) do update
    set allocated_amount = budget_allocations.allocated_amount + excluded.allocated_amount,
        set_by = excluded.set_by,
        set_at = excluded.set_at,
        note = excluded.note;

  perform smartgov.budget_audit(v_account, 'budget_allocation.added', 'governance_unit', v_unit.id,
    jsonb_build_object('periodId', v_period.id, 'amount', p_amount, 'spendFrom', v_from,
                       'spendTo', v_to, 'remark', v_note, 'eventId', v_event.id, 'entryId', v_entry));

  return jsonb_build_object('ok', true, 'id', v_entry, 'allocatedTotal', v_allocated + p_amount);
end;
$$;
revoke all on function smartgov.add_budget_fund_allocation_v2(text, uuid, uuid, numeric, date, date, text, uuid) from public;
notify pgrst, 'reload schema';
