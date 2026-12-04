-- Itemized liquidation expenses.
--
-- A USG liquidation request is an assignment: the council cannot edit the
-- title, instructions, or due date. Its job is to list what the money was
-- spent on (one row per expense) and attach the receipts. Turning the report
-- in makes the itemized total the report amount, and approving it deducts
-- that total from the council's allocation.

alter table smartgov.budget_liquidations
  add column if not exists council_note text not null default '';

create table if not exists smartgov.budget_liquidation_items (
  id uuid primary key default gen_random_uuid(),
  liquidation_id uuid not null references smartgov.budget_liquidations (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  position integer not null default 0,
  label text not null check (length(btrim(label)) between 1 and 160),
  quantity numeric(12,2) not null default 1 check (quantity > 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  subtotal numeric(16,2) generated always as (round(quantity * unit_cost, 2)) stored,
  created_at timestamptz not null default now()
);

create index if not exists budget_liquidation_items_liquidation_idx
  on smartgov.budget_liquidation_items (liquidation_id, position);

revoke all on smartgov.budget_liquidation_items from public, anon, authenticated;

create or replace function smartgov.budget_liquidation_items_total(p_liquidation_id uuid)
returns numeric
language sql stable
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select coalesce(sum(i.subtotal), 0)
    from smartgov.budget_liquidation_items i
   where i.liquidation_id = p_liquidation_id;
$$;

revoke all on function smartgov.budget_liquidation_items_total(uuid) from public;

-- The council replaces the item list while the report is still assigned.
-- Saving items keeps `budget_liquidations.amount` in sync with the total so
-- both sides see the same number before the report is turned in.
create or replace function smartgov.set_budget_liquidation_items(
  p_session_token text,
  p_liquidation_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_item jsonb;
  v_position integer := 0;
  v_label text;
  v_qty numeric;
  v_cost numeric;
  v_total numeric := 0;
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
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if jsonb_array_length(p_items) > 100 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  -- Validate the whole list before touching the saved rows, so a bad row
  -- cannot leave the council with a half-replaced list.
  for v_item in select elem from jsonb_array_elements(p_items) as t(elem) loop
    if jsonb_typeof(v_item) <> 'object' then
      return jsonb_build_object('ok', false, 'reason', 'invalid_request');
    end if;
    v_label := btrim(coalesce(v_item->>'label', ''));
    if length(v_label) < 1 or length(v_label) > 160 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_items');
    end if;
    begin
      v_qty := coalesce((v_item->>'quantity')::numeric, 1);
      v_cost := coalesce((v_item->>'unitCost')::numeric, 0);
    exception when others then
      return jsonb_build_object('ok', false, 'reason', 'invalid_items');
    end;
    if v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_items');
    end if;
  end loop;

  delete from smartgov.budget_liquidation_items where liquidation_id = v_row.id;

  for v_item in select elem from jsonb_array_elements(p_items) as t(elem) loop
    v_label := btrim(coalesce(v_item->>'label', ''));
    v_qty := coalesce((v_item->>'quantity')::numeric, 1);
    v_cost := coalesce((v_item->>'unitCost')::numeric, 0);
    insert into smartgov.budget_liquidation_items
      (liquidation_id, organization_id, position, label, quantity, unit_cost)
    values
      (v_row.id, v_account.organization_id, v_position, v_label, v_qty, v_cost);
    v_total := v_total + round(v_qty * v_cost, 2);
    v_position := v_position + 1;
  end loop;

  update smartgov.budget_liquidations
     set amount = v_total
   where id = v_row.id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.items_saved', 'budget_liquidation', v_row.id,
    jsonb_build_object('unitId', v_row.unit_id, 'items', v_position, 'total', v_total));

  return jsonb_build_object('ok', true, 'itemsTotal', v_total, 'items', v_position);
end;
$$;

revoke all on function smartgov.set_budget_liquidation_items(text, uuid, jsonb) from public;

-- Listing: USG sees every report; a council sees only its own reports, never
-- another council's approved reports.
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
        'councilNote', l.council_note,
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
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id,
            'position', i.position,
            'label', i.label,
            'quantity', i.quantity,
            'unitCost', i.unit_cost,
            'subtotal', i.subtotal
          ) order by i.position, i.created_at)
            from smartgov.budget_liquidation_items i
           where i.liquidation_id = l.id
        ), '[]'::jsonb),
        'itemsTotal', smartgov.budget_liquidation_items_total(l.id),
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
         )
    ), '[]'::jsonb)
  );
end;
$$;

-- Turning in requires receipts and at least one item. The itemized total
-- becomes the report amount, which is what approval deducts from the pool.
-- USG's instructions (`note`) are never overwritten; the council's message is
-- stored in `council_note` instead.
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
  v_items integer;
  v_total numeric;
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

  select count(*), smartgov.budget_liquidation_items_total(v_row.id)
    into v_items, v_total
    from smartgov.budget_liquidation_items i
   where i.liquidation_id = v_row.id;
  if v_items = 0 or v_total <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'items_required');
  end if;

  if v_is_usg_unit then
    update smartgov.budget_liquidations
       set status = 'approved',
           amount = v_total,
           council_note = v_note,
           submitted_at = now(),
           decided_at = now(),
           decision_remark = 'Auto-approved by the USG office.',
           auto_approved = true
     where id = v_row.id;
    perform smartgov.budget_audit(v_account, 'budget_liquidation.submitted', 'budget_liquidation', v_row.id,
      jsonb_build_object('unitId', v_row.unit_id, 'files', v_files, 'items', v_items, 'total', v_total, 'selfFiled', true));
    perform smartgov.budget_audit(v_account, 'budget_liquidation.decided', 'budget_liquidation', v_row.id,
      jsonb_build_object('decision', 'approved', 'remark', 'Auto-approved by the USG office.', 'unitId', v_row.unit_id));
    return jsonb_build_object('ok', true, 'status', 'approved', 'autoApproved', true, 'itemsTotal', v_total);
  end if;

  update smartgov.budget_liquidations
     set status = 'under_review',
         amount = v_total,
         council_note = v_note,
         submitted_at = now(),
         decision_remark = ''
   where id = v_row.id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.submitted', 'budget_liquidation', v_row.id,
    jsonb_build_object('unitId', v_row.unit_id, 'files', v_files, 'items', v_items, 'total', v_total));

  insert into smartgov.notifications (account_id, organization_id, kind, title, body, link)
  select a.id, v_account.organization_id, 'liquidation_submitted', 'Liquidation submitted',
         v_row.title || ' is ready for review.', '/app/budget'
    from smartgov.accounts a
   where a.organization_id = v_account.organization_id
     and a.status = 'active'
     and smartgov.is_usg(a.id, a.organization_id);

  return jsonb_build_object('ok', true, 'status', 'under_review', 'itemsTotal', v_total);
end;
$$;

-- Approve or deny. Approving re-reads the itemized total so the deducted
-- amount always matches the council's expense list.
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
  v_total numeric;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_decision = 'denied' then v_decision := 'rejected'; end if;
  if v_decision not in ('approved', 'returned', 'rejected') then return jsonb_build_object('ok', false, 'reason', 'invalid_request'); end if;
  if v_decision in ('returned', 'rejected') and length(v_remark) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'remark_required');
  end if;

  select l.* into v_row from smartgov.budget_liquidations l
   where l.id = p_liquidation_id and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_row.status <> 'under_review' then return jsonb_build_object('ok', false, 'reason', 'invalid_status'); end if;

  v_total := smartgov.budget_liquidation_items_total(v_row.id);
  if v_decision = 'approved' and (v_total is null or v_total <= 0) then
    return jsonb_build_object('ok', false, 'reason', 'items_required');
  end if;

  update smartgov.budget_liquidations
     set status = v_decision,
         amount = case when v_decision = 'approved' then v_total else amount end,
         decision_remark = v_remark,
         decided_at = now()
   where id = v_row.id;

  perform smartgov.budget_audit(v_account, 'budget_liquidation.decided', 'budget_liquidation', v_row.id,
    jsonb_build_object('decision', v_decision, 'remark', v_remark, 'unitId', v_row.unit_id, 'total', v_total));

  perform smartgov.budget_notify_unit(v_account.organization_id, v_row.unit_id, 'liquidation_decided',
    'Liquidation ' || v_decision, v_row.title || coalesce(' — ' || nullif(v_remark, ''), ''), '/app/budget');

  return jsonb_build_object('ok', true, 'status', v_decision, 'itemsTotal', v_total);
end;
$$;

-- Public wrappers (callRpc targets the public schema).
create or replace function public.set_budget_liquidation_items(
  p_session_token text, p_liquidation_id uuid, p_items jsonb)
returns jsonb language sql security definer
as $$ select smartgov.set_budget_liquidation_items($1, $2, $3); $$;

create or replace function public.budget_liquidation_items_total(p_liquidation_id uuid)
returns numeric language sql security definer
as $$ select smartgov.budget_liquidation_items_total($1); $$;

-- Realtime: a liquidation change must reach every account in the council that
-- owns it (unit accounts and roster members), plus the USG side. Other
-- councils are never signalled.
create or replace function smartgov.sgov_broadcast_budget_unit_signal(
  p_organization_id uuid,
  p_unit_id uuid,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  r record;
begin
  perform smartgov.sgov_broadcast_budget_signal(p_organization_id, p_kind);

  for r in
    select a.id
      from smartgov.accounts a
     where a.organization_id = p_organization_id
       and a.status = 'active'
       and coalesce(a.is_unit_account, false)
       and a.unit_id = p_unit_id
    union
    select r.account_id as id
      from smartgov.roster r
      join smartgov.unit_memberships m on m.roster_id = r.id and m.end_date is null
      join smartgov.accounts a on a.id = r.account_id
     where r.organization_id = p_organization_id
       and m.unit_id = p_unit_id
       and a.status = 'active'
  loop
    begin
      perform public.sgov_broadcast_signal(r.id, p_kind);
    exception when others then
      null;
    end;
  end loop;
end;
$$;

create or replace function smartgov.trg_budget_liquidation_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  perform smartgov.sgov_broadcast_budget_unit_signal(
    COALESCE(NEW.organization_id, OLD.organization_id),
    COALESCE(NEW.unit_id, OLD.unit_id),
    'budget'
  );
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_budget_liquidation_signal on smartgov.budget_liquidations;
create trigger trg_budget_liquidation_signal
after insert or update or delete on smartgov.budget_liquidations
for each row execute function smartgov.trg_budget_liquidation_signal();

notify pgrst, 'reload schema';
