-- Spend is now driven by approved liquidations instead of manual expense logs.
-- Councils can file their own liquidation; USG can request a report from a
-- council and can also file its own, which auto-approves on submit.

create or replace function smartgov.budget_liquidated_total(
  p_period_id uuid,
  p_unit_id uuid default null
)
returns numeric
language sql stable
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select coalesce(sum(l.amount), 0)
    from smartgov.budget_liquidations l
   where l.period_id = p_period_id
     and l.status = 'approved'
     and (p_unit_id is null or l.unit_id = p_unit_id);
$$;

-- Organization-level period summary.
create or replace function smartgov.list_budget_periods(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  return jsonb_build_object(
    'ok', true,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', bp.id,
        'label', bp.label,
        'startsOn', bp.starts_on,
        'endsOn', bp.ends_on,
        'status', bp.status,
        'isDefault', bp.id = smartgov.budget_default_period_id(v_account.organization_id),
        'totalAmount', bp.total_amount,
        'allocatedTotal', coalesce((
          select sum(ba.allocated_amount) from smartgov.budget_allocations ba where ba.period_id = bp.id
        ), 0),
        'committedTotal', coalesce((
          select sum(smartgov.budget_committed(bp.id, gu.id, null))
            from public.governance_units gu
           where gu.organization_id = bp.organization_id
        ), 0),
        'spentTotal', smartgov.budget_liquidated_total(bp.id, null),
        'requestCount', (
          select count(*) from smartgov.budget_requests b
           where b.period_id = bp.id and b.status <> 'rejected'
        ),
        'daysLeft', greatest(0, bp.ends_on - current_date)
      ) order by bp.starts_on desc)
        from smartgov.budget_periods bp
       where bp.organization_id = v_account.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

-- Unit-level summary used by the council budget page.
create or replace function smartgov.get_unit_budget_overview(
  p_session_token text,
  p_unit_id uuid,
  p_period_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_unit uuid;
  v_period uuid;
  v_allocated numeric;
  v_requested numeric;
  v_approved numeric;
  v_spent numeric;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  if p_unit_id is not null then
    if not (p_unit_id = any (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id))) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    v_unit := p_unit_id;
  else
    select u into v_unit from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u order by u limit 1;
  end if;
  if v_unit is null then return jsonb_build_object('ok', false, 'reason', 'no_unit'); end if;
  if not exists (select 1 from public.governance_units gu where gu.id = v_unit and gu.organization_id = v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  v_period := coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id));
  if not exists (select 1 from smartgov.budget_periods bp where bp.id = v_period and bp.organization_id = v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  v_allocated := coalesce((select ba.allocated_amount from smartgov.budget_allocations ba where ba.period_id = v_period and ba.unit_id = v_unit), 0);
  select coalesce(sum(b.requested_total), 0), coalesce(sum(coalesce(b.approved_total, 0)), 0)
    into v_requested, v_approved
    from smartgov.budget_requests b
   where b.period_id = v_period and b.unit_id = v_unit and b.status <> 'rejected';
  v_spent := smartgov.budget_liquidated_total(v_period, v_unit);

  return jsonb_build_object(
    'ok', true,
    'unitId', v_unit,
    'periodId', v_period,
    'allocated', v_allocated,
    'requested', v_requested,
    'approved', v_approved,
    'spent', v_spent,
    'committed', smartgov.budget_committed(v_period, v_unit, null),
    'remainingAllocation', greatest(0, v_allocated - smartgov.budget_committed(v_period, v_unit, null)),
    'remainingApproved', greatest(0, v_approved - v_spent),
    'requestCount', (select count(*) from smartgov.budget_requests b where b.period_id = v_period and b.unit_id = v_unit and b.status <> 'rejected')
  );
end;
$$;

-- Council dashboard fallback summary.
create or replace function smartgov.lsg_budget_dashboard(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account   smartgov.accounts%rowtype;
  v_units     uuid[];
  v_period    uuid;
  v_period_row smartgov.budget_periods%rowtype;
  v_allocated numeric := 0;
  v_approved  numeric := 0;
  v_spent     numeric := 0;
  v_committed numeric := 0;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;

  select coalesce(array_agg(u), '{}'::uuid[]) into v_units from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u;
  v_period := smartgov.budget_default_period_id(v_account.organization_id);
  select bp.* into v_period_row from smartgov.budget_periods bp where bp.id = v_period;

  select coalesce(sum(coalesce(ba.allocated_amount, 0)), 0) into v_allocated
    from unnest(v_units) u(unit_id)
    left join smartgov.budget_allocations ba on ba.period_id = v_period and ba.unit_id = u.unit_id;

  select coalesce(sum(coalesce(b.approved_total, 0)), 0) into v_approved
    from smartgov.budget_requests b
   where b.period_id = v_period and b.unit_id = any (v_units) and b.status = 'approved';

  select coalesce(sum(smartgov.budget_liquidated_total(v_period, u.unit_id)), 0) into v_spent
    from unnest(v_units) u(unit_id);

  select coalesce(sum(smartgov.budget_committed(v_period, u.unit_id, null)), 0) into v_committed
    from unnest(v_units) u(unit_id);

  return jsonb_build_object(
    'ok', true,
    'totalSpent', v_spent,
    'allocated', v_allocated,
    'approved', v_approved,
    'committed', v_committed,
    'remaining', greatest(0, v_allocated - v_committed),
    'remainingApproved', greatest(0, v_approved - v_spent),
    'requestCount', (
      select count(*) from smartgov.budget_requests b
       where b.period_id = v_period and b.unit_id = any (v_units) and b.status <> 'rejected'
    ),
    'approvedCount', (
      select count(*) from smartgov.budget_requests b
       where b.period_id = v_period and b.unit_id = any (v_units) and b.status = 'approved'
    ),
    'period', case when v_period_row.id is null then null else jsonb_build_object(
      'id', v_period_row.id,
      'label', v_period_row.label,
      'startsOn', v_period_row.starts_on,
      'endsOn', v_period_row.ends_on,
      'status', v_period_row.status,
      'totalAmount', v_period_row.total_amount,
      'daysLeft', greatest(0, v_period_row.ends_on - current_date)
    ) end,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label', bp.label,
        'startsOn', bp.starts_on,
        'endsOn', bp.ends_on,
        'requested', (select coalesce(sum(b.requested_total), 0) from smartgov.budget_requests b where b.period_id = bp.id and b.unit_id = any (v_units) and b.status <> 'rejected'),
        'approved', (select coalesce(sum(coalesce(b.approved_total, 0)), 0) from smartgov.budget_requests b where b.period_id = bp.id and b.unit_id = any (v_units) and b.status = 'approved'),
        'spent', smartgov.budget_liquidated_total(bp.id, null)
      ) order by bp.starts_on desc)
        from smartgov.budget_periods bp
       where bp.organization_id = v_account.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

-- Let list responses mark which reports the caller owns, so the UI can show
-- "submit" on a self-filed report and review controls only on council reports.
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
        'isOwn', (
          (v_is_usg and gu.unit_type::text = 'usg')
          or (not v_is_usg and l.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id)))
        ),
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

-- A council (or the USG office itself) files its own liquidation. Reports start
-- as requested; files are attached, then submit moves them forward.
create or replace function smartgov.create_self_budget_liquidation(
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
  v_period uuid;
  v_unit uuid;
  v_id uuid;
  v_is_usg boolean;
  v_title text := btrim(coalesce(p_title, ''));
  v_note text := btrim(coalesce(p_note, ''));
  v_amount numeric := coalesce(p_amount, 0);
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if length(v_title) < 4 or length(v_title) > 160 then return jsonb_build_object('ok', false, 'reason', 'invalid_title'); end if;
  if v_amount < 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;

  v_period := coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id));
  if not exists (select 1 from smartgov.budget_periods bp
                  where bp.id = v_period and bp.organization_id = v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  v_is_usg := smartgov.budget_is_usg(v_account);
  if p_unit_id is not null then
    if v_is_usg then
      select gu.id into v_unit from public.governance_units gu
       where gu.id = p_unit_id and gu.organization_id = v_account.organization_id
         and gu.unit_type::text = 'usg';
    else
      select u into v_unit from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u
       where u = p_unit_id;
    end if;
    if v_unit is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  elsif v_is_usg then
    select gu.id into v_unit from public.governance_units gu
     where gu.organization_id = v_account.organization_id and gu.unit_type::text = 'usg'
     order by gu.created_at limit 1;
  else
    select u into v_unit from smartgov.lsg_unit_ids(v_account.id, v_account.organization_id) u order by u limit 1;
  end if;
  if v_unit is null then return jsonb_build_object('ok', false, 'reason', 'no_unit'); end if;

  insert into smartgov.budget_liquidations
    (organization_id, period_id, unit_id, requested_by, title, note, amount, status,
     decision_remark, due_on, auto_approved, submitted_at, decided_at)
  values
    (v_account.organization_id, v_period, v_unit, v_account.id, v_title, v_note, v_amount, 'requested',
     '', p_due_on, false, null, null)
  returning id into v_id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.created', 'budget_liquidation', v_id,
    jsonb_build_object('unitId', v_unit, 'periodId', v_period, 'amount', v_amount, 'selfFiled', true));

  if not v_is_usg then
    perform smartgov.budget_notify_unit(v_account.organization_id, v_unit, 'liquidation_requested',
      'Liquidation filed', v_title || ' needs your supporting files.', '/app/budget');
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'requested');
end;
$$;

-- A USG request to a council no longer auto-approves USG's own filing; that
-- path now uses create_self_budget_liquidation above.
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

  insert into smartgov.budget_liquidations
    (organization_id, period_id, unit_id, requested_by, title, note, amount, status,
     decision_remark, due_on, auto_approved, submitted_at, decided_at)
  values
    (v_account.organization_id, v_period.id, v_unit.id, v_account.id, v_title, v_note, v_amount, 'requested',
     '', p_due_on, false, null, null)
  returning id into v_id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.created', 'budget_liquidation', v_id,
    jsonb_build_object('unitId', v_unit.id, 'periodId', v_period.id, 'amount', v_amount, 'autoApproved', false));

  perform smartgov.budget_notify_unit(v_account.organization_id, v_unit.id, 'liquidation_requested',
    'Liquidation requested', v_title || ' needs your supporting files.', '/app/budget');

  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'requested');
end;
$$;

-- Submitting USG's own liquidation approves it immediately; council filings
-- still go to USG for review. Either way at least one file is required.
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
  v_is_owner boolean := false;
  v_is_usg_unit boolean := false;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select l.* into v_row from smartgov.budget_liquidations l
   where l.id = p_liquidation_id and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_is_owner := v_row.unit_id in (select smartgov.lsg_unit_ids(v_account.id, v_account.organization_id));
  if not v_is_owner and smartgov.budget_is_usg(v_account) then
    select gu.unit_type::text = 'usg' into v_is_usg_unit
      from public.governance_units gu
     where gu.id = v_row.unit_id and gu.organization_id = v_account.organization_id;
    v_is_owner := coalesce(v_is_usg_unit, false);
  end if;
  if not v_is_owner then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_row.status not in ('requested', 'returned') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_status');
  end if;

  select count(*) into v_files from smartgov.budget_liquidation_files f where f.liquidation_id = v_row.id;
  if v_files = 0 then return jsonb_build_object('ok', false, 'reason', 'files_required'); end if;

  if v_is_usg_unit then
    update smartgov.budget_liquidations
       set status = 'approved',
           note = case when v_note = '' then note else v_note end,
           submitted_at = now(),
           decided_at = now(),
           decision_remark = 'Auto-approved by the USG office.',
           auto_approved = true
     where id = v_row.id;
    perform smartgov.budget_audit(v_account, 'budget_liquidation.submitted', 'budget_liquidation', v_row.id,
      jsonb_build_object('unitId', v_row.unit_id, 'files', v_files, 'selfFiled', true));
    perform smartgov.budget_audit(v_account, 'budget_liquidation.decided', 'budget_liquidation', v_row.id,
      jsonb_build_object('decision', 'approved', 'remark', 'Auto-approved by the USG office.', 'unitId', v_row.unit_id));
    return jsonb_build_object('ok', true, 'status', 'approved', 'autoApproved', true);
  end if;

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

create or replace function public.create_self_budget_liquidation(
  p_session_token text, p_period_id uuid, p_unit_id uuid, p_title text,
  p_note text, p_amount numeric, p_due_on date)
returns jsonb language sql security definer
as $$ select smartgov.create_self_budget_liquidation($1, $2, $3, $4, $5, $6, $7); $$;

notify pgrst, 'reload schema';
