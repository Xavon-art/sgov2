-- Budget liquidations: USG asks a council to liquidate; the council uploads
-- supporting files and submits; USG decides. USG's own liquidation is
-- auto-approved so it appears for transparency without a review step.

create table if not exists smartgov.budget_liquidations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  period_id uuid not null references smartgov.budget_periods (id) on delete cascade,
  unit_id uuid not null references public.governance_units (id) on delete cascade,
  requested_by uuid references smartgov.accounts (id) on delete set null,
  title text not null check (length(btrim(title)) between 1 and 160),
  note text not null default '',
  amount numeric(14,2) not null default 0 check (amount >= 0),
  status text not null default 'requested'
    check (status in ('requested', 'under_review', 'returned', 'approved', 'rejected')),
  decision_remark text not null default '',
  due_on date,
  auto_approved boolean not null default false,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz
);

create table if not exists smartgov.budget_liquidation_files (
  id uuid primary key default gen_random_uuid(),
  liquidation_id uuid not null references smartgov.budget_liquidations (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  storage_path text not null,
  original_name text not null check (length(original_name) between 1 and 200),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  uploaded_by uuid references smartgov.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (liquidation_id, storage_path)
);

create index if not exists budget_liquidations_period_idx
  on smartgov.budget_liquidations (organization_id, period_id, created_at desc);
create index if not exists budget_liquidations_unit_idx
  on smartgov.budget_liquidations (unit_id, created_at desc);
create index if not exists budget_liquidation_files_liquidation_idx
  on smartgov.budget_liquidation_files (liquidation_id, created_at);

revoke all on smartgov.budget_liquidations from public, anon, authenticated;
revoke all on smartgov.budget_liquidation_files from public, anon, authenticated;

create or replace function smartgov.list_budget_liquidations(
  p_session_token text,
  p_period_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period uuid;
  v_is_usg boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  v_period := coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id));
  if not exists (select 1 from smartgov.budget_periods bp
                  where bp.id = v_period and bp.organization_id = v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_is_usg := smartgov.budget_is_usg(v_account);

  return jsonb_build_object(
    'ok', true,
    'periodId', v_period,
    'isUsg', v_is_usg,
    'liquidations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'unitId', l.unit_id,
        'unitName', gu.name,
        'unitType', gu.unit_type::text,
        'campusName', parent.name,
        'periodLabel', bp.label,
        'title', l.title,
        'note', l.note,
        'amount', l.amount,
        'status', l.status,
        'decisionRemark', l.decision_remark,
        'dueOn', l.due_on,
        'autoApproved', l.auto_approved,
        'createdAt', l.created_at,
        'submittedAt', l.submitted_at,
        'decidedAt', l.decided_at,
        'files', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', f.id,
            'storagePath', f.storage_path,
            'name', f.original_name,
            'mimeType', f.mime_type,
            'sizeBytes', f.size_bytes,
            'createdAt', f.created_at
          ) order by f.created_at)
            from smartgov.budget_liquidation_files f
           where f.liquidation_id = l.id
        ), '[]'::jsonb)
      ) order by l.created_at desc)
        from smartgov.budget_liquidations l
        join public.governance_units gu on gu.id = l.unit_id
        left join public.governance_units parent on parent.id = gu.parent_id
        join smartgov.budget_periods bp on bp.id = l.period_id
       where l.organization_id = v_account.organization_id
         and l.period_id = v_period
         and (
           v_is_usg
           or l.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id))
           or l.status = 'approved'
         )
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function smartgov.create_budget_liquidation(
  p_session_token text,
  p_period_id uuid,
  p_unit_id uuid,
  p_title text,
  p_note text,
  p_amount numeric,
  p_due_on date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_unit public.governance_units%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_note text := btrim(coalesce(p_note, ''));
  v_amount numeric := coalesce(p_amount, 0);
  v_status text;
  v_auto boolean;
  v_id uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if length(v_title) < 4 or length(v_title) > 160 then return jsonb_build_object('ok', false, 'reason', 'invalid_title'); end if;
  if v_amount < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id))
     and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select gu.* into v_unit from public.governance_units gu
   where gu.id = p_unit_id and gu.organization_id = v_account.organization_id;
  if v_unit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_auto := v_unit.unit_type::text = 'usg';
  v_status := case when v_auto then 'approved' else 'requested' end;

  insert into smartgov.budget_liquidations
    (organization_id, period_id, unit_id, requested_by, title, note, amount, status,
     decision_remark, due_on, auto_approved, submitted_at, decided_at)
  values
    (v_account.organization_id, v_period.id, v_unit.id, v_account.id, v_title, v_note, v_amount, v_status,
     case when v_auto then 'Auto-approved by the USG office.' else '' end, p_due_on, v_auto,
     case when v_auto then now() else null end,
     case when v_auto then now() else null end)
  returning id into v_id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.created', 'budget_liquidation', v_id,
    jsonb_build_object('unitId', v_unit.id, 'periodId', v_period.id, 'amount', v_amount, 'autoApproved', v_auto));

  if not v_auto then
    perform smartgov.budget_notify_unit(v_account.organization_id, v_unit.id, 'liquidation_requested',
      'Liquidation requested', v_title || ' needs your supporting files.', '/app/budget');
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'status', v_status);
end;
$$;

create or replace function smartgov.submit_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_files integer;
  v_note text := btrim(coalesce(p_note, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select l.* into v_row from smartgov.budget_liquidations l
   where l.id = p_liquidation_id and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id))) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_row.status not in ('requested', 'returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_status');
  end if;

  select count(*) into v_files from smartgov.budget_liquidation_files f where f.liquidation_id = v_row.id;
  if v_files = 0 then return jsonb_build_object('ok', false, 'reason', 'files_required'); end if;

  update smartgov.budget_liquidations
     set status = 'under_review',
         note = case when v_note = '' then note else v_note end,
         submitted_at = now(),
         decision_remark = ''
   where id = v_row.id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.submitted', 'budget_liquidation', v_row.id,
    jsonb_build_object('unitId', v_row.unit_id, 'files', v_files));

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'liquidation_submitted', 'Liquidation submitted',
         v_row.title || ' is ready for review.', '/app/budget'
    from smartgov.accounts a
   where a.organization_id = v_account.organization_id
     and a.status = 'active'
     and smartgov.is_usg(a.id, a.organization_id);

  return jsonb_build_object('ok', true, 'status', 'under_review');
end;
$$;

create or replace function smartgov.decide_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid,
  p_decision text,
  p_remark text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_remark text := btrim(coalesce(p_remark, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_decision not in ('approved', 'returned', 'rejected') then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  if v_decision in ('returned', 'rejected') and length(v_remark) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'remark_required');
  end if;

  select l.* into v_row from smartgov.budget_liquidations l
   where l.id = p_liquidation_id and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_row.status <> 'under_review' then return jsonb_build_object('ok', false, 'reason', 'invalid_status'); end if;

  update smartgov.budget_liquidations
     set status = v_decision, decision_remark = v_remark, decided_at = now()
   where id = v_row.id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.decided', 'budget_liquidation', v_row.id,
    jsonb_build_object('decision', v_decision, 'remark', v_remark, 'unitId', v_row.unit_id));

  perform smartgov.budget_notify_unit(v_account.organization_id, v_row.unit_id, 'liquidation_decided',
    'Liquidation ' || v_decision, v_row.title || coalesce(' — ' || nullif(v_remark, ''), ''), '/app/budget');

  return jsonb_build_object('ok', true, 'status', v_decision);
end;
$$;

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
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function smartgov.delete_budget_liquidation_file(
  p_session_token text,
  p_file_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_file smartgov.budget_liquidation_files%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  select f.* into v_file from smartgov.budget_liquidation_files f
   where f.id = p_file_id and f.organization_id = v_account.organization_id;
  if v_file.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select l.* into v_row from smartgov.budget_liquidations l where l.id = v_file.liquidation_id;
  if not (smartgov.budget_is_usg(v_account)
          or v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id))) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_row.status not in ('requested', 'returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_status');
  end if;
  delete from smartgov.budget_liquidation_files where id = v_file.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function smartgov.list_budget_liquidations(text, uuid) from public;
revoke all on function smartgov.create_budget_liquidation(text, uuid, uuid, text, text, numeric, date) from public;
revoke all on function smartgov.submit_budget_liquidation(text, uuid, text) from public;
revoke all on function smartgov.decide_budget_liquidation(text, uuid, text, text) from public;
revoke all on function smartgov.add_budget_liquidation_file(text, uuid, text, text, text, bigint) from public;
revoke all on function smartgov.delete_budget_liquidation_file(text, uuid) from public;

notify pgrst, 'reload schema';
