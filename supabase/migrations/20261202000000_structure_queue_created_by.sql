-- Expose the structure author id in the queue payload.
--
-- The portal needs `createdBy` to tell an LSG officer whether a row belongs to
-- them (edit/resubmit, delete, tracker ownership). `gov_structure_json` already
-- exposes the submitter's display name, but not the stable account id. The
-- queue is the source for the overview page, so add it here.
create or replace function smartgov.gov_structure_json(p_s smartgov.gov_structures)
returns jsonb
language sql stable
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select jsonb_build_object(
    'id', p_s.id,
    'unitId', p_s.unit_id,
    'authorKind', p_s.author_kind,
    'createdBy', p_s.created_by,
    'status', p_s.status,
    'revision', p_s.revision,
    'templateKey', p_s.template_key,
    'termLabel', p_s.term_label,
    'startsOn', p_s.starts_on,
    'endsOn', p_s.ends_on,
    'document', smartgov.gov_mark_existing_photos(
                   p_s.organization_id,
                   smartgov.gov_strip_photos(
                     smartgov.gov_document_upgrade(p_s.document))),
    'note', p_s.note,
    'submittedBy', (select a.display_name from smartgov.accounts a where a.id = p_s.submitted_by),
    'submittedAt', p_s.submitted_at,
    'decidedBy',   (select a.display_name from smartgov.accounts a where a.id = p_s.decided_by),
    'decidedAt',   p_s.decided_at,
    'decisionRemark', p_s.decision_remark,
    'renewsId', p_s.renews_id,
    'renewsTermLabel', (select t.term_label from smartgov.gov_structures t where t.id = p_s.renews_id),
    'createdAt', p_s.created_at,
    'updatedAt', p_s.updated_at
  );
$$;

revoke all on function smartgov.gov_structure_json(smartgov.gov_structures) from public;
