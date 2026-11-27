# SmartGov Stitch Screen Specification

Source of truth for behavior: system rules in the analysis request. UI source: Stitch project "SmartGov Student Government Platform" (`projects/311252053156696845`), 19 desktop screens. Current codebase state: dashboard UI is an empty shell (USG/LSG placeholders only); feature APIs were removed in the reset. Backend remains primarily as Supabase migrations/RPCs and a small surviving API surface (`/api/auth/*`, `/api/invites/*`, `/api/locations`, `/api/notifications/*`, `/api/organization`, `/api/cron/tick`, `/api/dev/outbox`).

Legend for backend status:
- Existing backend = migration/table/RPC or surviving API route is present.
- Missing backend = needed migration/table/RPC/API route is not present in the current codebase.

---

## Name mapping (Stitch -> product)
| Stitch name | Product name |
|---|---|
| USG Create Mandate: 5-Step Task Builder | Create Task |
| USG Request & Mandate Overview | Requests & Letters / Mandate Overview |
| USG Review Queue | Review Queue |
| USG Item Detail Review | Review Item |
| LSG Request List | Requests & Letters |
| LSG Documents & Bills | Documents |
| USG/LSG Government Structure | Government structure / People and Units |
| LSG Inbox | Inbox |
| USG Inbox (new) | Inbox |

## U1 — USG Overview: What needs your decision
- Role: USG
- Target route: `/usg`
- Purpose: Show the USG executive what needs a decision now and provide shortcuts into review, compliance, budget, and broadcasts.

### UI elements and behavior
- Global search input (`Search files, resolutions, tasks, budget codes (⌘K)`): searches files/resolutions/tasks/budget codes. API/RPC: none currently; needs search endpoint. Validation: none stated. Result: navigate/filter results. Notification: none.
- AY/semester indicator (`AY 2025–2026 • 2nd Sem`): display only. NO FUNCTIONALITY beyond display; likely sourced from organization context.
- Notification bell: opens notifications. API: `/api/notifications`. Result: list/unread count.
- Contrast toggle: toggles theme. NO FUNCTIONALITY beyond client preference.
- Profile (Hon. Patricia Ramos): display identity. Link to settings likely.
- Sidebar nav items: Overview (active), Review Queue, Inbox (3), Events & Reports, Gov Structure, Documents & Bills, Budget & Ledgers, People & Units, System Settings. Each navigates to its screen. Inbox badge count from notifications.
- `Open Review Queue (12)`: opens USG review queue. Route: `/usg/review`. Validation: none. Result: list submissions.
- `View compliant vs missing units →`: opens compliance detail for the Annual Financial Report task. Route: likely `/usg/requests` or task detail. NEEDS DECISION.
- `Review pending unit →`: opens the pending unit’s submission. Route: `/usg/review/[id]`.
- `Dispatch notice →`: DEFERRED (not in scope).
- `Contact Officer`: opens Inbox new conversation with the LSG officer.
- `Formal Reminder`: sends a notification to units with PENDING/OVERDUE items.
- `Issue Memo`: DEFERRED (not in scope).
- `Open Master University Budget Ledger`: opens USG budget screen. Route: `/usg/budget`.
- `Create New Task / Requirement`: opens create task wizard. Route: `/usg/tasks/new`.
- `Publish University Resolution`: opens resolution/document creation. Route: likely `/usg/documents` or create resolution. NEEDS DECISION.
- `Broadcast Announcement to All LSGs`: broadcasts announcement. API/RPC: none currently; needs announcement endpoint.

### Status variants shown
- Critical queue badge, SLA warning, due in 2 days, due today, overdue 1 day, late submissions permitted, on-track/non-compliant labels, budget percentages.

### Data needed
- Submission counts by status; SLA timers; compliance progress per task/unit; non-compliant watchlist; university fund totals and allocations; roster count.

### Existing backend vs missing
- Existing: migrations for submissions/tasks (002000, 002300, 002400, 003050, 003110–003117, 004900), notifications (003130, 004200, 005100), budgets (002300, 005000–005030), org units (000600–001500), documents/resolutions (002600, 003200). Surviving API: `/api/notifications`, `/api/organization`.
- Missing: API routes for overview aggregates, compliance pulse, non-compliance watchlist, treasury summary, dispatch/broadcast; UI components.

---

## U2 — USG Review Queue: Submissions Awaiting Decision
- Role: USG
- Target route: `/usg/review`
- Purpose: Triage and review LSG submissions awaiting USG decision.

### UI elements and behavior
- `Export Audit Ledger (CSV)`: exports queue. API/RPC: none currently; needs export endpoint.
- `Batch Review Actions`: DEFERRED (not in scope).
- Tabs: `Submissions Chamber (12)`, `Extension Requests (3)`, `Archived Decisions (142)`: switch queue view.
- Filters: campus select, college select, type select, sort select, search input, quick pills `Overdue / Late Submissions (4)`, `Financials > ₱100k`, `Pending Chamber Sign-off`.
- `Review Item →`: opens item detail. Route: `/usg/review/[id]`.
- Pagination controls: next/previous pages.
- `Grant` / `Decline` on extension requests: approves/declines extension. API/RPC: needs extension decision endpoint. Result: status/timeline update, notification to LSG.
- `Open Archival Ledger Explorer →`: opens archived decisions. Route: likely `/usg/review?tab=archived` or `/usg/documents`.
- Review drawer: `Return for Revision`, `Cancel`, `Endorse & Gazet`. API/RPC: needs review decision endpoint. Validation: remark required for return. Result: item status Returned/Approved; notification to LSG; audit log.

### States
- Late, on-time, SLA critical, paginated, empty not shown.

### Data needed
- Submission queue rows, unit, mandate, submission date, SLA target, attachments, value, extension motions, archived decisions.

### Existing backend vs missing
- Existing: submissions/tasks and review flow (002000, 003050, 004900), extensions likely in task/requirement migrations, notifications (003130).
- Missing: API routes for queue filtering/export/batch review/extension decisions; UI.

---

## U3 — USG Item Detail Review: Engineering Liquidation Report
- Role: USG
- Target route: `/usg/review/[id]`
- Purpose: Adjudicate one submission requirement-by-requirement and issue remarks.

### UI elements and behavior
- `Audit Log & History`: timeline + audit trail. `Share Reviewer Notes`: DEFERRED (not in scope).
- PDF preview controls: zoom, download, fullscreen, edit note: view/download attachment. API/RPC: needs file download endpoint (deleted `/api/files/*`).
- Per-requirement `Approved` / `Return for Revision` actions: adjudicate each requirement. API/RPC: needs review endpoint. Validation: return requires remark. Result: requirement status; item computed result.
- Quick-select defect reasons: select remark reason. Validation: remark required.
- Auditor note textarea (`214/500 chars`): remark text. Validation: required for return/reject; max 500.
- `Cancel`, `Save & Attach Remark`: save remark. API/RPC: needs review endpoint.
- `Reject Submission`: rejects item. API/RPC: needs review endpoint. Result: REJECTED; notification to LSG.
- `Return for Revision`: returns item. Result: RETURNED; notification to LSG.
- `Approve & Seal Gazetting`: approves item. Disabled while any requirement flagged. Result: APPROVED; notification to LSG; audit log.

### States
- Under review, computed result (RETURN WITH REMARKS), disabled seal button, empty none.

### Data needed
- Submission metadata, attachment preview, disbursement voucher rows, requirement statuses, quorum endorsements, audit timeline, budget utilization, confidential thread.

### Existing backend vs missing
- Existing: requirement review (002000, 003050), file downloads (002600, 003116), notifications (003130, 003800).
- Missing: API routes for review decisions, remarks, draft, audit thread, file preview; UI.

---

## U4 — Create Task (5-step task builder)
- Role: USG
- Target route: `/usg/tasks/new`
- Purpose: Build and publish a mandate/task with assigned LSGs, required proof annexes, deadline, grace, and SLA.

### UI elements and behavior
- `Discard Draft`: discards draft. API/RPC: needs draft endpoint. NEEDS DECISION.
- `Load Template` dropdown: DEFERRED (not in scope).
- `Save Mandate Draft`: saves draft. API/RPC: needs draft endpoint.
- Scope tabs: `Targeted by Campus & Unit Type`, `All LSGs (Default En-Masse)`, `Special Task Force Units (3)`: select assignment scope.
- `Select / Deselect Units`: toggle unit assignment.
- `Add Requirement Annex`: adds a requirement card.
- Annex card controls: title input, instructions textarea, move up/down, delete. Formats and seal requirements displayed.
- Deadline date/time inputs, grace period select, chamber audit SLA number, extension threshold select.
- `Previous`, `Save & Exit`, `Preview & Publish Mandate to 12 LSGs`: publish mandate. API/RPC: needs create/publish task endpoint. Validation: title, assigned units, required annexes, deadline. Result: mandate created, notifications to LSGs, audit log.

### States
- Step wizard (step 3 active), template dropdown, auto-saved draft, publish loading/success.

### Data needed
- Mandate title, issuing chamber, scope, assigned units, requirements, deadline/grace/SLA, endorsement quorum, docket forecast.

### Existing backend vs missing
- Existing: tasks and requirements (002300, 002400, 003050, 003110–003117), org units (000600–001500).
- Missing: API routes for mandate creation/publishing/drafts/templates; UI.

---

## U5 — USG Request & Mandate Overview: Per-LSG Breakdown
- Role: USG
- Target route: `/usg/requests`
- Purpose: Track compliance across LSGs for mandates and handle petitions.

### UI elements and behavior
- Filter pills: `All Mandates (8)`, `Needs USG Action (3)`, `100% Cleared (1)`.
- `View Mandate Docket`, `Compliance Matrix (CSV)`, `Batch Notify Non-Compliant`, `Create New Mandate`.
- Search input (pre-filled).
- Table rows with per-LSG compliance and actions: `Review in Queue`, `Urgent Review`, `View Stamped Seal`, `View Auditor Remark`, `Inspect Ruling`, `Send Formal Reminder`. Demurrage and budget freeze are out of scope.
- Petition cards: `Grant Petition`, `Decline`, `Adjudicate Docket`, `Return (Revise)`, `Approve Extension`.
- `Download Official Chamber Gazette (PDF)`.

### States
- Compliance statuses: under review, late, approved/gazetted, returned, rejected, pending filing, overdue.

### Data needed
- Per-LSG mandate compliance, proof counts, SLA, petition records.

### Existing backend vs missing
- Existing: tasks/requirements and notifications (002000, 003050, 003130), petitions likely personal requests (003070, 003450), budgets (005000).
- Missing: API routes for mandate docket, compliance matrix, demurrage/freeze actions, petition decisions; UI.

---

## U6 — USG Budget: University-Wide Fiscal Registry & Unit Allocations
- Role: USG
- Target route: `/usg/budget`
- Purpose: Allocate university funds to LSGs and monitor unit budgets/requests.

### UI elements and behavior
- Academic period select, `Export CSV`, `Allocate Funds`.
- KPI cards: total fund, allocated, reserve, central spending.
- Budget table with 5 units: columns Unit & Campus, Allocated, Requested, Approved, Spent, Remaining, % Used, Flag/Action. `Inspect` per row; overspending row `Freeze/Inspect`.
- Filters: campus, unit type, status, search.
- Request review queue preview: `Approve (Full/Partial)`, `Return`, `Decline`.
- Decline remark modal: `Cancel`, `Confirm Decline`. Validation: remark required.

### States
- On track, low balance, overspending; decline modal; toast.

### Data needed
- University fund, allocations per unit, requests, approvals, spending, remaining.

### Existing backend vs missing
- Existing: budgets (002300, 003410, 003430, 003470, 005000–005030), org units (000600–001500).
- Missing: API routes for budget overview/allocation/requests/decisions/export; UI. Security-sensitive: budget isolation.

---

## U7 — USG Events & Reports: University-Wide Activity & Impact Registry
- Role: USG
- Target route: `/usg/events`
- Purpose: Monitor all LSG events and accomplishment reports university-wide.

### UI elements and behavior
- `Export Impact Ledger (CSV)`, `Create University Event`.
- KPI cards: active events, pending proposals, report compliance, participation.
- Tabs: All Collegiate Events, University-Wide Events, Accomplishment Reports, Impact Analytics.
- Filters: campus, college, event type, status, reset.
- Ledger rows with status; `Approve`, `Return for Revision`, `View Accomplishment Report`.

### States
- Approved, pending budget, completed/gazetted, report overdue.

### Data needed
- Events, proposals, reports, attendance/impact, budget links.

### Existing backend vs missing
- Existing: events (003100, 003160–003165, 003220, 003290, 003460), accomplishment reports (003250, 003500), notifications (003130).
- Missing: API routes for events/reports/approvals; UI.

---

## U8 — Government structure (USG): University Hierarchy & LSG Accreditation
- Role: USG
- Target route: `/usg/structure` (Government structure review)
- Purpose: Manage university hierarchy and accredit LSGs; approve appointments.

### UI elements and behavior
- `Export Registry`. `Charter New Unit` is merged into People and Units > Invites as "Create new unit + invite".
- KPI cards: accredited LSGs, central officers, pending appointments, compliance.
- Tabs: University Hierarchy, 12 Collegiate LSGs, Central Executive Board, Appointment Approvals.
- LSG grid cards with status and roster count.
- Appointment approval actions: `Return`, `Approve & Certify`.

### States
- Certified, pending renewal.

### Data needed
- Org chart, units, rosters, appointments.

### Existing backend vs missing
- Existing: unit hierarchy (000600–001000), org chart (000800), roster/invites (000900–001000), structure (002950–003030, 003310–003330, 003370, 003490, 004450, 004500), locations (003700).
- Missing: API routes for hierarchy/registry/appointments; UI.

---

## U11 — USG Inbox: Official Dispatches, Audit Remarks & Notices
- Role: USG
- Target route: `/usg/inbox`
- Purpose: Read and reply to messages across all LSG accounts; reuse the LSG Inbox component with a recipient picker.

### UI elements and behavior
- Reuses LSG Inbox layout, filters, message list, reader pane, reply, attachment, and open-task link.
- Recipient picker: select any LSG account (from `public.list_org_accounts` / `public.list_officers`) before composing.
- `+ Compose Official Dispatch`, filter tabs, search, reply textarea, `Attach Certified Copy`, `Transmit Reply`, open task link.

### States
- Unread/read, audit notice, gazette update.

### Data needed
- Conversations, messages, notifications, dispatch metadata, LSG account list.

### Existing backend vs missing
- Existing: messaging (003110, 003120, 003700–004000), notifications (003130, 005100), org accounts (003600).
- Missing: USG-scoped inbox API wrapper/UI.

## U10 — USG People and Units: Invites, Rosters & Unit Management
- Role: USG
- Target route: `/usg/people`
- Purpose: Manage people, units, and invites across the university; charter new units via Invites ("Create new unit + invite").

### UI elements and behavior
- Invites list with create/resend/revoke/accept.
- Roster and unit membership management.
- Create new unit + invite flow.

### States
- Pending/accepted/revoked invites.

### Data needed
- Governance units, rosters, memberships, invites.

### Existing backend vs missing
- Existing: unit hierarchy (000600–001000), roster/invites (000900–001000), structure (002950–003030), locations (003700).
- Missing: API routes for people/units/invites UI.

---

## U9 — USG Settings: University Governance & System Configurations
- Role: USG
- Target route: `/usg/settings`
- Purpose: Configure compliance thresholds, SLAs, demurrage, gazetting, roles.

### UI elements and behavior
- `Revert to Stat. Baseline`, `Save Chamber Configurations` (toast).
- Telemetry strip: charter codex, SLA rule, crypto gazette, unit sync.
- Tabs: Statutory Compliance & SLAs, Chamber Quorum & Voting Rules, Fiscal Limits & Demurrage Fees, Official Gazette & Archival, Global Roles & Permissions.
- Inputs: SLA hours, grace period, extension lodgement, demurrage %, toggles.
- Root authority card, AY rollover, dispatch log.

### States
- Toggles on/off, toast.

### Data needed
- System config, charter codex, SLA, AY transition, audit dispatch log.
- Verified existing settings fields:
  - `public.organizations`: accent, university_name, campus_name, college, seal_name, theme, logo_url, theme_mode, logo_data, customised_at, customised_by.
  - `smartgov.accounts`: display_name, full_name, campus_department, program, position, unit_id, campus_name, university_name.
  - `smartgov.locations`: table not present in live schema; location fields currently live on `governance_units` (address, location_code) and accounts/organizations.
  - No separate `org_profile` or `profiles` table exists.
- Missing/uncertain: dedicated system settings/config table for SLA, demurrage, gazetting, roles; verify before creating.

### Existing backend vs missing
- Existing: organization/profile (003090, 003270, 003360), locations (003700); notifications (003130).
- Missing: API routes for system settings/config; UI. Many settings are institutional config not yet modeled (NEEDS DECISION).

---

## U12 — USG Documents: University Resolutions & Legislative Archive
- Role: USG
- Target route: `/usg/documents`
- Purpose: Browse and manage university-wide documents and resolutions.

### UI elements and behavior
- Document list, search, filters, preview/download.

### States
- Gazetted, draft, archived.

### Data needed
- Documents, resolutions, document catalog.

### Existing backend vs missing
- Existing: documents (002600, 002700, 003210, 003400), resolutions (003200).
- Missing: API routes for USG documents; UI.

---

## L1 — LSG Overview: What you must do next
- Role: LSG
- Target route: `/lsg`
- Purpose: Show the LSG officer its own tasks, deadlines, recent decisions, budget, and quick actions.

### UI elements and behavior
- Task status counters: Awaiting submission, Under Review, Returned, Approved, Overdue.
- Hero mandate card with `Open task & attach requirements`.
- Department obligations tabs: All / Tasks / Documents / Budget.
- Task rows with statuses and actions: `Fix & Submit`, `View submission`, `Continue draft`, `Open`, `Download stamped copy`.
- Recent USG decisions feed.
- Budget summary with `Open detailed budget ledger`.
- Quick actions: `File a Request or Letter`, `Submit Event Accomplishment`, `Open LSG Executive Inbox`.
- Signatory quorum display.

### States
- Returned banner, late notice, due timers.

### Data needed
- Tasks assigned to unit, statuses, deadlines, recent decisions, budget summary, signatory quorum.

### Existing backend vs missing
- Existing: tasks/requirements (002000, 002300, 002400, 003050, 003110–003117), budgets (003410, 003430, 003470, 005000–005030), notifications (003130).
- Missing: API routes for LSG overview aggregates; UI.

---

## L11 — LSG Task List: Assigned Tasks & Status
- Role: LSG
- Target route: `/lsg/tasks`
- Purpose: List tasks assigned to the LSG with status and quick actions.

### UI elements and behavior
- Task rows with status; open task detail; filters by status/deadline.

### States
- Awaiting submission, under review, returned, approved, overdue.

### Data needed
- Assigned tasks, statuses, deadlines.

### Existing backend vs missing
- Existing: tasks/requirements (002000, 002300, 002400, 003050, 003110–003117).
- Missing: API routes for LSG task list; UI.

---

## L2 — LSG Task Detail & Submission: Midterm Liquidation Report
- Role: LSG
- Target route: `/lsg/tasks/[id]`
- Purpose: View mandate instructions, attach proofs, chat with auditor, submit/withdraw.

### UI elements and behavior
- State simulator: Step 2 Working Draft / Returned (Revision) / Locked (Under Review).
- Returned banner with remark and `Fix & Resubmit for Review`.
- Under review banner with `Withdraw Submission (Reason Required)`.
- Stepper: instructions -> attach requirements -> verification -> submit.
- Required submissions list with view/delete/upload/link controls.
- Submission checklist.
- Audit lifecycle timeline.
- Signatory quorum.
- Audit inquiry thread with send.
- Submit modal: `Cancel & Continue Editing`, `Confirm & Send to Senate`. Validation: all required requirements have file/link before submit; modal confirms.

### States
- Draft, returned, under review, locked; missing item; optional item.

### Data needed
- Task mandate, requirements, attachments, checklist, timeline, signatories, thread.

### Existing backend vs missing
- Existing: tasks/requirements (002000, 002300, 002400, 003050, 003110–003117), file uploads (003116), messaging (003110, 003120, 003700–004000), notifications (003130).
- Missing: API routes for task detail, attachments, checklist, submission, withdrawal, thread; UI.

---

## L3 — LSG Request List: Tasks, Requirements & Petitions
- Role: LSG
- Target route: `/lsg/requests`
- Purpose: List assigned mandates and file petitions.

### UI elements and behavior
- `File a Request or Letter`.
- Tabs: Tasks, Requirements, Requests & Letters.
- Filters: search, status, deadline, overdue toggle.
- Request rows with progress and status; `Open`, `View`.
- Petition preview form: subject, purpose select, needed-on date, cover letter, document upload; `Save as Draft`, `Submit Petition`.

### States
- Overdue highlight, progress bars.

### Data needed
- Assigned tasks, requirements, petitions.

### Existing backend vs missing
- Existing: tasks/requirements (002000, 002300, 002400), personal requests (003070, 003450), file uploads (003116).
- Missing: API routes for LSG request list/petitions; UI.

---

## L4 — LSG Budget: College of Engineering Fiscal Ledger
- Role: LSG
- Target route: `/lsg/budget`
- Purpose: Manage unit budget, requests, and record spending.

### UI elements and behavior
- Academic period select, `New Budget Request`.
- KPI cards: allocated, requested, approved, spent, remaining.
- Advisory banner.
- Budget requests ledger table.
- 4-step new request wizard.
- Record spending form with validation and receipt upload; `Record Expenditure`.

### States
- Under review, approved, returned; amount validation; upload label update.

### Data needed
- Unit allocation, requests, approvals, spending, receipts.

### Existing backend vs missing
- Existing: budgets (002300, 003410, 003430, 003470, 005000–005030), file uploads (003116).
- Missing: API routes for unit budget/requests/spending; UI. Security-sensitive: unit isolation.

---

## L5 — LSG Events & Reports: Collegiate Activities & Accomplishment Tracking
- Role: LSG
- Target route: `/lsg/events`
- Purpose: Propose events, track reports, submit accomplishment reports.

### UI elements and behavior
- `Propose New Event`.
- KPI cards: upcoming, pending proposals, reports due, reach.
- Tabs: calendar/list, accomplishment reports, attendance/impact.
- Filters: search, status, term.
- Event cards and report records.
- Quick submission panel: attendance, budget, narrative, photo/receipt upload, submit.

### States
- Approved, report due, completed/gazetted, draft.

### Data needed
- Events, proposals, reports, attendance, impact.

### Existing backend vs missing
- Existing: events (003100, 003160–003165, 003220, 003290, 003460), accomplishment reports (003250, 003500), file uploads.
- Missing: API routes for events/reports; UI.

---

## L6 — Government structure (LSG): Council Roster & Hierarchy
- Role: LSG
- Target route: `/lsg/structure` (own unit org chart)
- Purpose: Manage council officers, committees, signatory authority.
- Note: LSG has no people management.

### UI elements and behavior
- `+ Appoint / Update Officer`.
- KPI cards: active officers, executive seats, committee chairs, signatory quorum.
- Tabs: org chart, roster, committees, signatory authority.
- Appoint modal: name, position, issue appointment.
- Renew button for pending secretary general.

### States
- Certified, pending renewal.

### Data needed
- Unit roster, positions, committees, signatory quorum.

### Existing backend vs missing
- Existing: unit hierarchy (000600–001000), roster/invites (000900–001000), structure (002950–003030, 003310–003330, 003370, 003490, 004450, 004500), officer deactivation (003040, 003080).
- Missing: API routes for roster/appointments/renewal; UI.

---

## L7 — LSG Documents & Bills: Resolutions, Statutes & Legislative Archive
- Role: LSG
- Target route: `/lsg/documents`
- Purpose: Draft, track, and view council resolutions/bills.

### UI elements and behavior
- `+ Draft Resolution / Bill`.
- KPI cards: gazetted resolutions, active bills, templates, pending signatories.
- Tabs: resolutions, bills, statutes, templates.
- Filters: search, type, status, AY.
- Document list and preview card with download/view gazette.

### States
- Gazetted, second reading, approved.

### Data needed
- Documents, resolutions, bills, templates, signatories.

### Existing backend vs missing
- Existing: documents (002600, 002700, 003210, 003400), resolutions (003200), document catalog (003210).
- Missing: API routes for documents/bills; UI.

---

## L8 — LSG Inbox: Official Dispatches, Audit Remarks & Notices
- Role: LSG
- Target route: `/lsg/inbox`
- Purpose: Read USG dispatches and reply to audit remarks.

### UI elements and behavior
- `+ Compose Official Dispatch`.
- Filter tabs: All, Unread, Audit Notices, Gazette Updates.
- Search.
- Message list with unread/read and type.
- Reader pane with reply textarea, `Attach Certified Copy`, `Transmit Reply`.
- Open task link.

### States
- Unread/read, audit notice, gazette update.

### Data needed
- Messages, notifications, dispatch metadata.

### Existing backend vs missing
- Existing: messaging (003110, 003120, 003700–004000), notifications (003130, 005100).
- Missing: API routes for inbox/thread/reply; UI. Note: notifications are alerts, inbox is chat; avoid conflating.

---

## L9 — LSG Forms: Standardized Templates & Student Intake Portals
- Role: LSG
- Target route: `/lsg/forms`
- Purpose: Access forms/templates and manage student intake.
- Status: Deferred to last slice per product decision; requires security checklist before implementation.

### UI elements and behavior
- `Browse USG Library`, `+ Create Custom Form`.
- Stats: active forms, responses, templates, pending reviews.
- Tabs: council forms, USG templates, responses, archived.
- Search.
- Form cards with preview.
- Live preview pane with open/copy share link.

### States
- Active, high volume, due.

### Data needed
- Forms, templates, responses, attachments.

### Existing backend vs missing
- Existing: feedback forms (003300, 003340), surveys (003060, 003190, 003390), documents (002600).
- Missing: API routes for forms/templates/responses; UI. Public feedback/survey surfaces were removed in reset; reintroduction needs decision.

---

## L10 — LSG Settings: Council Configuration & Cryptographic Keys
- Role: LSG
- Target route: `/lsg/settings`
- Purpose: Manage council profile, signatory keys, notification rules, audit logs.

### UI elements and behavior
- `Security Revisions`, `+ Generate Session Key`.
- Stats: signatory quorum, tokens, charter standing, audit encryption, SLA.
- Sections: signatory/key management, profile/charter, dispatch rules, officers/roles, audit logs, hardware keys.
- Key actions: `Inspect Key` only. Key rotation and emergency freeze are out of scope.
- Dispatch alert checkboxes.
- Jurisdiction rules.
- Insignia upload.
- Audit log view is retained only if needed for settings; cryptographic audit trail expansion is out of scope.

### States
- Compliant, active, pending.

### Data needed
- Council profile, signatory keys, notification preferences, audit logs.

### Existing backend vs missing
- Existing: org profile (003090, 003270, 003360), officer profile (003270), notifications (003130), locations (003700).
- Missing: API routes for council settings/keys/audit; UI. Key management is security-sensitive.

---

## Identity and placeholder data rules
- User name, role chip, unit, and campus always come from the session. No hardcoded identities.
- All sample names, counts, totals, and dates in Stitch are placeholder data, not requirements.
- All counts and totals are computed from the database.

## Cross-screen elements with no clear function
- U1 `Contact Officer`: opens Inbox new conversation; backend missing.
- U1 `Formal Reminder`: sends notification to units with PENDING/OVERDUE items; backend missing.
- U1 `Dispatch notice` and `Issue Memo`: deferred (not in scope).
- U2 `Batch Review Actions`: deferred (not in scope).
- U3 `Share Reviewer Notes`: deferred (not in scope).
- U4 `Load Template`: deferred (not in scope).
- U4 `Discard Draft`: kept; backend missing.
- U3 `Audit Log & History`: kept; backend exists via audit log RPCs.
- U5 `Freeze Budget Tranche` and demurrage actions: deferred (not in scope).
- U9 institutional settings beyond verified organization/account columns: verify before creating config tables.
- L9 forms/surveys/public intake: deferred to last slice with security checklist.
- L10 key rotation/emergency freeze: deferred (not in scope).
