# SmartGov Navigation Flow

Stitch screens referenced by title and code (U1–U9 USG, L1–L10 LSG). Target routes are proposed in `SCREEN_SPEC.md`.

## 1. Sidebar navigation tree

### USG sidebar (final)
```text
SmartGov
├── Overview (U1) -> /usg
├── Review Queue (U2) -> /usg/review
├── Request (U5) -> /usg/requests
├── Manage (U4) -> /usg/tasks/new
├── People and Units (U10) -> /usg/people
├── Government structure (U8) -> /usg/structure
├── Documents (U12) -> /usg/documents
├── Inbox (U11) -> /usg/inbox
├── Events and Reports (U7) -> /usg/events
└── Settings (U9) -> /usg/settings
```

### LSG sidebar (final)
```text
SmartGov
├── Overview (L1) -> /lsg
├── Manage (L6) -> /lsg/structure
├── Inbox (L8) -> /lsg/inbox
├── Request (L3) -> /lsg/requests
├── Events and Reports (L5) -> /lsg/events
└── Settings (L10) -> /lsg/settings
```
Task List (L11) is reachable at `/lsg/tasks` (linked from L1 Overview).

## 2. Screen-to-screen links

### U1 USG Overview
- Open Review Queue (12) -> U2
- Open Master University Budget Ledger -> U6
- Create New Task / Requirement -> U4
- Publish University Resolution -> UNCERTAIN (likely U7 or documents screen)
- Broadcast Announcement to All LSGs -> UNCERTAIN (notification dispatch)
- View compliant vs missing units -> U5 or task detail
- Review pending unit -> U3
- Dispatch notice -> U8/U5? NEEDS DECISION
- Contact Officer / Issue Memo / Formal Reminder -> L8 or notification
- Sidebar items -> U2, U7, U8, U6, U9, Inbox

### U2 USG Review Queue
- Review Item -> U3
- Submissions/Extensions/Archived tabs -> same screen filtered
- Open Archival Ledger Explorer -> U7 or documents
- Extension Grant/Decline -> stays U2, updates row

### U3 USG Item Detail Review
- Review Queue breadcrumb -> U2
- College of Engineering LSG breadcrumb -> U8? or LSG? UNCERTAIN
- PDF download/fullscreen -> file download
- Open Folder -> L5? UNCERTAIN
- Save/Return/Reject/Approve -> stays U3 or returns U2

### U4 USG Create Mandate
- Sidebar nav -> U1, U2, U7, U8, U6, U9
- Load Template -> dropdown (no screen)
- Publish -> likely U5 or U2 after creation

### U5 USG Request & Mandate Overview
- Review in Queue / Urgent Review -> U2/U3
- Send Formal Reminder / Issue Demurrage Notice / Freeze Budget Tranche -> U6 or notifications
- Create New Mandate -> U4
- Download Official Chamber Gazette -> U7 or documents

### U6 USG Budget
- Inspect row -> likely L4? Or unit budget detail; NEEDS DECISION
- Approve/Return/Decline request -> stays U6
- Allocate Funds -> modal/form; NEEDS DECISION

### U7 USG Events & Reports
- Approve / Return for Revision -> stays U7
- View Accomplishment Report -> L5 or report detail

### U8 USG Government Structure
- Charter New Unit -> modal/form
- Appointment Approvals Return/Approve -> stays U8

### U9 USG Settings
- Save/Revert -> stays U9

### L1 LSG Overview
- Open task & attach requirements -> L2
- Fix & Submit -> L2
- View submission -> L2
- Continue draft -> L2
- Open -> L2
- Download stamped copy -> L7 or file download
- Open detailed budget ledger -> L4
- File a Request or Letter -> L3
- Submit Event Accomplishment -> L5
- Open LSG Executive Inbox -> L8

### L2 LSG Task Detail
- Back to Overview & Tasks -> L1/L3
- Test Submit Modal -> modal
- Fix & Resubmit -> L2 (returned state)
- Withdraw Submission -> L2 (under review state)
- View Preview -> attachment viewer
- Browse Files / Add Cloud Link -> upload/link
- Save Draft -> L2
- Request Extension -> modal/extension request
- Submit for Review -> modal then L2 locked state
- Open Link -> external drive
- Chat send -> L2 thread

### L3 LSG Request List
- File a Request or Letter -> L3 petition form
- Tab switching -> L3
- Open -> L2
- View -> L7 or file
- Save as Draft / Submit Petition -> L3

### L4 LSG Budget
- New Budget Request -> L4 wizard
- Record Expenditure -> L4

### L5 LSG Events & Reports
- Propose New Event -> form/modal
- Tabs -> L5
- Quick Submission submit -> L5

### L6 LSG Government Structure
- + Appoint / Update Officer -> modal
- Renew -> modal/form

### L7 LSG Documents & Bills
- + Draft Resolution / Bill -> editor
- Download PDF / View Gazette -> file viewer

### L8 LSG Inbox
- + Compose Official Dispatch -> composer
- Open Task in L3/L2 -> L2
- Transmit Reply -> L8 thread

### L9 LSG Forms
- Browse USG Library -> L9
- + Create Custom Form -> editor
- Open Form -> form runner
- Copy Share Link -> clipboard toast

### L10 LSG Settings
- Security Revisions / Generate Session Key -> modal
- Inspect Key / Rotate -> modal
- View Full Cryptographic Audit Trail -> audit view

## USG Inbox links
- U11 reuses L8 layout and adds recipient picker for all LSG accounts.
- Compose dispatch -> U11 thread -> notification to selected LSG accounts -> L8.

## 3. End-to-end USG <-> LSG workflow

Numbered steps, naming screens:

1. USG U4 Create Mandate publishes mandate to assigned LSGs.
2. LSG L1 Overview shows mandate in Awaiting submission / Pending.
3. LSG L2 Task Detail attaches required proofs and saves draft.
4. LSG L2 presses Submit for Review; modal confirms; status becomes Under Review; LSG copy becomes read-only.
5. USG U2 Review Queue shows submission (FIFO/SLA).
6. USG U3 Item Detail Review adjudicates each requirement: Approve / Return / Reject, with remarks.
7. Item result computed:
   - all approved -> APPROVED
   - any returned -> RETURNED
   - any rejected -> REJECTED
8. USG decision creates notification and audit log.
9. LSG L1/L2/L8 sees result, remarks, and next action.
10. If returned, LSG L2 fixes and resubmits; if approved, LSG may download stamped copy.
11. Deadlines: due date/time/timezone, grace, auto-close, countdown, reminders (3d/1d/3h), extension requests, USG review SLA.
12. Budget: USG U6 allocates per LSG; LSG L4 requests and records spending within allocation; USG monitors.

## 4. Notification deep links

Events and destinations:
- Mandate published -> LSG L1/L2/L3; opens task detail.
- Submission received -> USG U2/U3; opens item review.
- Requirement returned/rejected/approved -> LSG L2/L8; opens task detail or inbox.
- Extension request filed -> USG U2; opens extension queue.
- Extension granted/declined -> LSG L2/L8.
- Budget request submitted -> USG U6; opens request review.
- Budget request approved/returned/declined -> LSG L4/L8.
- Event proposal submitted -> USG U7; opens event review.
- Event approved/returned -> LSG L5/L8.
- Accomplishment report due/overdue -> LSG L5/L1.
- Inbox dispatch/audit notice -> L8 reader.
- People/appointment changes -> U8/L6.
- Settings changes -> U9/L10.

Mermaid: high-level workflow
```mermaid
flowchart LR
  U4[U4 Create Mandate] --> L1[L1 LSG Overview]
  L1 --> L2[L2 Task Detail]
  L2 -->|Submit for Review| U2[U2 Review Queue]
  U2 --> U3[U3 Item Detail Review]
  U3 -->|Approve / Return / Reject| L2
  U3 -->|Notification + Audit Log| L8[L8 LSG Inbox]
  U6[U6 USG Budget] --> L4[L4 LSG Budget]
```
