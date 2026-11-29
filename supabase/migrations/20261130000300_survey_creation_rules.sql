-- Survey creation and deletion rules.
--
-- USG (owner scope) may create a survey directly. LSG must have an approved
-- survey request before creating one, so the approval flow cannot be bypassed
-- through the API. Deleting stays allowed for the creator or USG (enforced in
-- smartgov.delete_survey); the UI now shows the action to creators with a
-- confirmation because responses are removed too.

create or replace function public.create_survey(
  p_session_token text,
  p_title text,
  p_description text,
  p_access_mode text,
  p_allowed_emails text[],
  p_response_limit integer,
  p_deadline timestamptz
) returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is not null and v_account.account_scope <> 'owner' then
    if not exists (
      select 1 from smartgov.survey_requests r
       where r.organization_id = v_account.organization_id
         and r.created_by = v_account.id
         and r.status = 'approved'
         and r.survey_id is null
    ) then
      return jsonb_build_object('ok', false, 'reason', 'approval_required');
    end if;
  end if;
  return smartgov.create_survey(
    p_session_token, p_title, p_description, p_access_mode,
    p_allowed_emails, p_response_limit, p_deadline
  );
end $$;
