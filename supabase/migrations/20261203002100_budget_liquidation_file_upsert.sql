-- Re-uploading a receipt with the same name as an existing attachment used to
-- violate `budget_liquidation_files_liquidation_id_storage_path_key` and fail the
-- whole attach request. Treat the same storage path as the same file: refresh
-- the metadata instead of inserting a duplicate row.
create or replace function smartgov.add_budget_liquidation_file(
  p_session_token text,
  p_liquidation_id uuid,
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
  v_row smartgov.budget_liquidations%rowtype;
  v_id uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  select l.* into v_row from smartgov.budget_liquidations l
   where l.id = p_liquidation_id and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (smartgov.budget_is_usg(v_account)
          or v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id))) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_row.status not in ('requested', 'returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_status');
  end if;
  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if not exists (select 1 from smartgov.document_uploads du
                  where du.storage_path = p_storage_path
                    and du.organization_id = v_account.organization_id
                    and du.confirmed_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file');
  end if;
  insert into smartgov.budget_liquidation_files
    (liquidation_id, organization_id, storage_path, original_name, mime_type, size_bytes, uploaded_by)
  values
    (v_row.id, v_account.organization_id, p_storage_path, p_original_name, coalesce(p_mime_type, 'application/octet-stream'),
     p_size_bytes, v_account.id)
  on conflict (liquidation_id, storage_path) do update set
    original_name = excluded.original_name,
    mime_type = excluded.mime_type,
    size_bytes = excluded.size_bytes,
    uploaded_by = excluded.uploaded_by
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function smartgov.add_budget_liquidation_file(text, uuid, text, text, text, bigint) from public;
grant execute on function smartgov.add_budget_liquidation_file(text, uuid, text, text, text, bigint) to anon, authenticated;
