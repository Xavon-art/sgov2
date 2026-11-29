-- Broadcast notification: USG sends one announcement to every active account
-- in the organization.

create or replace function smartgov.broadcast_notification(
  p_session_token text,
  p_kind text,
  p_title text,
  p_body text,
  p_link text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_actor smartgov.accounts%rowtype;
  v_count integer := 0;
begin
  v_actor := smartgov.authenticate(p_session_token);
  if v_actor.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_actor) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if length(btrim(coalesce(p_title, ''))) < 1 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_actor.organization_id,
         coalesce(nullif(trim(p_kind), ''), 'announcement'),
         trim(p_title),
         nullif(trim(coalesce(p_body, '')), ''),
         nullif(trim(coalesce(p_link, '')), '')
    from smartgov.accounts a
   where a.organization_id = v_actor.organization_id
     and a.status = 'active';
  get diagnostics v_count = row_count;

  perform smartgov.log_audit(
    p_session_token, 'notification.broadcast', 'organization', v_actor.organization_id,
    jsonb_build_object('kind', p_kind, 'title', p_title, 'notified', v_count)
  );

  return jsonb_build_object('ok', true, 'notified', v_count);
end;
$$;

create or replace function public.broadcast_notification(
  p_session_token text, p_kind text, p_title text, p_body text, p_link text
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.broadcast_notification($1, $2, $3, $4, $5); $$;

revoke all on function public.broadcast_notification(text, text, text, text, text) from public;
grant execute on function public.broadcast_notification(text, text, text, text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
