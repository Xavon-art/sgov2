# SmartGov Data Map

Current surviving API routes: `/api/auth/*`, `/api/invites/*`, `/api/locations`, `/api/notifications/*`, `/api/organization`, `/api/cron/tick`, `/api/dev/outbox`. All feature APIs were removed in the dashboard reset and must be rebuilt.

## Screen -> API -> RPC -> table matrix

| Screen | Proposed API | Existing/New RPC family | Primary tables |
|---|---|---|---|
| U1 USG Overview | `/api/usg/overview` | notifications, tasks, budgets, org units | smartgov.tasks, smartgov.submissions, smartgov.budget_requests, smartgov.budget_items, smartgov.notifications, public.organizations, public.governance_units |
| U2 USG Review Queue | `/api/usg/review-queue`, `/api/usg/extensions` | review queue, tasks | smartgov.submissions, smartgov.tasks, smartgov.task_assignments, smartgov.notifications |
| U3 USG Item Detail Review | `/api/usg/review/[id]`, `/api/files/[id]` | review proposal, documents | smartgov.proposals, smartgov.proposal_versions, smartgov.item_submissions, smartgov.reviews, smartgov.document_uploads |
| U4 Create Task | `/api/usg/tasks`, `/api/usg/tasks/drafts` | tasks, requirements | smartgov.tasks, smartgov.task_requirements, smartgov.task_assignments, public.governance_units |
| U5 USG Request & Mandate Overview | `/api/usg/tasks/overview`, `/api/usg/petitions` | tasks, personal requests, budgets | smartgov.tasks, smartgov.submissions, smartgov.personal_requests, smartgov.budget_requests |
| U6 USG Budget | `/api/usg/budget`, `/api/usg/budget/requests`, `/api/usg/budget/allocations` | budgets | smartgov.budget_requests, smartgov.budget_items, smartgov.budgets? (verify), public.governance_units |
| U7 USG Events & Reports | `/api/usg/events`, `/api/usg/events/[id]`, `/api/usg/accomplishment-reports` | events, accomplishment reports | smartgov.events, smartgov.event_files, smartgov.accomplishment_reports, smartgov.accomplishment_report_files |
| U8 USG Government Structure | `/api/usg/structure`, `/api/usg/units`, `/api/usg/appointments` | unit chart, roster, structure | public.governance_units, smartgov.org_positions, smartgov.unit_positions, smartgov.roster, smartgov.unit_memberships, smartgov.gov_structures |
| U9 USG Settings | `/api/usg/settings` | organization, profile, locations | public.organizations, smartgov.org_profile? (verify), smartgov.locations |
| L1 LSG Overview | `/api/lsg/overview` | tasks, budgets, notifications | smartgov.tasks, smartgov.submissions, smartgov.notifications, smartgov.budget_requests |
| L2 LSG Task Detail & Submission | `/api/lsg/tasks/[id]`, `/api/lsg/tasks/[id]/submit`, `/api/lsg/tasks/[id]/withdraw`, `/api/files/*` | tasks, requirements, messaging | smartgov.tasks, smartgov.task_requirements, smartgov.task_requirement_submissions, smartgov.document_uploads, smartgov.messages |
| L3 LSG Request List | `/api/lsg/requests`, `/api/lsg/petitions` | tasks, personal requests | smartgov.tasks, smartgov.personal_requests, smartgov.task_assignments |
| L4 LSG Budget | `/api/lsg/budget`, `/api/lsg/budget/requests`, `/api/lsg/budget/spending` | budgets | smartgov.budget_requests, smartgov.budget_items, smartgov.budget_files? (verify) |
| L5 LSG Events & Reports | `/api/lsg/events`, `/api/lsg/events/[id]/reports` | events, accomplishment reports | smartgov.events, smartgov.accomplishment_reports, smartgov.accomplishment_report_files |
| L6 LSG Government Structure | `/api/lsg/structure`, `/api/lsg/roster`, `/api/lsg/appointments` | unit chart, roster, structure | smartgov.roster, smartgov.unit_memberships, smartgov.gov_structures |
| L7 LSG Documents & Bills | `/api/lsg/documents`, `/api/lsg/resolutions` | documents, resolutions | smartgov.document_catalog, smartgov.resolutions, smartgov.gov_structures |
| L8 LSG Inbox | `/api/lsg/inbox`, `/api/lsg/messages`, `/api/lsg/messages/[id]/reply` | messaging, notifications | smartgov.conversations, smartgov.messages, smartgov.notifications |
| L9 LSG Forms | `/api/lsg/forms`, `/api/lsg/forms/[id]`, `/api/lsg/forms/[id]/responses` | feedback forms, surveys | smartgov.feedback_forms, smartgov.feedback_questions, smartgov.feedback_responses, smartgov.surveys |
| L10 LSG Settings | `/api/lsg/settings` | org profile, locations, notifications | public.organizations, smartgov.org_profile? (verify), smartgov.locations |

## Migration families already present
- Auth/identity/units: `000000`–`001800`
- LSG requirements/submissions: `002000`, `002150`–`002180`
- Permissions: `002200`
- Budget requests: `002300`
- Task assignments: `002400`
- Feed/calendar: `002500`
- Documents/verification: `002600`, `002700`
- Unified dashboard: `002800`
- Government structure: `002900`–`003030`, `003310`–`003330`, `003370`, `003490`, `004450`, `004500`
- Officer deactivation/scheduling: `003040`, `003080`
- Proposal review: `003050`
- Surveys: `003060`, `003190`, `003390`
- Personal requests: `003070`, `003450`
- Org profile: `003090`, `003270`, `003360`
- Events: `003100`, `003160`–`003165`, `003220`, `003290`, `003460`
- Federated dashboard foundation: `003100`–`003104`
- Messaging: `003110`, `003120`, `003700`–`004000`
- Notifications/audit/outbox: `003130`–`003150`, `004200`, `004300`, `005100`, `005110`
- Dashboard layout/widgets: `003191`, `003194`
- Authorization fixes: `003192`
- Tour progress: `003193`
- Resolutions: `003200`, `003400`
- Document catalog/search: `003210`
- Event budget link: `003220`
- Unified calendar: `003230`
- Monitoring: `003240`
- Accomplishment reports: `003250`, `003500`
- Feedback: `003260`, `003300`, `003340`, `003420`
- Officer profile fields: `003270`
- Final review fixes: `003280`
- Event assignments/report files: `003290`
- Feedback forms: `003300`
- Structure chart layout/holders: `003310`–`003330`, `003370`, `003490`
- Feedback status transition: `003340`
- AI assistance: `003350`
- My identity: `003360`
- Task assignment responses: `003380`
- Survey notification side link: `003390`
- LSG budget dashboard/propagation/workspace: `003410`, `003430`, `003470`, `003440`
- Public feedback home/verification: `003420`
- Personal request decision states: `003450`
- Event report requirements: `003460`
- Unified submission catalog: `003480`
- Structure photo persistence: `003490`
- Accomplishment report requirements fix: `003500`
- Dual governance/unit accounts: `003600`
- Unit location: `003700`
- Message notifications: `003800`
- Message sender/recipient details: `003900`, `004000`
- Database realtime: `004100`
- Notification lifecycle/delete: `004200`, `004300`
- Structure realtime/hardening: `004400`, `004500`
- Unified status model: `004600`–`004800`
- Deadline duration: `004850`
- Review queue: `004900`
- Budget model/RPCs/compat/files/timeline: `005000`–`005030`
- Notification flow links: `005100`
- Phase 10 data isolation: `005110`
- Operational reset: `999999`

## Verified live schema: settings fields
- `public.organizations` contains: accent, university_name, campus_name, college, seal_name, theme, logo_url, theme_mode, logo_data, customised_at, customised_by.
- `smartgov.accounts` contains: display_name, full_name, campus_department, program, position, unit_id, campus_name, university_name.
- `public.locations` and `smartgov.org_profile`/`profiles` tables are not present in the live schema.
- Location data currently lives on `governance_units` (address, location_code) and account/organization fields.
- No dedicated system settings table is confirmed; verify before creating one.

## Verified key RPCs by screen (live schema)
- U1/U11/L8 notifications: `public.list_notifications`, `public.unread_notification_count`, `public.mark_notification_read`, `public.mark_all_notifications_read`, `public.delete_notification`.
- U1/U6/L4/U5 budgets: `public.budget_summary`, `public.list_budgets`, `public.review_budget`, `public.submit_budget`, `public.set_budget_actual_spent`, `public.lsg_budget_dashboard`.
- U1/U8/U11/L6 units/people: `public.unit_chart`, `public.list_umbrella`, `public.list_roster`, `public.list_structure_roster`, `public.assign_officer`, `public.release_officer`, `public.toggle_unit_position`, `public.add_position`, `public.add_unit`, `public.add_unit_with_location`.
- U2/U3 tasks/review: `public.create_task_v2`, `public.list_tasks`, `public.list_my_tasks`, `public.task_detail`, `public.update_task_status`, `public.close_task`, `public.request_task_extension`, `public.decide_task_extension`, `public.submit_requirement_answer`, `public.review_requirement_answer`, `public.list_review_queue`, `public.list_item_timeline`.
- U4 create task: `public.create_task_v2`.
- U7/L5 events: `public.list_events`, `public.create_event_v2`, `public.decide_event`, `public.cancel_event`, `public.claim_event`, `public.list_event_assignees`, `public.set_event_assignees`.
- U7/L5 accomplishment reports: `public.submit_accomplishment_report_v2`, `public.review_accomplishment_report`, `public.list_accomplishment_reports`, `public.get_accomplishment_report`, `public.get_accomplishment_file`.
- U8/L6 structure: `public.get_structure`, `public.save_structure_draft_v2`, `public.submit_structure`, `public.review_structure`, `public.list_structure_queue`, `public.list_structure_templates`, `public.import_structure_template`.
- L7 documents/resolutions: `public.search_documents`, `public.get_document`, `public.verify_submission`, `public.approve_document`, `public.get_item_file`, `public.get_requirement_file`, `public.create_resolution_v2`, `public.review_resolution`, `public.list_resolutions`, `public.get_resolution`, `public.get_resolution_file`.
- L8/L11 messaging: `public.list_conversations`, `public.list_messages`, `public.send_message`, `public.unsend_message`, `public.mark_conversation_read`, `public.post_task_message`, `public.list_task_thread`, `public.delete_task_message`, `public.react_to_message`.
- L3 personal requests: `public.file_personal_request`, `public.list_personal_requests`, `public.get_personal_request`, `public.decide_personal_request`, `public.resubmit_personal_request`.
- U9/L10 settings/profile: `public.update_org_profile`, `public.update_my_identity`, `public.update_my_profile`, `public.update_officer_profile`, `public.update_customisation`, `public.my_profile`, `public.welcome_context`.
- Invites: `public.list_invites`, `public.create_invite`, `public.resend_invite`, `public.revoke_invite`, `public.accept_invite`, `public.verify_otp`.
- Auth: `public.login_account`, `public.resolve_account`, `public.delete_session`.

## New/missing work likely needed
1. Recreate API routes for all feature screens (currently only auth/invites/locations/notifications/organization survive).
2. Recreate UI components for all screens (currently only AppShell, context, nav, placeholder, auth, create, landing).
3. Verify exact RPC names and parameters before coding; many migrations exist but API wrappers were deleted.
4. New migrations only if schema gaps appear:
   - U9/L10 institutional settings/config (if not already in org_profile/locations).
   - L9 forms/templates if feedback/survey tables are insufficient.
   - L7 document/bill workflow if resolutions tables need bill-specific states.
   - U5 demurrage/freeze actions if not already represented.
   - L10 key management/audit if not already represented.
5. Budget isolation verification: ensure LSG endpoints are unit-scoped and USG endpoints aggregate only at USG role.

Order of migration work should follow `BUILD_ORDER.md`.
