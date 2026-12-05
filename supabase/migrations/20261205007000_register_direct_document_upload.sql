-- Registers a direct-to-storage document upload in document_uploads.
-- The /api/documents/upload route uploads bytes to Storage (service client)
-- but could not insert into smartgov.document_uploads under the publishable
-- key because RLS revokes table access. This RPC records the row securely.

create or replace function public.register_direct_document_upload(
  p_session_token text,
  p_storage_path text,
  p_original_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if p_storage_path is null or btrim(p_storage_path) = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if split_part(p_storage_path, '/', 1) <> v_account.organization_id::text then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;

  insert into smartgov.document_uploads
    (storage_path, organization_id, uploaded_by, original_name, mime_type, size_bytes, written_bytes, confirmed_at)
  values
    (p_storage_path, v_account.organization_id, v_account.id,
     left(coalesce(nullif(btrim(p_original_name), ''), 'upload.bin'), 128),
     coalesce(nullif(btrim(p_mime_type), ''), 'application/octet-stream'),
     p_size_bytes, p_size_bytes, now())
  on conflict (storage_path) do update
    set uploaded_by = excluded.uploaded_by,
        original_name = excluded.original_name,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        written_bytes = excluded.written_bytes,
        confirmed_at = now();

  return jsonb_build_object('ok', true, 'storagePath', p_storage_path);
end;
$$;

grant execute on function public.register_direct_document_upload(text, text, text, text, bigint) to anon, authenticated, service_role;
