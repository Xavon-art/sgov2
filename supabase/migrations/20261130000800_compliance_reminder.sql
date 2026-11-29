-- Compliance reminder: USG nudges one council, or every council, with an
-- in-app notification. Null unit means "all LSG units in the organization".

create or replace function smartgov.remind_council(
  p_session_token text,
  p_unit_id uuid,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_message text := btrim(coalesce(p_message, ''));
  v_units   uuid[];
  v_count   integer := 0;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if length(v_message) < 3 or length(v_message) > 500 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  if p_unit_id is not null then
    if not exists (
      select 1 from public.governance_units gu
       where gu.id = p_unit_id and gu.organization_id = v_account.organization_id
    ) then
      return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    v_units := array[p_unit_id];
  else
    select coalesce(array_agg(gu.id), '{}'::uuid[]) into v_units
      from public.governance_units gu
     where gu.organization_id = v_account.organization_id
       and gu.unit_type::text <> 'usg';
  end if;

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'compliance_reminder', 'Compliance reminder', v_message, '/app/admin/compliance'
    from smartgov.accounts a
   where a.organization_id = v_account.organization_id
     and a.status = 'active'
     and a.unit_id = any (v_units);
  get diagnostics v_count = row_count;

  perform smartgov.log_audit(
    p_session_token,
    'compliance.reminder',
    'governance_unit',
    p_unit_id,
    jsonb_build_object('message', v_message, 'notified', v_count, 'allUnits', p_unit_id is null)
  );

  return jsonb_build_object('ok', true, 'notified', v_count);
end;
$$;

create or replace function public.remind_council(p_session_token text, p_unit_id uuid, p_message text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.remind_council($1, $2, $3); $$;

revoke all on function public.remind_council(text, uuid, text) from public;
grant execute on function public.remind_council(text, uuid, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
