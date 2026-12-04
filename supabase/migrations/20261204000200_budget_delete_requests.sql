-- Deleting Spend requests and liquidation assignments.
--
-- Mirrors the Requirements feed: USG can remove an assignment it gave (and
-- its own drafts), and a council can remove a request or draft it has not
-- turned in yet. Anything already turned in or approved is kept for the
-- record, so a decision can never silently erase a submission.

create or replace function smartgov.delete_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_is_usg boolean;
  v_is_owner boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select l.* into v_row
    from smartgov.budget_liquidations l
   where l.id = p_liquidation_id
     and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_is_usg := smartgov.budget_is_usg(v_account);
  v_is_owner := v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id));

  -- a denied report can still be cleaned up by USG; anything turned in stays.
  if v_row.status in ('requested', 'returned') then
    if not (v_is_usg or v_is_owner) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  elsif v_row.status = 'rejected' then
    if not v_is_usg then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  else
    return jsonb_build_object('ok', false, 'reason', 'cannot_delete');
  end if;

  -- Items and files cascade from the report; uploaded documents are keyed by
  -- the report id inside their storage path, so remove those rows explicitly.
  delete from smartgov.document_uploads du
   where du.organization_id = v_account.organization_id
     and du.storage_path like '%' || v_row.id::text || '%';
  delete from smartgov.audit_log
   where target_type = 'budget_liquidation' and target_id = v_row.id;
  delete from smartgov.budget_liquidations where id = v_row.id;

  return jsonb_build_object('ok', true, 'id', v_row.id);
end;
$$;

revoke all on function smartgov.delete_budget_liquidation(text, uuid) from public;

create or replace function smartgov.delete_budget_request(
  p_session_token text,
  p_budget_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_requests%rowtype;
  v_is_usg boolean;
  v_is_owner boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select b.* into v_row
    from smartgov.budget_requests b
   where b.id = p_budget_id
     and b.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  -- An approved request already feeds allocation and spend, so it is final.
  if v_row.status = 'approved' then
    return jsonb_build_object('ok', false, 'reason', 'cannot_delete');
  end if;

  v_is_usg := smartgov.budget_is_usg(v_account);
  v_is_owner := v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id));
  if not (v_is_usg or v_is_owner) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  -- Line items and linked uploads cascade from the request row.
  delete from smartgov.audit_log
   where target_type = 'budget_request' and target_id = v_row.id;
  delete from smartgov.budget_requests where id = v_row.id;

  return jsonb_build_object('ok', true, 'id', v_row.id);
end;
$$;

revoke all on function smartgov.delete_budget_request(text, uuid) from public;

-- Public wrappers (callRpc targets the public schema).
create or replace function public.delete_budget_liquidation(
  p_session_token text, p_liquidation_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.delete_budget_liquidation($1, $2); $$;

create or replace function public.delete_budget_request(
  p_session_token text, p_budget_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.delete_budget_request($1, $2); $$;

grant execute on function public.delete_budget_liquidation(text, uuid) to anon, authenticated;
grant execute on function public.delete_budget_request(text, uuid) to anon, authenticated;
revoke all on function public.delete_budget_liquidation(text, uuid) from public;
revoke all on function public.delete_budget_request(text, uuid) from public;

notify pgrst, 'reload schema';
