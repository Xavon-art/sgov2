-- Clear all notifications for the authenticated account only. Kept separate
-- from mark_all_notifications_read so "clear all" really removes the rows.

create or replace function smartgov.clear_notifications(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_deleted integer;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  delete from smartgov.notifications where account_id = v_account.id;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('ok', true, 'deleted', v_deleted);
end;
$$;

create or replace function public.clear_notifications(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.clear_notifications($1); $$;

revoke all on function public.clear_notifications(text) from public;
grant execute on function public.clear_notifications(text) to anon, authenticated, service_role;
