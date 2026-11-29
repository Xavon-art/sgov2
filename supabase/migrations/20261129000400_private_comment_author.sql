-- A private note is visible only to USG and to the LSG who wrote it.
-- list_task_thread hides it from all LSG readers, so the author's own notes
-- are fetched separately and labelled by the comments API.
create or replace function smartgov.list_my_private_task_comments(
  p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  return jsonb_build_object('ok', true, 'comments', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id,
      'unitId', m.unit_id,
      'unitName', (select gu.name from public.governance_units gu where gu.id = m.unit_id),
      'authorId', m.author_id,
      'authorName', (select coalesce(nullif(btrim(a.display_name), ''), a.email)
                       from smartgov.accounts a where a.id = m.author_id),
      'authorSide', m.author_side,
      'body', m.body,
      'createdAt', m.created_at,
      'mine', true,
      'private', true,
      'unsent', false,
      'replyTo', m.reply_to,
      'editedAt', m.edited_at,
      'reactions', '[]'::jsonb
    ) order by m.created_at)
    from smartgov.task_messages m
   where m.task_id = p_task_id
     and m.author_id = v_account.id
     and m.hidden_from_unit
  ), '[]'::jsonb));
end;
$$;

create or replace function public.list_my_private_task_comments(
  p_session_token text, p_task_id uuid)
returns jsonb
language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.list_my_private_task_comments(p_session_token, p_task_id); $$;
