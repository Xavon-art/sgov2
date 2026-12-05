-- Let USG delete an approved liquidation (a spent record), with a typed reason
-- and an audit entry. The old function refused approved rows and erased the
-- audit rows for the liquidation, which hid the move.

drop function if exists public.delete_budget_liquidation(text, uuid);
drop function if exists smartgov.delete_budget_liquidation(text, uuid);

create or replace function smartgov.delete_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_reason text;
  v_is_usg boolean;
  v_is_filer boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if char_length(v_reason) < 5 then return jsonb_build_object('ok', false, 'reason', 'reason_too_short'); end if;
  v_reason := left(v_reason, 500);

  select l.* into v_row
    from smartgov.budget_liquidations l
   where l.id = p_liquidation_id
     and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_is_usg := smartgov.budget_is_usg(v_account);
  v_is_filer := v_row.requested_by = v_account.id;

  if v_row.status in ('requested', 'returned') then
    if not (v_is_usg or v_is_filer) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  elsif v_row.status in ('rejected', 'approved') then
    -- A spent record or a denied report can be cleaned up by USG only.
    if not v_is_usg then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  else
    return jsonb_build_object('ok', false, 'reason', 'cannot_delete');
  end if;

  -- Keep the ledger: record the removal before the row disappears.
  perform smartgov.budget_audit(v_account, 'budget_liquidation.deleted', 'budget_liquidation', v_row.id,
    jsonb_build_object(
      'title', v_row.title,
      'amount', v_row.amount,
      'status', v_row.status,
      'periodId', v_row.period_id,
      'unitId', v_row.unit_id,
      'reason', v_reason
    ));

  delete from smartgov.document_uploads du
   where du.organization_id = v_account.organization_id
     and du.storage_path like '%' || v_row.id::text || '%';
  delete from smartgov.budget_liquidations where id = v_row.id;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'amount', v_row.amount, 'status', v_row.status);
end;
$$;

create or replace function public.delete_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid,
  p_reason text
)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.delete_budget_liquidation(p_session_token, p_liquidation_id, p_reason);
$$;

revoke all on function smartgov.delete_budget_liquidation(text, uuid, text) from public;
grant execute on function smartgov.delete_budget_liquidation(text, uuid, text) to anon, authenticated, service_role;
revoke all on function public.delete_budget_liquidation(text, uuid, text) from public;
grant execute on function public.delete_budget_liquidation(text, uuid, text) to anon, authenticated, service_role;
