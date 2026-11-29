-- Expose the post date so trackers can show when the assignment was posted.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'task_detail';
  if position('''createdAt'', v_task.created_at' in d) = 0 then
    d := replace(
      d,
      E'      ''closedAt'', v_task.closed_at,\n',
      E'      ''createdAt'', v_task.created_at,\n      ''closedAt'', v_task.closed_at,\n'
    );
    execute d;
  end if;
end $$;
