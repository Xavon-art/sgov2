-- Assignment feed support: a per-council file bucket and assignment comments
-- (public or USG-only) attached to a task. Everything goes through security
-- definer functions so the browser never picks another council's identifier.

create table if not exists smartgov.task_response_files (
  task_id       uuid        not null references smartgov.tasks(id) on delete cascade,
  unit_id       uuid        not null,
  account_id    uuid        not null,
  storage_path  text        not null,
  original_name text        not null,
  mime_type     text,
  size_bytes    bigint      not null,
  created_at    timestamptz not null default now(),
  primary key (task_id, unit_id, storage_path)
);

-- Broadcast a task signal to the office and to the council that owns the row.
create or replace function public.sgv_broadcast_task_related_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org  uuid;
  v_acct uuid;
begin
  select t.organization_id into v_org from smartgov.tasks t where t.id = NEW.task_id;
  if v_org is null then return null; end if;

  for v_acct in
    select a.id from smartgov.accounts a
     where a.organization_id = v_org and smartgov.is_usg(a.id, v_org)
  loop
    perform public.sgov_broadcast_signal(v_acct, 'task');
  end loop;

  if NEW.unit_id is not null then
    for v_acct in select a.id from smartgov.accounts a where a.unit_id = NEW.unit_id
    loop
      perform public.sgov_broadcast_signal(v_acct, 'task');
    end loop;
  else
    for v_acct in
      select a.id
        from smartgov.task_assignments ta
        join smartgov.accounts a on a.unit_id = ta.unit_id
       where ta.task_id = NEW.task_id
    loop
      perform public.sgov_broadcast_signal(v_acct, 'task');
    end loop;
  end if;

  return null;
end;
$$;

revoke all on function public.sgv_broadcast_task_related_signal() from public;

drop trigger if exists sgv_task_files_broadcast on smartgov.task_response_files;
create trigger sgv_task_files_broadcast
  after insert or delete on smartgov.task_response_files
  for each row execute function public.sgv_broadcast_task_related_signal();

drop trigger if exists sgv_task_messages_broadcast on smartgov.task_messages;
create trigger sgv_task_messages_broadcast
  after insert on smartgov.task_messages
  for each row execute function public.sgv_broadcast_task_related_signal();

-- Attach an uploaded file to the caller's council for this assignment.
create or replace function smartgov.attach_task_response_file(
  p_session_token text,
  p_task_id       uuid,
  p_storage_path  text,
  p_original_name text,
  p_mime_type     text,
  p_size_bytes    bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task    smartgov.tasks%rowtype;
  v_units   uuid[];
  v_unit    uuid;
  v_doc     smartgov.document_uploads%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if p_storage_path is null or p_original_name is null
     or length(p_original_name) < 1 or length(p_original_name) > 255 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select t.* into v_task
    from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;
  if array_length(v_units, 1) is null then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  v_unit := coalesce(v_account.unit_id, v_units[1]);
  if not (v_unit = any (v_units)) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if not exists (select 1 from smartgov.task_assignments ta
                  where ta.task_id = p_task_id and ta.unit_id = v_unit) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select du.* into v_doc
    from smartgov.document_uploads du
   where du.storage_path = p_storage_path
     and du.organization_id = v_account.organization_id
     and du.confirmed_at is not null
     and du.large_object_oid is not null
     and du.size_bytes = p_size_bytes;
  if v_doc.storage_path is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_document');
  end if;
  if split_part(p_storage_path, '/', 1) <> v_account.organization_id::text
     or position('/proposals/' || p_task_id::text || '/' in p_storage_path) = 0
     or position('/task_response/' in p_storage_path) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  insert into smartgov.task_response_files
    (task_id, unit_id, account_id, storage_path, original_name, mime_type, size_bytes)
  values
    (p_task_id, v_unit, v_account.id, p_storage_path, p_original_name,
     p_mime_type, p_size_bytes)
  on conflict (task_id, unit_id, storage_path) do update set
    original_name = excluded.original_name,
    mime_type     = excluded.mime_type,
    size_bytes    = excluded.size_bytes;

  return jsonb_build_object(
    'ok', true,
    'unitId', v_unit,
    'storagePath', p_storage_path,
    'originalName', p_original_name,
    'sizeBytes', p_size_bytes);
end;
$$;

-- LSG sees only its own council's files; USG sees every council's files.
create or replace function smartgov.list_task_response_files(p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_usg     boolean;
  v_units   uuid[];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  v_usg := smartgov.is_usg(v_account.id, v_account.organization_id);
  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;

  if not v_usg and not exists (
    select 1 from smartgov.task_assignments ta
     where ta.task_id = p_task_id and ta.unit_id = any (v_units)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unitId', f.unit_id,
        'unitName', (select gu.name from public.governance_units gu where gu.id = f.unit_id),
        'campusName', (select gu.address from public.governance_units gu where gu.id = f.unit_id),
        'submitterEmail', (select a.email from smartgov.accounts a where a.id = f.account_id),
        'storagePath', f.storage_path,
        'originalName', f.original_name,
        'mimeType', f.mime_type,
        'sizeBytes', f.size_bytes,
        'createdAt', f.created_at,
        'mine', (f.unit_id = any (v_units))
      ) order by f.created_at)
        from smartgov.task_response_files f
       where f.task_id = p_task_id
         and (v_usg or f.unit_id = any (v_units))
    ), '[]'::jsonb)
  );
end;
$$;

-- Comments. p_private hides the row from every LSG reader, so only USG can see it.
create or replace function smartgov.post_task_comment(
  p_session_token text,
  p_task_id       uuid,
  p_body          text,
  p_private       boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task    smartgov.tasks%rowtype;
  v_usg     boolean;
  v_units   uuid[];
  v_unit    uuid;
  v_body    text := btrim(coalesce(p_body, ''));
  v_side    text;
  v_id      uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if length(v_body) < 1 or length(v_body) > 4000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select t.* into v_task
    from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  v_usg := smartgov.is_usg(v_account.id, v_account.organization_id);
  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;

  if v_usg then
    v_side := 'usg';
  else
    if array_length(v_units, 1) is null then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    if not exists (select 1 from smartgov.task_assignments ta
                    where ta.task_id = p_task_id and ta.unit_id = any (v_units)) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    v_unit := coalesce(v_account.unit_id, v_units[1]);
    if not (v_unit = any (v_units)) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    v_side := 'lsg';
  end if;

  insert into smartgov.task_messages
    (task_id, unit_id, author_id, author_side, body, hidden_from_unit)
  values
    (p_task_id, v_unit, v_account.id, v_side, v_body, coalesce(p_private, false))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'messageId', v_id, 'side', v_side);
end;
$$;

-- `callRpc` resolves functions in the public schema, so each function needs a
-- thin SQL wrapper there (the same pattern used by the other RPCs).
create or replace function public.list_task_response_files(p_session_token text, p_task_id uuid)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.list_task_response_files(p_session_token, p_task_id); $$;

create or replace function public.attach_task_response_file(
  p_session_token text, p_task_id uuid, p_storage_path text,
  p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.attach_task_response_file(p_session_token, p_task_id, p_storage_path, p_original_name, p_mime_type, p_size_bytes); $$;

create or replace function public.post_task_comment(
  p_session_token text, p_task_id uuid, p_body text, p_private boolean default false)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.post_task_comment(p_session_token, p_task_id, p_body, p_private); $$;

revoke all on function smartgov.attach_task_response_file(text, uuid, text, text, text, bigint) from public;
revoke all on function smartgov.list_task_response_files(text, uuid) from public;
revoke all on function smartgov.post_task_comment(text, uuid, text, boolean) from public;
