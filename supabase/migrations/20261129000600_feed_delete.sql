-- LSG may delete only their own comment; USG may delete their own post and
-- everything attached to it.
create or replace function smartgov.delete_task_comment(
  p_session_token text, p_message_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype; v_author uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  select author_id into v_author from smartgov.task_messages where id = p_message_id;
  if v_author is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_author <> v_account.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  delete from smartgov.task_messages where id = p_message_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function smartgov.delete_task_post(
  p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype; v_org uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select organization_id into v_org from smartgov.tasks where id = p_task_id;
  if v_org is null or v_org <> v_account.organization_id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  delete from smartgov.task_requirement_reviews
   where requirement_id in (select id from smartgov.task_requirements where task_id = p_task_id);
  delete from smartgov.task_requirement_submissions
   where requirement_id in (select id from smartgov.task_requirements where task_id = p_task_id);
  delete from smartgov.task_requirement_answer_versions
   where requirement_id in (select id from smartgov.task_requirements where task_id = p_task_id);
  delete from smartgov.task_response_files where task_id = p_task_id;
  delete from smartgov.task_messages where task_id = p_task_id;
  delete from smartgov.task_extensions where task_id = p_task_id;
  delete from smartgov.review_timeline where task_id = p_task_id;
  delete from smartgov.task_assignments where task_id = p_task_id;
  delete from smartgov.task_requirements where task_id = p_task_id;
  delete from smartgov.notifications where link like '%task=' || p_task_id::text || '%';
  delete from smartgov.audit_log where target_id = p_task_id;
  delete from smartgov.document_uploads
   where organization_id = v_org and storage_path like '%' || p_task_id::text || '%';
  delete from smartgov.tasks where id = p_task_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.delete_task_comment(p_session_token text, p_message_id uuid)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.delete_task_comment(p_session_token, p_message_id); $$;

create or replace function public.delete_task_post(p_session_token text, p_task_id uuid)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.delete_task_post(p_session_token, p_task_id); $$;
