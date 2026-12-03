-- The aggregate in `budget_allocations` remains the authoritative number: legacy
-- RPCs, the pool guard, and the overview all read it. The ledger in
-- `budget_allocation_entries` records tranches. Absolute writes ("Adjust",
-- "Bulk edit") change the aggregate only, so the two can differ by design.
--
-- That difference used to be hidden: `unitemized` was clamped at zero, so after
-- a downward adjustment the panel showed tranches summing above the real
-- allocation. Report the signed residual instead and let the UI label it.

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
        'unitemized', coalesce(ba.allocated_amount, 0) - coalesce(it.total, 0)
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
         and (coalesce(ba.allocated_amount, 0) <> 0 or coalesce(it.total, 0) <> 0)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function smartgov.list_budget_fund_allocations(text, uuid) from public;
notify pgrst, 'reload schema';
