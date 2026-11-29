-- Realtime signals for surveys so creators and shared viewers refresh live.
create or replace function smartgov.survey_broadcast_signal()
returns trigger
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_org uuid; v_survey uuid;
begin
  if tg_table_name = 'surveys' then
    v_survey := coalesce(new.id, old.id);
  else
    v_survey := coalesce(new.survey_id, old.survey_id);
  end if;
  select organization_id into v_org from smartgov.surveys where id = v_survey;
  perform public.sgov_broadcast_org_signal(v_org, 'survey');
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end;
$$;

drop trigger if exists survey_responses_broadcast on smartgov.survey_responses;
create trigger survey_responses_broadcast
after insert or update or delete on smartgov.survey_responses
for each row execute function smartgov.survey_broadcast_signal();

drop trigger if exists surveys_broadcast on smartgov.surveys;
create trigger surveys_broadcast
after insert or update or delete on smartgov.surveys
for each row execute function smartgov.survey_broadcast_signal();
