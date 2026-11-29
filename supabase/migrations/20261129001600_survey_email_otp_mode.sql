-- "Specific emails only" stores access_mode = email_otp so the respondent must
-- prove the address with a one-time code. The original RPC whitelist only knew
-- public / email_list / authenticated.
do $$
declare d text;
begin
  for d in
    select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'smartgov' and p.proname in ('create_survey','update_survey')
  loop
    if position('''email_otp''' in d) = 0 then
      d := replace(d, '''public'', ''email_list'', ''authenticated''', '''public'', ''email_list'', ''email_otp'', ''authenticated''');
      execute d;
    end if;
  end loop;
end $$;
