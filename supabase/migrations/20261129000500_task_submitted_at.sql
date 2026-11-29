-- Expose the assignment turn-in timestamp on the USG task list so the feed can
-- show when each council handed in its work.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'list_tasks';

  d := replace(d,
    E'            ''status'', ta.status,\n            ''note'', ta.note\n',
    E'            ''status'', ta.status,\n            ''note'', ta.note,\n            ''submittedAt'', ta.submitted_at\n');
  execute d;
end $$;
