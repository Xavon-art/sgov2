-- Shared viewers (LSG accounts) must be able to open a survey they were given,
-- even when the survey is gated to specific emails or still a draft.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'get_survey';
  if position('or v_account.id = v_survey.created_by' in d) = 0 then
    d := replace(
      d,
      E'    v_is_owner := v_account.account_scope = ''owner'';\n',
      E'    v_is_owner := v_account.account_scope = ''owner''\n      or v_account.id = v_survey.created_by\n      or v_account.id = any(v_survey.result_viewer_ids);\n'
    );
    execute d;
  end if;
end $$;
