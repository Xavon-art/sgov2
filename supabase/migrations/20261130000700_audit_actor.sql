-- Audit log: the page needs to show who acted, not just an actor id. Return the
-- actor's display name alongside each entry and let any USG-side reviewer read
-- the ledger, not only the founding owner.

create or replace function smartgov.list_audit_log(p_session_token text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;
  if v_account.account_scope <> 'owner'
     and not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'entries', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'action', a.action,
          'targetType', a.target_type,
          'targetId', a.target_id,
          'detail', a.detail,
          'createdAt', a.created_at,
          'actorId', a.actor_id,
          'actorName', (select acc.display_name from smartgov.accounts acc where acc.id = a.actor_id),
          'actorEmail', (select acc.email from smartgov.accounts acc where acc.id = a.actor_id),
          'actorScope', (select acc.account_scope from smartgov.accounts acc where acc.id = a.actor_id)
        ) order by a.created_at desc
      )
      from smartgov.audit_log a
      where a.organization_id = v_account.organization_id
      limit greatest(1, least(coalesce(p_limit, 200), 500))
    ), '[]'::jsonb)
  );
end;
$$;

notify pgrst, 'reload schema';
