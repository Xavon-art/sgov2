-- Drain every pool fund source for one period under the umbrella at once.
-- USG only, typed reason required, one audit entry for the whole move.

create or replace function smartgov.drain_all_budget_pool_deposits(
  p_session_token text,
  p_period_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_reason text;
  v_total numeric(14,2);
  v_count integer;
  v_allocated numeric(14,2);
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if char_length(v_reason) < 5 then return jsonb_build_object('ok', false, 'reason', 'reason_too_short'); end if;
  v_reason := left(v_reason, 500);

  select * into v_period from smartgov.budget_periods
   where id = p_period_id and organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select coalesce(sum(amount), 0), count(*) into v_total, v_count
    from smartgov.budget_pool_deposits
   where period_id = v_period.id and organization_id = v_account.organization_id;
  if v_count = 0 then return jsonb_build_object('ok', false, 'reason', 'pool_empty'); end if;

  select coalesce(sum(a.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations a
    join public.governance_units u on u.id = a.unit_id
   where a.period_id = v_period.id
     and u.organization_id = v_account.organization_id;

  if (v_period.total_amount - v_total) < v_allocated then
    return jsonb_build_object('ok', false, 'reason', 'pool_below_allocated');
  end if;

  delete from smartgov.budget_pool_deposit_files
   where deposit_id in (
     select id from smartgov.budget_pool_deposits
      where period_id = v_period.id and organization_id = v_account.organization_id
   );
  delete from smartgov.budget_pool_deposits
   where period_id = v_period.id and organization_id = v_account.organization_id;

  update smartgov.budget_periods
     set total_amount = greatest(total_amount - v_total, 0)
   where id = v_period.id;

  perform smartgov.budget_audit(v_account, 'budget_pool.drain_all', 'budget_period', v_period.id,
    jsonb_build_object('amount', v_total, 'depositCount', v_count, 'reason', v_reason));

  return jsonb_build_object('ok', true, 'amount', v_total, 'count', v_count, 'reason', v_reason);
end;
$$;

create or replace function public.drain_all_budget_pool_deposits(
  p_session_token text,
  p_period_id uuid,
  p_reason text
)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.drain_all_budget_pool_deposits(p_session_token, p_period_id, p_reason);
$$;

revoke all on function smartgov.drain_all_budget_pool_deposits(text, uuid, text) from public;
grant execute on function smartgov.drain_all_budget_pool_deposits(text, uuid, text) to anon, authenticated, service_role;
revoke all on function public.drain_all_budget_pool_deposits(text, uuid, text) from public;
grant execute on function public.drain_all_budget_pool_deposits(text, uuid, text) to anon, authenticated, service_role;
