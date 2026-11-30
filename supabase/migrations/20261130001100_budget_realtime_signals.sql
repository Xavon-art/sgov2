-- Realtime: budget RPCs now broadcast signals so USG and LSG dashboards refresh
-- immediately when allocations, requests, decisions, or expenses change.

-- Signal every active USG-side account in the organization about a budget change.
create or replace function smartgov.sgov_broadcast_budget_signal(
  p_organization_id uuid,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  r record;
begin
  for r in
    select a.id
      from smartgov.accounts a
     where a.organization_id = p_organization_id
       and a.status = 'active'
       and (not coalesce(a.is_unit_account, false) or smartgov.budget_is_usg(a))
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, p_kind);
    exception when others then
      null;
    end;
  end loop;
end;
$$;

-- Also signal LSG unit members when their own budget changes.
create or replace function smartgov.sgov_broadcast_budget_unit_signal(
  p_organization_id uuid,
  p_unit_id uuid,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  r record;
begin
  -- USG side first
  perform smartgov.sgov_broadcast_budget_signal(p_organization_id, p_kind);

  -- Then the LSG unit's own accounts
  for r in
    select a.id
      from smartgov.accounts a
     where a.organization_id = p_organization_id
       and a.status = 'active'
       and coalesce(a.is_unit_account, false)
       and a.unit_id = p_unit_id
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, p_kind);
    exception when others then
      null;
    end;
  end loop;
end;
$$;
