-- Fix false optimistic-lock conflicts on government structure saves.
--
-- save_structure_draft_v2 compares v_struct.updated_at against
-- p_expected_updated_at with `is distinct from`. The API re-reads updated_at
-- through the pg driver, which parses timestamptz into a JS Date and keeps
-- only millisecond precision. The stored column keeps microseconds, so every
-- edit of a row whose updated_at has a non-zero microsecond component was
-- rejected with "This structure was changed somewhere else." even when nobody
-- else had touched it.
--
-- Compare at millisecond precision so an ISO/JS timestamp round-trips cleanly
-- while still catching genuine concurrent edits.

create or replace function smartgov.save_structure_draft_v2(
  p_session_token        text,
  p_unit_id              uuid,
  p_template_key         text,
  p_term_label           text,
  p_starts_on            date,
  p_ends_on              date,
  p_document             jsonb,
  p_note                 text,
  p_expected_updated_at  timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account   smartgov.accounts%rowtype;
  v_access    jsonb;
  v_valid     jsonb;
  v_document  jsonb;
  v_struct    smartgov.gov_structures%rowtype;
  v_root      uuid;
  v_previous  timestamptz;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  v_access := smartgov.gov_unit_access(v_account, p_unit_id);
  if not (v_access->>'canEdit')::boolean then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if not smartgov.consume_rate_limit(
       'structure:save:' || v_account.id::text, 120, interval '5 minutes') then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  if length(btrim(coalesce(p_term_label, ''))) not between 1 and 80
     or p_starts_on is null or p_ends_on is null
     or p_ends_on <= p_starts_on then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  v_document := smartgov.gov_document_upgrade(p_document);
  v_document := smartgov.gov_persist_holder_photos_scoped(v_account, v_document);

  v_valid := smartgov.gov_document_valid(v_document);
  if not (v_valid->>'ok')::boolean then
    return v_valid;
  end if;

  v_root := smartgov.gov_root_unit(v_account.organization_id);

  select * into v_struct
    from smartgov.gov_structures s
   where s.unit_id = p_unit_id
     and s.status in ('draft','submitted','returned')
   for update;

  if v_struct.id is not null then
    if v_struct.status = 'submitted' then
      return jsonb_build_object('ok', false, 'reason', 'awaiting_review');
    end if;

    -- Millisecond comparison: the API transport only preserves milliseconds.
    if p_expected_updated_at is not null
       and date_trunc('milliseconds', v_struct.updated_at)
           is distinct from date_trunc('milliseconds', p_expected_updated_at) then
      return jsonb_build_object(
        'ok', false, 'reason', 'conflict',
        'detail', 'This structure was changed somewhere else.',
        'updatedAt', v_struct.updated_at,
        'status', v_struct.status,
        'revision', v_struct.revision);
    end if;

    v_previous := v_struct.updated_at;

    update smartgov.gov_structures s
       set template_key = coalesce(nullif(btrim(coalesce(p_template_key, '')), ''), s.template_key),
           term_label = btrim(p_term_label),
           starts_on = p_starts_on,
           ends_on = p_ends_on,
           document = v_document,
           note = left(btrim(coalesce(p_note, '')), 1000),
           status = 'draft',
           revision = case
                        when s.status = 'returned'
                          or s.document is distinct from v_document
                          or s.starts_on is distinct from p_starts_on
                          or s.ends_on is distinct from p_ends_on
                          or s.term_label is distinct from btrim(p_term_label)
                        then s.revision + 1
                        else s.revision
                      end,
           updated_at = greatest(now(), coalesce(v_previous, now()) + interval '1 microsecond')
     where s.id = v_struct.id
     returning * into v_struct;
  else
    insert into smartgov.gov_structures (
      organization_id, unit_id, author_kind, created_by, template_key,
      term_label, starts_on, ends_on, status, document, note
    ) values (
      v_account.organization_id, p_unit_id,
      case when p_unit_id = v_root then 'usg' else 'lsg' end,
      v_account.id, nullif(btrim(coalesce(p_template_key, '')), ''),
      btrim(p_term_label), p_starts_on, p_ends_on, 'draft', v_document,
      left(btrim(coalesce(p_note, '')), 1000)
    ) returning * into v_struct;
  end if;

  return jsonb_build_object(
    'ok', true,
    'structureId', v_struct.id,
    'status', v_struct.status,
    'revision', v_struct.revision,
    'authorKind', v_struct.author_kind,
    'updatedAt', v_struct.updated_at
  );
end;
$$;

revoke all on function smartgov.save_structure_draft_v2(text, uuid, text, text, date, date, jsonb, text, timestamptz) from public;
