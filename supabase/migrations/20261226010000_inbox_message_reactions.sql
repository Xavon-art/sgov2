-- Inbox (conversation) API support.
-- 1) react_inbox_message: reactions for inbox messages/message_reactions
--    (existing react_to_message targets task messages only).
-- 2) list_inbox_messages: list_messages + reactions + readBy for the UI.
-- 3) get_or_create_umbrella_conversation: resolves/creates the org-wide
--    'usg-umbrella' channel and ensures the caller is a participant.

CREATE OR REPLACE FUNCTION smartgov.react_inbox_message(
  p_session_token text,
  p_message_id uuid,
  p_reaction text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$
declare
  v_account smartgov.accounts%rowtype;
  v_conv_id uuid;
  v_ok boolean;
  v_have boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if p_reaction is null or length(trim(p_reaction)) < 1 or length(trim(p_reaction)) > 32 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select m.conversation_id into v_conv_id
  from smartgov.messages m
  where m.id = p_message_id;

  if v_conv_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select exists (
    select 1 from smartgov.conversation_participants cp
    where cp.conversation_id = v_conv_id
      and cp.account_id = v_account.id
      and cp.deleted_at is null
  ) into v_ok;
  if not v_ok then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  -- PK is (message_id, account_id): one reaction per user per message.
  select exists (
    select 1 from smartgov.message_reactions r
    where r.message_id = p_message_id
      and r.account_id = v_account.id
      and r.reaction = p_reaction
  ) into v_have;

  if v_have then
    delete from smartgov.message_reactions
    where message_id = p_message_id and account_id = v_account.id;
  else
    insert into smartgov.message_reactions (message_id, account_id, reaction)
    values (p_message_id, v_account.id, p_reaction)
    on conflict (message_id, account_id) do update
      set reaction = excluded.reaction, created_at = now();
  end if;

  return jsonb_build_object(
    'ok', true,
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', r.reaction, 'userId', r.account_id))
      from smartgov.message_reactions r
      where r.message_id = p_message_id
    ), '[]'::jsonb)
  );
end;
$function$;

GRANT EXECUTE ON FUNCTION smartgov.react_inbox_message(text, uuid, text) TO service_role;


CREATE OR REPLACE FUNCTION smartgov.list_inbox_messages(
  p_session_token text,
  p_conversation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$
declare
  v_account smartgov.accounts%rowtype;
  v_ok boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  select exists (
    select 1 from smartgov.conversation_participants cp
    where cp.conversation_id = p_conversation_id and cp.account_id = v_account.id and cp.deleted_at is null
  ) into v_ok;
  if not v_ok then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  -- mark read on open
  update smartgov.conversation_participants
     set last_read_at = now()
   where conversation_id = p_conversation_id and account_id = v_account.id;

  return jsonb_build_object(
    'ok', true,
    'messages', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'senderId', m.sender_id,
          'senderName', coalesce(nullif(trim(sa.display_name), ''), sa.email),
          'text', case when m.unsent_at is not null then '' else coalesce(m.body, '') end,
          'createdAt', m.created_at,
          'unsent', (m.unsent_at is not null),
          'readBy', coalesce((
            select jsonb_agg(cp.account_id)
            from smartgov.conversation_participants cp
            where cp.conversation_id = p_conversation_id
              and cp.deleted_at is null
              and cp.account_id <> m.sender_id
              and cp.last_read_at is not null
              and cp.last_read_at >= m.created_at
          ), '[]'::jsonb),
          'reactions', coalesce((
            select jsonb_agg(jsonb_build_object('emoji', r.reaction, 'userId', r.account_id))
            from smartgov.message_reactions r
            where r.message_id = m.id
          ), '[]'::jsonb)
        ) order by m.created_at asc
      )
      from smartgov.messages m
      join smartgov.accounts sa on sa.id = m.sender_id
      where m.conversation_id = p_conversation_id
    ), '[]'::jsonb)
  );
end;
$function$;

GRANT EXECUTE ON FUNCTION smartgov.list_inbox_messages(text, uuid) TO service_role;


CREATE OR REPLACE FUNCTION smartgov.get_or_create_umbrella_conversation(
  p_session_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$
declare
  v_account smartgov.accounts%rowtype;
  v_conv_id uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  select c.id into v_conv_id
  from smartgov.conversations c
  where c.organization_id = v_account.organization_id
    and c.subject = 'usg-umbrella'
  order by c.created_at asc
  limit 1;

  if v_conv_id is null then
    insert into smartgov.conversations (organization_id, created_by, subject)
    values (v_account.organization_id, v_account.id, 'usg-umbrella')
    returning id into v_conv_id;
  end if;

  -- ensure caller participates
  insert into smartgov.conversation_participants (conversation_id, account_id)
  values (v_conv_id, v_account.id)
  on conflict (conversation_id, account_id) do update
    set deleted_at = null;

  -- ensure all active org accounts participate in the umbrella channel
  insert into smartgov.conversation_participants (conversation_id, account_id)
  select v_conv_id, a.id
  from smartgov.accounts a
  where a.organization_id = v_account.organization_id
    and a.status = 'active'
  on conflict (conversation_id, account_id) do nothing;

  return jsonb_build_object('ok', true, 'conversationId', v_conv_id);
end;
$function$;

GRANT EXECUTE ON FUNCTION smartgov.get_or_create_umbrella_conversation(text) TO service_role;


-- Public wrappers so Supabase RPC (and the app's public-schema lookup) can
-- resolve these functions.
CREATE OR REPLACE FUNCTION public.react_inbox_message(p_session_token text, p_message_id uuid, p_reaction text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','extensions','smartgov','pg_temp'
AS $$ select smartgov.react_inbox_message(p_session_token, p_message_id, p_reaction); $$;
GRANT EXECUTE ON FUNCTION public.react_inbox_message(text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.list_inbox_messages(p_session_token text, p_conversation_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','extensions','smartgov','pg_temp'
AS $$ select smartgov.list_inbox_messages(p_session_token, p_conversation_id); $$;
GRANT EXECUTE ON FUNCTION public.list_inbox_messages(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_or_create_umbrella_conversation(p_session_token text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','extensions','smartgov','pg_temp'
AS $$ select smartgov.get_or_create_umbrella_conversation(p_session_token); $$;
GRANT EXECUTE ON FUNCTION public.get_or_create_umbrella_conversation(text) TO service_role;
