-- Exposes whether the signed-in account may delete a survey, so the survey
-- detail page can show Delete to the creator and to USG.

create or replace function smartgov.can_delete_survey(p_session_token text, p_survey_id uuid)
returns boolean language sql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
  select exists (
    select 1
      from smartgov.surveys s, smartgov.accounts a
     where a = smartgov.authenticate(p_session_token)
       and s.id = p_survey_id
       and s.organization_id = a.organization_id
       and (s.created_by = a.id or a.account_scope = 'owner')
  );
$$;

create or replace function public.can_delete_survey(p_session_token text, p_survey_id uuid)
returns boolean language sql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
  select smartgov.can_delete_survey(p_session_token, p_survey_id); $$;
