-- Submitted files can carry a private caption for USG and an edited mark.
alter table smartgov.task_response_files add column if not exists caption text;
alter table smartgov.task_response_files add column if not exists edited_at timestamptz;

create or replace function smartgov.update_task_response_file(
  p_session_token text, p_task_id uuid, p_storage_path text, p_caption text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype; v_units uuid[]; v_unit uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;
  if array_length(v_units, 1) is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  v_unit := coalesce(v_account.unit_id, v_units[1]);
  update smartgov.task_response_files
     set caption = nullif(btrim(coalesce(p_caption, '')), ''), edited_at = now()
   where task_id = p_task_id and storage_path = p_storage_path and unit_id = v_unit;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.update_task_response_file(
  p_session_token text, p_task_id uuid, p_storage_path text, p_caption text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.update_task_response_file(p_session_token, p_task_id, p_storage_path, p_caption); $$;
