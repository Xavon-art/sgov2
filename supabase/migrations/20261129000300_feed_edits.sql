-- LSG can replace its own submitted file and edit its own comment.
create or replace function smartgov.delete_task_response_file(
  p_session_token text, p_task_id uuid, p_storage_path text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_units uuid[];
  v_unit uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;
  if array_length(v_units, 1) is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  v_unit := coalesce(v_account.unit_id, v_units[1]);
  delete from smartgov.task_response_files
   where task_id = p_task_id and storage_path = p_storage_path and unit_id = v_unit;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  delete from smartgov.document_uploads where storage_path = p_storage_path;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.edit_task_comment(
  p_session_token text, p_message_id uuid, p_body text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_msg smartgov.task_messages%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if length(v_body) < 1 or length(v_body) > 4000 then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  select m.* into v_msg from smartgov.task_messages m where m.id = p_message_id;
  if v_msg.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_msg.author_id <> v_account.id then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  update smartgov.task_messages set body = v_body, edited_at = now() where id = p_message_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.delete_task_response_file(p_session_token text, p_task_id uuid, p_storage_path text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.delete_task_response_file(p_session_token, p_task_id, p_storage_path); $$;

create or replace function public.edit_task_comment(p_session_token text, p_message_id uuid, p_body text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.edit_task_comment(p_session_token, p_message_id, p_body); $$;

drop trigger if exists sgv_task_messages_broadcast on smartgov.task_messages;
create trigger sgv_task_messages_broadcast after insert or update on smartgov.task_messages
  for each row execute function public.sgv_broadcast_task_related_signal();
