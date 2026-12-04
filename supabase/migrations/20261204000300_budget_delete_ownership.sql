-- Who may delete a liquidation report.
--
-- Mirrors the Requirements feed: USG can delete the assignment it gave, and a
-- council can delete a report it filed itself. A council must not be able to
-- erase a USG assignment, because that would silently drop the requirement.
-- Anything already turned in or approved stays on the record.

create or replace function smartgov.delete_budget_liquidation(
  p_session_token text,
  p_liquidation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_row smartgov.budget_liquidations%rowtype;
  v_is_usg boolean;
  v_is_filer boolean;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;

  select l.* into v_row
    from smartgov.budget_liquidations l
   where l.id = p_liquidation_id
     and l.organization_id = v_account.organization_id;
  if v_row.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  v_is_usg := smartgov.budget_is_usg(v_account);
  v_is_filer := v_row.requested_by = v_account.id;

  if v_row.status in ('requested', 'returned') then
    if not (v_is_usg or v_is_filer) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  elsif v_row.status = 'rejected' then
    -- A denied report can be cleaned up by USG; the council keeps its copy.
    if not v_is_usg then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  else
    return jsonb_build_object('ok', false, 'reason', 'cannot_delete');
  end if;

  -- Items and files cascade from the report; uploaded documents are keyed by
  -- the report id inside their storage path, so remove those rows explicitly.
  delete from smartgov.document_uploads du
   where du.organization_id = v_account.organization_id
     and du.storage_path like '%' || v_row.id::text || '%';
  delete from smartgov.audit_log
   where target_type = 'budget_liquidation' and target_id = v_row.id;
  delete from smartgov.budget_liquidations where id = v_row.id;

  return jsonb_build_object('ok', true, 'id', v_row.id);
end;
$$;

revoke all on function smartgov.delete_budget_liquidation(text, uuid) from public;

-- Listing gains `requestedByMe` so the UI only offers Delete for a report the
-- signed-in council filed itself, never for a USG assignment.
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
        'requestedByMe', (l.requested_by = v_account.id),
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

revoke all on function smartgov.list_budget_liquidations(text, uuid) from public;

notify pgrst, 'reload schema';
