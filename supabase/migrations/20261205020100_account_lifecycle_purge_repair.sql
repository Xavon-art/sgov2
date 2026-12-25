-- 20261205020100 -- Repair purge_officer for the current author columns.
--
-- The account-lifecycle delete path reuses purge_officer, which was written
-- before budget spending, task threads, personal requests and accomplishment
-- reports had author columns. Those references are plain NO ACTION, so the
-- original re-point list left the delete failing with a foreign-key error.
--
-- This file only widens the list of authored rows handed to the acting owner;
-- the semantics are unchanged: leaving is not a reason for the organization to
-- lose records. The account row is still deleted last.

create or replace function smartgov.purge_officer(
  p_session_token text,
  p_account_id    uuid,
  p_confirm_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_owner  smartgov.accounts%rowtype;
  v_target smartgov.accounts%rowtype;
  v_seats  integer;
begin
  v_owner := smartgov.authenticate(p_session_token);

  if v_owner.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if not smartgov.is_central_manager(v_owner) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if v_owner.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  select * into v_target
  from smartgov.accounts
  where id = p_account_id
    and organization_id = v_owner.organization_id;

  if v_target.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_target.id = v_owner.id or v_target.account_scope = 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if lower(trim(coalesce(p_confirm_email, ''))) <> lower(v_target.email) then
    return jsonb_build_object('ok', false, 'reason', 'confirm_mismatch');
  end if;

  select count(*)
    into v_seats
    from smartgov.unit_memberships m
    join smartgov.roster r on r.id = m.roster_id
   where r.account_id = v_target.id
     and m.end_date is null;

  delete from smartgov.roster where account_id = v_target.id;

  -- Programs, proposals and their review chain.
  update smartgov.programs              set created_by   = v_owner.id where created_by   = v_target.id;
  update smartgov.proposals             set created_by   = v_owner.id where created_by   = v_target.id;
  update smartgov.proposal_versions     set submitted_by = v_owner.id where submitted_by = v_target.id;
  update smartgov.proposal_requirements set created_by   = v_owner.id where created_by   = v_target.id;
  update smartgov.reviews               set decided_by   = v_owner.id where decided_by   = v_target.id;

  -- Budget and liquidation records.
  update smartgov.budget_requests       set requested_by = v_owner.id where requested_by = v_target.id;
  update smartgov.budget_expenses       set recorded_by  = v_owner.id where recorded_by  = v_target.id;
  update smartgov.usg_expenses          set recorded_by  = v_owner.id where recorded_by  = v_target.id;

  -- Documents and submissions.
  update smartgov.document_uploads      set uploaded_by  = v_owner.id where uploaded_by  = v_target.id;
  update smartgov.submission_verifications set verified_by = v_owner.id where verified_by = v_target.id;

  -- Tasks and their threads.
  update smartgov.tasks                 set created_by   = v_owner.id where created_by   = v_target.id;
  update smartgov.task_messages         set author_id    = v_owner.id where author_id    = v_target.id;
  update smartgov.task_extensions       set requested_by = v_owner.id where requested_by = v_target.id;
  update smartgov.task_extensions       set decided_by   = v_owner.id where decided_by   = v_target.id;
  update smartgov.task_requirement_reviews set reviewer_id = v_owner.id where reviewer_id = v_target.id;

  -- Requests the officer filed for themselves.
  update smartgov.personal_requests     set created_by   = v_owner.id where created_by   = v_target.id;
  update smartgov.personal_requests     set decided_by   = v_owner.id where decided_by   = v_target.id;

  delete from smartgov.accounts where id = v_target.id;

  return jsonb_build_object(
    'ok', true,
    'purgedEmail', v_target.email,
    'purgedName', v_target.display_name,
    'seatsFreed', v_seats
  );
end;
$$;

revoke all on function smartgov.purge_officer(text, uuid, text) from public, anon, authenticated;

create or replace function public.purge_officer(
  p_session_token text,
  p_account_id    uuid,
  p_confirm_email text
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.purge_officer(p_session_token, p_account_id, p_confirm_email); $$;

revoke all on function public.purge_officer(text, uuid, text) from public;
grant execute on function public.purge_officer(text, uuid, text) to anon, authenticated;
