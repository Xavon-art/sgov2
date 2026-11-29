-- USG post attachments.
--
-- The post form uploads reference files before the task exists, so the file is
-- stored in document_uploads under a temporary id. This table is the link from
-- the real task to those uploads, which is what the feed reads to render the
-- attachment list and the image thumbnail.
create table if not exists smartgov.task_post_files (
  task_id uuid not null references smartgov.tasks(id) on delete cascade,
  storage_path text not null,
  original_name text not null,
  mime_type text,
  size_bytes bigint not null default 0,
  uploaded_by uuid references smartgov.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, storage_path)
);

create index if not exists task_post_files_task_idx
  on smartgov.task_post_files (task_id, created_at);

-- Attach (or refresh) a reference file on a post. USG only.
create or replace function smartgov.attach_task_post_file(
  p_session_token text,
  p_task_id uuid,
  p_storage_path text,
  p_original_name text,
  p_mime_type text,
  p_size_bytes bigint)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select t.* into v_task from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  if not exists (
    select 1 from smartgov.document_uploads du
     where du.storage_path = p_storage_path
       and du.organization_id = v_account.organization_id
       and du.confirmed_at is not null
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  insert into smartgov.task_post_files
    (task_id, storage_path, original_name, mime_type, size_bytes, uploaded_by)
  values
    (p_task_id, p_storage_path, coalesce(nullif(btrim(p_original_name), ''), 'Attachment'),
     p_mime_type, greatest(coalesce(p_size_bytes, 0), 0), v_account.id)
  on conflict (task_id, storage_path) do update
    set original_name = excluded.original_name,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes;

  return jsonb_build_object('ok', true);
end;
$$;

-- Files USG attached to the assignment itself. Visible to USG and to every
-- council the post was assigned to.
create or replace function smartgov.list_task_post_files(p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
  v_usg boolean;
  v_units uuid[];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select t.* into v_task from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_usg := smartgov.is_usg(v_account.id, v_account.organization_id);
  select coalesce(array_agg(u), '{}'::uuid[]) into v_units
    from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;

  if not v_usg and not exists (
    select 1 from smartgov.task_assignments ta
     where ta.task_id = p_task_id and ta.unit_id = any (v_units)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return jsonb_build_object('ok', true, 'files', coalesce((
    select jsonb_agg(jsonb_build_object(
      'storagePath', f.storage_path,
      'originalName', f.original_name,
      'mimeType', f.mime_type,
      'sizeBytes', f.size_bytes,
      'createdAt', f.created_at
    ) order by f.created_at)
      from smartgov.task_post_files f
     where f.task_id = p_task_id
  ), '[]'::jsonb));
end;
$$;

create or replace function smartgov.delete_task_post_file(
  p_session_token text, p_task_id uuid, p_storage_path text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_task smartgov.tasks%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.is_usg(v_account.id, v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select t.* into v_task from smartgov.tasks t
   where t.id = p_task_id and t.organization_id = v_account.organization_id;
  if v_task.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  delete from smartgov.task_post_files
   where task_id = p_task_id and storage_path = p_storage_path;

  delete from smartgov.document_uploads
   where storage_path = p_storage_path
     and organization_id = v_account.organization_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.attach_task_post_file(
  p_session_token text, p_task_id uuid, p_storage_path text,
  p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.attach_task_post_file(p_session_token, p_task_id, p_storage_path, p_original_name, p_mime_type, p_size_bytes); $$;

create or replace function public.list_task_post_files(p_session_token text, p_task_id uuid)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.list_task_post_files(p_session_token, p_task_id); $$;

create or replace function public.delete_task_post_file(p_session_token text, p_task_id uuid, p_storage_path text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.delete_task_post_file(p_session_token, p_task_id, p_storage_path); $$;

-- Feed payloads now carry the post's own attachments.
create or replace function smartgov.list_tasks(p_session_token text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $function$
declare
  v_account smartgov.accounts%rowtype;
  v_is_usg  boolean;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  v_is_usg := v_account.account_scope = 'owner'
             or smartgov.is_org_reviewer(v_account.id, v_account.organization_id);

  return jsonb_build_object(
    'ok', true,
    'scope', case when v_is_usg then 'organization' else 'unit' end,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'details', t.details,
        'dueDate', t.due_date,
        'priority', t.priority,
        'createdAt', t.created_at,
        'closed', t.closed_at is not null,
        'overdue', (t.due_date is not null
                    and t.due_date < current_date
                    and coalesce((
                      select min(ta.status) from smartgov.task_assignments ta
                       where ta.task_id = t.id), '') <> 'done'),
        'daysLeft', case when t.due_date is null then null
                         else (t.due_date - current_date) end,
        'postFiles', coalesce((
          select jsonb_agg(jsonb_build_object(
            'storagePath', f.storage_path,
            'originalName', f.original_name,
            'mimeType', f.mime_type,
            'sizeBytes', f.size_bytes,
            'createdAt', f.created_at
          ) order by f.created_at)
            from smartgov.task_post_files f
           where f.task_id = t.id
        ), '[]'::jsonb),
        'postFileCount', (select count(*) from smartgov.task_post_files f where f.task_id = t.id),
        'assignments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'unitId', ta.unit_id,
            'unitName', (select gu.name from public.governance_units gu where gu.id = ta.unit_id),
            'status', ta.status,
            'note', ta.note,
            'submittedAt', ta.submitted_at,
            'decisionAt', ta.decision_at,
            'decisionNote', ta.decision_note
          ) order by (select gu.name from public.governance_units gu where gu.id = ta.unit_id))
            from smartgov.task_assignments ta
           where ta.task_id = t.id
             and (v_is_usg or ta.unit_id in (
                   select u from (
                     select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) as u
                   ) s
                 ))
        ), '[]'::jsonb),
        'doneUnits', (select count(*) from smartgov.task_assignments ta
                       where ta.task_id = t.id and ta.status = 'done'),
        'totalUnits', (select count(*) from smartgov.task_assignments ta where ta.task_id = t.id)
      ) order by t.due_date nulls last, t.created_at desc)
        from smartgov.tasks t
       where t.organization_id = v_account.organization_id
         and (v_is_usg or exists (
               select 1 from smartgov.task_assignments ta
                where ta.task_id = t.id
                  and ta.unit_id in (
                    select u from (
                      select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) as u
                    ) s
                  )
         ))
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function smartgov.list_unit_tasks(
  p_session_token text, p_status text, p_due_from date, p_due_to date,
  p_overdue boolean, p_search text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $function$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_account.unit_id is null then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'task_id', t.id,
      'title', t.title,
      'details', t.details,
      'due_date', t.due_date,
      'due_time', t.due_time,
      'due_timezone', t.due_timezone,
      'priority', t.priority,
      'created_at', t.created_at,
      'closed', t.closed_at is not null,
      'status', ta.status,
      'submitted_at', ta.submitted_at,
      'decision_at', ta.decision_at,
      'decision_note', ta.decision_note,
      'late', ta.late,
      'opened_by_usg_at', ta.opened_by_usg_at,
      'postFiles', coalesce((
        select jsonb_agg(jsonb_build_object(
          'storagePath', f.storage_path,
          'originalName', f.original_name,
          'mimeType', f.mime_type,
          'sizeBytes', f.size_bytes,
          'createdAt', f.created_at
        ) order by f.created_at)
          from smartgov.task_post_files f
         where f.task_id = t.id
      ), '[]'::jsonb),
      'postFileCount', (select count(*) from smartgov.task_post_files f where f.task_id = t.id),
      'requirement_count', (select count(*) from smartgov.task_requirements tr where tr.task_id = t.id),
      'answered_count', (select count(*) from smartgov.task_requirement_submissions trs join smartgov.task_requirements tr on tr.id = trs.requirement_id where tr.task_id = t.id and trs.unit_id = v_account.unit_id and (nullif(btrim(coalesce(trs.storage_path,'')),'') is not null or nullif(btrim(coalesce(trs.link_url,'')),'') is not null))
    ) order by t.created_at desc)
    from smartgov.tasks t
    join smartgov.task_assignments ta on ta.task_id = t.id
    where ta.unit_id = v_account.unit_id
      and t.organization_id = v_account.organization_id
      and (p_status is null or p_status = '' or ta.status = p_status)
      and (p_due_from is null or t.due_date >= p_due_from)
      and (p_due_to is null or t.due_date <= p_due_to)
      and (p_overdue is not true or (t.due_date is not null and t.due_date < current_date and ta.status not in ('approved','rejected')))
      and (p_search is null or p_search = '' or t.title ilike '%' || p_search || '%' or t.details ilike '%' || p_search || '%')
  ), '[]'::jsonb);
end;
$function$;

create or replace function smartgov.task_detail(p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $function$
declare
  v_account smartgov.accounts%rowtype;
  v_task    smartgov.tasks%rowtype;
  v_usg     boolean;
  v_units   uuid[];
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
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

  if not v_usg and not exists (
    select 1 from smartgov.task_assignments ta
     where ta.task_id = p_task_id and ta.unit_id = any (v_units)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'task', jsonb_build_object(
      'id', v_task.id,
      'title', v_task.title,
      'details', v_task.details,
      'dueDate', v_task.due_date,
      'dueTime', v_task.due_time,
      'dueTimezone', v_task.due_timezone,
      'priority', v_task.priority,
      'autoClose', v_task.auto_close,
      'closed', v_task.closed_at is not null,
      'closedAt', v_task.closed_at,
      'closingNote', v_task.closing_note,
      'overdue', (v_task.due_date is not null
                  and (v_task.due_date + coalesce(v_task.due_time, '23:59:59'::time)) < now()
                  and v_task.closed_at is null),
      'daysLeft', case when v_task.due_date is null then null
                       else (v_task.due_date - current_date) end,
      'doneUnits', (select count(*) from smartgov.task_assignments ta
                     where ta.task_id = v_task.id and ta.status = 'done'),
      'totalUnits', (select count(*) from smartgov.task_assignments ta where ta.task_id = v_task.id)
    ),
    'canClose', v_usg,
    'isUsg', v_usg,
    'myUnitIds', to_jsonb(v_units),
    -- The reference files USG attached to the assignment itself.
    'postFiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'storagePath', f.storage_path,
        'originalName', f.original_name,
        'mimeType', f.mime_type,
        'sizeBytes', f.size_bytes,
        'createdAt', f.created_at
      ) order by f.created_at)
        from smartgov.task_post_files f
       where f.task_id = p_task_id
    ), '[]'::jsonb),
    -- Every unit's progress, but only the ones the caller may see.
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unitId', ta.unit_id,
        'unitName', (select gu.name from public.governance_units gu where gu.id = ta.unit_id),
        'status', ta.status,
        'note', ta.note,
        'updatedAt', ta.updated_at,
        'submittedAt', ta.submitted_at,
        'decisionAt', ta.decision_at,
        'decisionNote', ta.decision_note,
        'mine', (ta.unit_id = any (v_units))
      ) order by (select gu.name from public.governance_units gu where gu.id = ta.unit_id))
        from smartgov.task_assignments ta
       where ta.task_id = p_task_id
         and (v_usg or ta.unit_id = any (v_units))
    ), '[]'::jsonb),
    'requirements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rq.id,
        'position', rq.position,
        'label', rq.label,
        'instructions', rq.instructions,
        'acceptedTypes', rq.accepted_types,
        'required', rq.required,
        'sampleFile', rq.sample_file,
        -- The caller's own unit's answer, when there is one.
        'myAnswer', (
          select jsonb_build_object(
            'reviewStatus', s.review_status,
            'reviewNote', s.review_note,
            'reviewedAt', s.reviewed_at,
            'linkUrl', s.link_url,
            'storagePath', s.storage_path,
            'originalName', s.original_name,
            'mimeType', s.mime_type,
            'sizeBytes', s.size_bytes,
            'respondedAt', s.responded_at
          )
            from smartgov.task_requirement_submissions s
           where s.requirement_id = rq.id and s.unit_id = any (v_units)
           limit 1
        ),
        -- The office's summary across units, hidden from units.
        'verdicts', case when v_usg then coalesce((
          select jsonb_agg(jsonb_build_object(
            'unitId', s.unit_id,
            'unitName', (select gu.name from public.governance_units gu where gu.id = s.unit_id),
            'reviewStatus', s.review_status,
            'reviewNote', s.review_note,
            'linkUrl', s.link_url,
            'storagePath', s.storage_path,
            'originalName', s.original_name,
            'respondedAt', s.responded_at
          ) order by (select gu.name from public.governance_units gu where gu.id = s.unit_id))
            from smartgov.task_requirement_submissions s
           where s.requirement_id = rq.id
        ), '[]'::jsonb) else '[]'::jsonb end
      ) order by rq.position, rq.created_at)
        from smartgov.task_requirements rq
       where rq.task_id = p_task_id
    ), '[]'::jsonb)
  );
end;
$function$;

-- One-time repair: this upload was made from the post form before the task
-- existed, so it was never linked. It is the reference image for `title test`.
insert into smartgov.task_post_files
  (task_id, storage_path, original_name, mime_type, size_bytes, uploaded_by, created_at)
select 'fed3a0ae-2f02-439d-abdc-a9fd02825192'::uuid,
       du.storage_path, du.original_name, du.mime_type, du.size_bytes, du.uploaded_by, du.created_at
  from smartgov.document_uploads du
 where du.storage_path = 'd25f0c06-d3e3-4856-85e3-22a3c84fbf6d/proposals/sub-1795895707250/v1/sub-1795895707250/supporting_docs/iv of spades.jpg'
   and du.confirmed_at is not null
   and not exists (
     select 1 from smartgov.task_post_files f
      where f.task_id = 'fed3a0ae-2f02-439d-abdc-a9fd02825192'::uuid
        and f.storage_path = du.storage_path
   );
