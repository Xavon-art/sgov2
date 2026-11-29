-- USG can edit an assignment post (title, announcement, deadline).
create or replace function smartgov.update_task_post(
  p_session_token text,
  p_task_id uuid,
  p_title text,
  p_details text,
  p_due_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if length(v_title) < 1 or length(v_title) > 300 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select t.* into v_task
    from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  update smartgov.tasks
     set title = v_title,
         details = coalesce(p_details, ''),
         due_date = p_due_date
   where id = p_task_id;

  return jsonb_build_object('ok', true, 'taskId', p_task_id);
end;
$$;

create or replace function public.update_task_post(
  p_session_token text, p_task_id uuid, p_title text, p_details text, p_due_date date)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.update_task_post(p_session_token, p_task_id, p_title, p_details, p_due_date); $$;
