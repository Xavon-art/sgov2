-- Allow task response attachments whose storage slot key is not literally
-- "task_response" (e.g. supporting_docs). The path is already scoped to the
-- organization and the task's proposal folder; requiring /task_response/ broke
-- LSG submission uploads from the new-submission flow.

do $$
declare d text;
begin
  for d in
    select pg_get_functiondef(p.oid)
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'smartgov' and p.proname = 'attach_task_response_file'
  loop
    d := replace(d,
      E'  if split_part(p_storage_path, ''/'', 1) <> v_account.organization_id::text\n     or position(''/proposals/'' || p_task_id::text || ''/'' in p_storage_path) = 0\n     or position(''/task_response/'' in p_storage_path) = 0 then\n    return jsonb_build_object(''ok'', false, ''reason'', ''invalid_request'');',
      E'  if split_part(p_storage_path, ''/'', 1) <> v_account.organization_id::text\n     or position(''/proposals/'' || p_task_id::text || ''/'' in p_storage_path) = 0 then\n    return jsonb_build_object(''ok'', false, ''reason'', ''invalid_request'');');
    execute d;
  end loop;
end $$;
