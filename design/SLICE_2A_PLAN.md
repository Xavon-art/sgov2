# SLICE 2A PLAN — Task lifecycle core

## Status model
Already implemented: migrations 004600-004800, src/lib/status.ts, StatusBadge. No new status migration needed for 2A. Use unified vocabulary pending, draft, under_review, returned, approved, rejected, overdue; late is a separate flag.

## Existing tables (live schema)
- smartgov.tasks
- smartgov.task_requirements
- smartgov.task_assignments
- smartgov.task_requirement_submissions
- smartgov.task_requirement_answer_versions
- smartgov.task_requirement_reviews
- smartgov.task_extensions
- smartgov.task_messages, smartgov.task_message_reactions
- smartgov.notifications
- smartgov.audit_log
- public.governance_units, public.organizations, smartgov.accounts

## Existing RPCs (live schema)
- public.create_task(p_session_token, p_title, p_details, p_due_date, p_priority, p_unit_ids)
- public.create_task_v2(p_session_token, p_title, p_details, p_due_date, p_due_time, p_due_timezone, p_priority, p_auto_close, p_unit_ids, p_requirements)
- public.list_tasks(p_session_token)
- public.list_my_tasks(p_session_token, p_status)
- public.task_detail(p_session_token, p_task_id)
- public.update_task_status(p_session_token, p_task_id, p_unit_id, p_status, p_note)
- public.close_task(p_session_token, p_task_id, p_note)
- public.submit_requirement_answer(p_session_token, p_requirement_id, p_unit_id, p_link_url, p_storage_path, p_original_name, p_mime_type, p_size_bytes)
- public.review_requirement_answer(p_session_token, p_requirement_id, p_unit_id, p_verdict, p_note)
- public.request_task_extension(p_session_token, p_task_id, p_unit_id, p_days, p_reason)
- public.decide_task_extension(p_session_token, p_extension_id, p_decision, p_note)
- public.list_task_extensions(p_session_token, p_task_id)
- public.list_task_thread(p_session_token, p_task_id)
- public.post_task_message(p_session_token, p_task_id, p_body, p_unit_id, p_reply_to)
- public.task_assignment_responses(p_session_token, p_task_id)
- public.update_assignment_status(p_session_token, p_task_id, p_unit_id, p_status, p_note)
- public.list_audit_log(p_session_token, p_limit)
- public.log_audit(p_session_token, p_action, p_target_type, p_target_id, p_detail)
- public.list_notifications(p_session_token, p_limit)
- public.create_notification(p_session_token, p_account_id, p_kind, p_title, p_body, p_link)
- public.mark_notification_read, public.mark_all_notifications_read, public.delete_notification
- public.claim_task_requirement_upload, public.get_task_requirement_file, public.get_task_assignment_file

## Missing / NEW RPCs needed for 2A
- public.list_review_queue: not present in live schema (migration 004900 not applied). Create NEW.
- public.submit_for_review(p_session_token, p_task_id, p_unit_id): NEW. Allowed only when all required requirements have file/link. Sets task_assignments.status = under_review, submitted_at, late flag; notifies USG; writes audit_log.
- public.withdraw_submission(p_session_token, p_task_id, p_unit_id, p_reason): NEW. Only while under_review and not opened by USG.
- public.mark_task_opened_by_usg(p_session_token, p_task_id, p_unit_id): NEW. Sets opened_by_usg_at on first USG open.
- public.send_task_decision(p_session_token, p_task_id, p_unit_id, p_overall_remark): NEW. Computes item result (all approved = approved; any returned = returned; any rejected = rejected), updates assignment status, notifies LSG with remark, writes audit_log.
- public.create_task_draft(...same fields as create_task_v2...): NEW if draft save is required before publish. Existing create_task_v2 publishes immediately.
- public.publish_task(p_session_token, p_task_id): NEW. Publishes a draft task to assigned units and notifies them.
- public.discard_task(p_session_token, p_task_id): NEW. Deletes a draft task owned by the caller.
- public.list_unit_tasks(p_session_token, p_status, p_due_from, p_due_to, p_overdue, p_search): NEW. Filtered LSG task list; or reuse list_my_tasks if acceptable.
- Optional public.resubmit is not needed; resubmission uses submit_for_review again.

## New migration
- 20260102000000_task_lifecycle_core.sql
  - Add columns to smartgov.task_assignments: submitted_at, opened_by_usg_at, late, withdrawn_at, withdrawn_reason, submitted_by.
  - Create the NEW RPCs above as SECURITY DEFINER with SET search_path.
  - Create public.list_review_queue if still missing.
  - Grant execute to anon, authenticated, service_role as appropriate.
  - Do not edit old migrations.

## Status model
- Already implemented. No new status migration. Use existing status vocabulary and LEGACY_TO_STATUS mapping.

## Unit isolation
- LSG RPCs must derive unit from session/account and reject cross-unit access.
- Add scripts/test_task_isolation.py (RPC-level) using two LSG accounts and proving read/write isolation.

## UI routes
- /usg/tasks/new
- /lsg/tasks
- /lsg/tasks/[id]
- /usg/review
- /usg/review/[id]

## Notifications
- Task assigned -> LSG.
- Submitted for review -> USG.
- Decision returned/rejected/approved -> LSG with remark.
- Extension request/decision -> respective party.

## Quality
- Playwright end-to-end lifecycle plus isolation test.
- Typecheck, lint, build.
- Search for mock data and placeholder buttons.
- Append to CHANGELOG_SYSTEM_REDESIGN.txt.

## Still needs decision
- Whether draft tasks should be stored as task_assignments.status = draft or a separate task-level draft state.
- Whether list_unit_tasks is needed or list_my_tasks is sufficient.
- Whether review remarks should be stored per requirement only or also as an overall task remark.

Then print "PLAN_WRITTEN".
