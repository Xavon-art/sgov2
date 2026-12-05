-- Drain a pool fund source with a typed reason and an audit entry.
-- Fixes the old guard, which read columns that do not exist.

drop function if exists public.delete_budget_pool_deposit(text, uuid);
drop function if exists smartgov.delete_budget_pool_deposit(text, uuid);

create or replace function smartgov.delete_budget_pool_deposit(
  p_session_token text,
  p_deposit_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_deposit smartgov.budget_pool_deposits%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_reason text;
  v_allocated numeric(14,2);
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if char_length(v_reason) < 5 then return jsonb_build_object('ok', false, 'reason', 'reason_too_short'); end if;
  v_reason := left(v_reason, 500);

  select * into v_deposit from smartgov.budget_pool_deposits
   where id = p_deposit_id and organization_id = v_account.organization_id;
  if v_deposit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select * into v_period from smartgov.budget_periods where id = v_deposit.period_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select coalesce(sum(a.allocated_amount), 0) into v_allocated
    from smartgov.budget_allocations a
    join public.governance_units u on u.id = a.unit_id
   where a.period_id = v_period.id
     and u.organization_id = v_account.organization_id;

  if (v_period.total_amount - v_deposit.amount) < v_allocated then
    return jsonb_build_object('ok', false, 'reason', 'pool_below_allocated');
  end if;

  delete from smartgov.budget_pool_deposit_files where deposit_id = v_deposit.id;
  delete from smartgov.budget_pool_deposits where id = v_deposit.id;

  update smartgov.budget_periods
     set total_amount = greatest(total_amount - v_deposit.amount, 0)
   where id = v_period.id;

  perform smartgov.budget_audit(v_account, 'budget_pool.drain', 'budget_period', v_period.id,
    jsonb_build_object('amount', v_deposit.amount, 'depositId', v_deposit.id, 'note', v_deposit.note, 'reason', v_reason));

  return jsonb_build_object('ok', true, 'id', v_deposit.id, 'amount', v_deposit.amount, 'reason', v_reason);
end;
$$;

create or replace function public.delete_budget_pool_deposit(
  p_session_token text,
  p_deposit_id uuid,
  p_reason text
)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.delete_budget_pool_deposit(p_session_token, p_deposit_id, p_reason);
$$;

revoke all on function smartgov.delete_budget_pool_deposit(text, uuid, text) from public;
grant execute on function smartgov.delete_budget_pool_deposit(text, uuid, text) to anon, authenticated, service_role;
revoke all on function public.delete_budget_pool_deposit(text, uuid, text) from public;
grant execute on function public.delete_budget_pool_deposit(text, uuid, text) to anon, authenticated, service_role;


