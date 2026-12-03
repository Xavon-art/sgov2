-- Budget: itemized fund allocations on top of the per-council aggregate.
-- `budget_allocations` remains the number every legacy RPC reads; this ledger
-- records each tranche (optional spend window) and keeps the aggregate in sync.

create table if not exists smartgov.budget_allocation_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  period_id uuid not null references smartgov.budget_periods (id) on delete cascade,
  unit_id uuid not null references public.governance_units (id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  spend_from date,
  spend_to date,
  note text not null default '',
  created_by uuid references smartgov.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  check (spend_from is null or spend_to is null or spend_to >= spend_from)
);

create index if not exists budget_allocation_entries_period_idx
  on smartgov.budget_allocation_entries (period_id, unit_id, created_at desc);

revoke all on smartgov.budget_allocation_entries from public, anon, authenticated;

-- Backfill one entry per existing non-zero aggregate so the ledger starts honest.
insert into smartgov.budget_allocation_entries
  (organization_id, period_id, unit_id, amount, spend_from, spend_to, note, created_by, created_at)
select bp.organization_id, ba.period_id, ba.unit_id, ba.allocated_amount,
       bp.starts_on, bp.ends_on,
       coalesce(nullif(btrim(ba.note), ''), 'Opening allocation'),
       ba.set_by, coalesce(ba.set_at, now())
  from smartgov.budget_allocations ba
  join smartgov.budget_periods bp on bp.id = ba.period_id
 where ba.allocated_amount > 0
   and not exists (
     select 1 from smartgov.budget_allocation_entries e
      where e.period_id = ba.period_id and e.unit_id = ba.unit_id
   );

create or replace function smartgov.list_budget_fund_allocations(
  p_session_token text,
  p_period_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_allocated numeric;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id))
     and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select coalesce(sum(ba.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations ba where ba.period_id = v_period.id;

  return jsonb_build_object(
    'ok', true,
    'periodId', v_period.id,
    'totalPool', v_period.total_amount,
    'allocatedTotal', v_allocated,
    'unallocated', greatest(0, v_period.total_amount - v_allocated),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'unitId', e.unit_id,
        'unitName', gu.name,
        'unitType', gu.unit_type::text,
        'campusName', parent.name,
        'amount', e.amount,
        'spendFrom', e.spend_from,
        'spendTo', e.spend_to,
        'note', e.note,
        'createdAt', e.created_at
      ) order by e.created_at desc)
        from smartgov.budget_allocation_entries e
        join public.governance_units gu on gu.id = e.unit_id
        left join public.governance_units parent on parent.id = gu.parent_id
       where e.period_id = v_period.id
    ), '[]'::jsonb),
    'unitTotals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unitId', gu.id,
        'unitName', gu.name,
        'unitType', gu.unit_type::text,
        'campusName', parent.name,
        'allocated', coalesce(ba.allocated_amount, 0),
        'itemized', coalesce(it.total, 0),
        'unitemized', greatest(0, coalesce(ba.allocated_amount, 0) - coalesce(it.total, 0))
      ) order by parent.name nulls last, gu.name)
        from public.governance_units gu
        left join public.governance_units parent on parent.id = gu.parent_id
        left join smartgov.budget_allocations ba
          on ba.period_id = v_period.id and ba.unit_id = gu.id
        left join (
          select unit_id, sum(amount) as total
            from smartgov.budget_allocation_entries
           where period_id = v_period.id
           group by unit_id
        ) it on it.unit_id = gu.id
       where gu.organization_id = v_account.organization_id
         and (coalesce(ba.allocated_amount, 0) > 0 or coalesce(it.total, 0) > 0)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function smartgov.add_budget_fund_allocation(
  p_session_token text,
  p_period_id uuid,
  p_unit_id uuid,
  p_amount numeric,
  p_spend_from date,
  p_spend_to date,
  p_note text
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
  v_note text := btrim(coalesce(p_note, ''));
  v_allocated numeric;
  v_entry uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if p_spend_from is not null and p_spend_to is not null and p_spend_to < p_spend_from then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = p_period_id and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select gu.* into v_unit from public.governance_units gu
   where gu.id = p_unit_id and gu.organization_id = v_account.organization_id;
  if v_unit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select coalesce(sum(ba.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations ba where ba.period_id = v_period.id;
  if v_period.total_amount <= 0 or v_allocated + p_amount > v_period.total_amount then
    return jsonb_build_object('ok', false, 'reason', 'pool_exceeded',
      'remaining', greatest(0, v_period.total_amount - v_allocated));
  end if;

  insert into smartgov.budget_allocation_entries
    (organization_id, period_id, unit_id, amount, spend_from, spend_to, note, created_by)
  values
    (v_account.organization_id, v_period.id, v_unit.id, p_amount, p_spend_from, p_spend_to, v_note, v_account.id)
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
    jsonb_build_object('periodId', v_period.id, 'amount', p_amount, 'spendFrom', p_spend_from,
                       'spendTo', p_spend_to, 'remark', v_note, 'entryId', v_entry));

  return jsonb_build_object('ok', true, 'id', v_entry,
    'allocatedTotal', v_allocated + p_amount);
end;
$$;

create or replace function smartgov.delete_budget_fund_allocation(
  p_session_token text,
  p_entry_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_entry smartgov.budget_allocation_entries%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select e.* into v_entry from smartgov.budget_allocation_entries e
   where e.id = p_entry_id and e.organization_id = v_account.organization_id;
  if v_entry.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  delete from smartgov.budget_allocation_entries where id = v_entry.id;
  update smartgov.budget_allocations
     set allocated_amount = greatest(0, allocated_amount - v_entry.amount),
         set_at = now()
   where period_id = v_entry.period_id and unit_id = v_entry.unit_id;

  perform smartgov.budget_audit(v_account, 'budget_allocation.removed', 'governance_unit', v_entry.unit_id,
    jsonb_build_object('periodId', v_entry.period_id, 'amount', v_entry.amount, 'entryId', v_entry.id));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function smartgov.list_budget_fund_allocations(text, uuid) from public;
revoke all on function smartgov.add_budget_fund_allocation(text, uuid, uuid, numeric, date, date, text) from public;
revoke all on function smartgov.delete_budget_fund_allocation(text, uuid) from public;

notify pgrst, 'reload schema';
