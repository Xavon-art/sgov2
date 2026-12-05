-- Further relax task response file attach path check.
-- New submissions upload files before the task draft has a real DB id, so the
-- storage path may contain a temp client id instead of the task uuid.
-- The org-prefix + /proposals/ checks (and document_uploads org ownership) are
-- sufficient; requiring the task id in the path broke first-time LSG uploads.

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
      E'  if split_part(p_storage_path, ''/'', 1) <> v_account.organization_id::text\n     or position(''/proposals/'' || p_task_id::text || ''/'' in p_storage_path) = 0 then\n    return jsonb_build_object(''ok'', false, ''reason'', ''invalid_request'');',
      E'  -- Only require the path belongs to this org''s proposals area. The task-id\n  -- segment may differ when a file was uploaded before the draft got its real id.\n  if split_part(p_storage_path, ''/'', 1) <> v_account.organization_id::text\n     or position(''/proposals/'' in p_storage_path) = 0 then\n    return jsonb_build_object(''ok'', false, ''reason'', ''invalid_request'');');
    execute d;
  end loop;
end $$;
