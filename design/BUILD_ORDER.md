# SmartGov Build Order

0. Foundation (present)
- Screens: auth, create organization, invites, locations, notifications, landing.
- Routes: /login, /create/*, /invite/*, /activate/*, /notifications.
- Backend: auth RPCs, invites, organization, locations, notifications.
- Dependencies: none.

1. Status model + shared lifecycle
- Screens: shared StatusBadge and lifecycle wiring.
- Routes: none new.
- Backend: status helper, migration for unified status vocabulary if needed; reuse 004600-004800.
- Dependencies: 0.

2A. Task lifecycle core
- Screens: U4 Create Task, L11 LSG Task List, L2 Task detail + Submit for Review, U2 Review Queue, U3 Review detail.
- Routes: /usg/tasks/new, /lsg/tasks, /lsg/tasks/[id], /usg/review, /usg/review/[id].
- Backend: create_task_v2, list_tasks, list_my_tasks, task_detail, submit_requirement_answer, update_task_status, list_review_queue, review_requirement_answer, notifications.
- Dependencies: 1.

2B. Deadlines
- Screens: countdown/reminder/overdue/extension UI across U2, U3, L2, L11.
- Routes: same as 2A.
- Backend: deadline fields, reminders, request_task_extension, decide_task_extension, auto-close, review SLA.
- Dependencies: 2A.

3. Budget isolation (SECURITY-SENSITIVE)
- Screens: U6 USG Budget, L4 LSG Budget.
- Routes: /usg/budget, /lsg/budget.
- Backend: budget_summary, list_budgets, submit_budget, review_budget, set_budget_actual_spent, lsg_budget_dashboard.
- Dependencies: 1, 2A.
- Security: LSG endpoints must be unit-scoped in SQL/RPC; cross-unit access tests required.

4. Requests & Letters
- Screens: U5, L3.
- Routes: /usg/requests, /lsg/requests.
- Backend: personal requests RPCs, resolutions if included.
- Dependencies: 1, 2A.

5. Events and accomplishment reports
- Screens: U7, L5.
- Routes: /usg/events, /lsg/events.
- Backend: events, event assignees, accomplishment reports, files.
- Dependencies: 1, 2A.

6. Government structure and People and Units
- Screens: U8 Government structure, U10 USG People and Units, L6 Government structure.
- Routes: /usg/structure, /usg/people, /lsg/structure.
- Backend: unit_chart, get_structure, save_structure_draft_v2, submit_structure, review_structure, roster, invites, officer deactivation.
- Dependencies: 0, 1.

7. Documents and Inbox
- Screens: U12 USG Documents, L7 Documents, U11 USG Inbox, L8 Inbox.
- Routes: /usg/documents, /lsg/documents, /usg/inbox, /lsg/inbox.
- Backend: documents, resolutions, conversations, messages, notifications.
- Dependencies: 1, 2A, 6.

8. Settings
- Screens: U9, L10.
- Routes: /usg/settings, /lsg/settings.
- Backend: update_org_profile, update_my_identity, update_my_profile, update_officer_profile, update_customisation, my_profile, welcome_context.
- Dependencies: 0, 6.
- Note: use verified organizations/accounts columns only; no new config table unless verified missing.

9. Overviews
- Screens: U1, L1.
- Routes: /usg, /lsg.
- Backend: aggregate endpoints composed from prior slices.
- Dependencies: 2A, 2B, 3, 4, 5, 6, 7, 8.

10. Forms, surveys, public intake (DEFERRED LAST)
- Screens: L9 and any USG forms.
- Routes: /lsg/forms and public intake routes.
- Backend: feedback forms, surveys, public endpoints.
- Dependencies: all prior slices.
- Security checklist: rate limiting, OTP, spam protection, no exposure of unit data, read-only public responses, audit logging.
