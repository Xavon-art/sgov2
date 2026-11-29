-- 25 MB per-file cap (maximum, not minimum).
--
-- The storage table still carried the original 10 MB check, which rejected
-- every chunked upload above 10 MB even though the API and UI allow 25 MB.

alter table smartgov.document_uploads
  drop constraint if exists document_uploads_size_bytes_check;

alter table smartgov.document_uploads
  add constraint document_uploads_size_bytes_check
  check (size_bytes >= 1 and size_bytes <= 26214400);

-- Post attachments are USG uploads; keep the same ceiling as response files.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'attach_task_post_file';
  if position('file_too_large' in d) = 0 then
    d := replace(
      d,
      E'  insert into smartgov.task_post_files\n',
      E'  if coalesce(p_size_bytes, 0) > 26214400 then\n    return jsonb_build_object(''ok'', false, ''reason'', ''file_too_large'');\n  end if;\n  insert into smartgov.task_post_files\n'
    );
    execute d;
  end if;
end $$;
