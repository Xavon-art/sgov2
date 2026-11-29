-- Patch the existing file functions to carry caption/editedAt without
-- rewriting their full bodies.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='attach_task_response_file';
  d := replace(d, 'p_size_bytes bigint)', 'p_size_bytes bigint, p_caption text default null)');
  d := replace(d,
    E'(task_id, unit_id, account_id, storage_path, original_name, mime_type, size_bytes)\n  values (p_task_id, v_unit, v_account.id, p_storage_path, p_original_name, p_mime_type, p_size_bytes)',
    E'(task_id, unit_id, account_id, storage_path, original_name, mime_type, size_bytes, caption)\n  values (p_task_id, v_unit, v_account.id, p_storage_path, p_original_name, p_mime_type, p_size_bytes, nullif(btrim(coalesce(p_caption, \'\')), \'\'))');
  d := replace(d, 'size_bytes = excluded.size_bytes;', 'size_bytes = excluded.size_bytes, caption = excluded.caption, edited_at = null;');
  execute d;

  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='smartgov' and p.proname='list_task_response_files';
  d := replace(d, E'      ''originalName'', f.original_name,\n',
                  E'      ''originalName'', f.original_name,\n      ''caption'', f.caption,\n      ''editedAt'', f.edited_at,\n');
  execute d;
end $$;

create or replace function public.attach_task_response_file(
  p_session_token text, p_task_id uuid, p_storage_path text,
  p_original_name text, p_mime_type text, p_size_bytes bigint, p_caption text default null)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.attach_task_response_file(p_session_token, p_task_id, p_storage_path, p_original_name, p_mime_type, p_size_bytes, p_caption); $$;
