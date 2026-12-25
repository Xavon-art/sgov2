/**
 * Maps the stable `reason` codes coming back from the `smartgov` functions to
 * wording that is safe to show a person.
 *
 * A raw database message would leak table and function names, so routes never
 * surface `reason` directly. Anything unmapped falls back to a generic line
 * rather than echoing the original.
 */
const RPC_MESSAGES: Record<string, string> = {
  invalid_credentials: "Email or password is incorrect.",
  account_pending: "Finish activating your account using the link we emailed you.",
  unauthenticated: "Your session has expired. Please sign in again.",
  forbidden: "Your account is not allowed to do that.",
  no_organization: "This workspace is not linked to an organization yet.",
  no_unit: "Your organization has no campus or department yet.",
  invalid_email: "Enter a valid email address.",
  replacement_registered:
    "That email already has an account. Choose a different replacement address.",
  confirm_mismatch:
    "The email you typed does not match the officer's address. Check it and try again.",
  weak_password: "Use a password of at least 8 characters.",
  missing_name: "Enter your full name.",
  email_taken: "That email already has an account.",
  already_registered: "That email already has an account. Sign in instead.",
  invalid_invite:
    "This invitation is no longer valid. Ask the officer who invited you to send a new one.",
  otp_expired: "That code has expired. Request a new one.",
  otp_required: "Verify your email before opening this survey.",
  otp_mismatch: "That code is not correct.",
  too_many_attempts: "Too many wrong attempts. Ask your officer for a new invitation.",
  verify_failed: "We could not verify that code. Please try again.",
  invite_activated: "That invitation has already been accepted.",
  // Only `resend_invite` can return this: revoke is idempotent on a revoked row.
  invite_cancelled: "That invitation was cancelled.",
  retry: "That did not save. Please try again in a moment.",
  invalid_organization: "That organization could not be found.",
  not_organization_founder:
    "This sign-in email is not the officer who created the organization. Use the address you set up the organization with.",
  rate_limited: "Too many attempts. Please wait a few minutes and try again.",
  invalid_request: "Something went wrong. Please try again.",
  database_unavailable: "The database is not configured, so this cannot run yet.",
  invalid_label: "Give the position a name before adding it.",
  duplicate_label: "Your organization already has a position with that name.",
  not_found: "That unit or position is not part of your organization.",
  seat_occupied: "This seat still has a holder — release them first.",
  seat_not_enabled: "This position is not enabled for that unit yet.",
  invalid_name: "Give the campus or department a name before adding it.",
  invalid_type: "That unit type is not one you can add here.",
  duplicate_unit_name: "Your organization already has a campus or department by that name.",
  account_not_found:
    "No active account with that email is in this organization. Check the address, or invite them first.",
  unknown_permission: "That permission does not exist.",
  owner_is_always_admin: "The USG Admin already has every permission.",
  unitary_model:
    "Only a decentralized student government can add campuses or departments. Your organization's structure is fixed.",
  no_program:
    "You must attach this submission to a program, or the owner has to add what office will accept it.",
  no_proposal: "That submission no longer exists.",
  not_in_unit:
    "Your account is not seated in a candidate unit yet, so you cannot submit for one.",
  incomplete_submission:
    "The owner has not finalized the template for this program yet, so no standalone submission is accepted. Come back once the items are set.",
  unsupported_file_type:
    "That file type is not accepted here. Choose one of the allowed types for this item.",
  file_too_large: "That file is larger than the 25 MB limit for one file.",
  already_uploaded:
    "A file is already attached to this item. Replace it to upload a different one.",
  missing_document:
    "That file has not finished uploading. Upload it again before submitting.",
  incomplete_upload: "That file has not finished uploading. Try uploading it again.",
  offset_mismatch:
    "The upload was out of step with the server. Wait a moment and upload it again.",
  size_mismatch: "That file did not finish uploading intact. Try it again.",
  not_returned:
    "Only a submission that was returned can be resubmitted with changes.",
  already_reviewed:
    "That submission has already been acted on, so it can no longer be reviewed.",
  invalid_title: "Give the request a name of at least 4 characters.",
  invalid_items:
    "Each line needs a name, a quantity above zero, and a unit cost of zero or more.",
  proposal_not_open:
    "That proposal has already been decided, so it cannot take a budget any more.",
  already_decided:
    "This request has already been decided. An approved or rejected request is final.",
  invalid_amount:
    "The approved amount has to be between zero and the amount that was requested.",
  allocation_exceeded:
    "That total is above the unit's remaining allocation. Reduce it or ask USG to adjust the allocation.",
  spending_exceeded: "That would put spending above the approved total.",
  period_closed: "That budget period is closed, so it cannot take new requests.",
  invalid_status: "Only an approved budget can record spending.",
  invalid_kind: "Choose a valid budget file category.",
  invalid_file: "That file has not finished uploading for this budget. Upload it again.",
  remark_required:
    "Write a short note so the officer knows what to change.",
  cannot_delete:
    "This can no longer be deleted because it was already turned in or approved.",
  files_required:
    "Attach at least one supporting file before submitting the liquidation.",
  items_required:
    "List at least one expense with an amount before turning the report in.",
  invalid_dates:
    "Set a start and end date. The end date cannot come before the start date.",
  pool_exceeded:
    "That allocation would push the total above the pool. Raise the pool or lower another council.",
  pool_empty:
    "The university pool is empty. Add funds to the pool before allocating to a council.",
  scope_outside:
    "That spend window falls outside this period's scope. Pick months inside the period.",
  event_past: "That event has already passed. Link an upcoming or ongoing event.",
  event_outside_scope:
    "That event happens outside the spend window. Widen the window or choose another event.",
  event_scope:
    "That event is not scoped to this council. Choose an event that covers the council.",
  invalid_event: "Choose an upcoming event from the events page.",
  pool_below_allocated:
    "The pool cannot be smaller than what is already allocated to councils.",
  reason_required: "Write the reason for draining these funds.",
  reason_too_short: "Write a reason of at least 5 characters.",
  past_deadline:
    "Pick a deadline from today onwards. A date already past cannot be worked to.",
  not_your_decision:
    "Only the USG office marks a task done. You can mark it in progress.",

  // ---- government structure (02960, 02980, 02990)
  //
  // Three of these are not failures but refusals of a specific edit, so the wording
  // has to say what to change rather than that something went wrong: a document with
  // two councils marked as the council is wrong in a way the officer can fix.
  duplicate_committee_key:
    "Two committees have the same key. Give each one a distinct key.",
  duplicate_position_key:
    "Two seats in the same committee have the same key. Give each one a distinct key.",
  duplicate_holder:
    "The same person is listed in more than one seat. Each officer may hold only one seat.",
  self_review:
    "You cannot review your own structure. Ask the USG office to decide it.",
  awaiting_review:
    "This structure is already with the USG office for review.",
  already_in_progress:
    "There is already an open revision of this structure. Finish that one first.",
  no_approved_structure:
    "There is no approved structure to renew yet.",
  conflict:
    "This structure was changed somewhere else. Reload their version, or keep yours and save again.",
  invalid_parent:
    "That seat reports to a position that is missing, or its reporting line loops. Choose another parent.",
  too_many_holders:
    "That seat has more holders than it allows. Raise the limit or remove a holder.",

  // ---- federated dashboard remodel (03100-03104)
  display_name_invalid: "Use a name of 2 to 80 characters.",
  invalid_identity: "Enter a university name of 2 to 160 characters.",
  wrong_password: "That password is not correct.",
  same_password: "Choose a password you have not used for this account.",
  invalid_theme: "Choose Light, Dark, or Match the system.",
  invalid_accent: "Pick a colour as a six-digit hex value, like #16324f.",
  logo_too_large: "That logo is too large. Choose an image under about 150 KB.",
  missing_start: "Choose the date the deactivation starts.",
  end_before_start: "The end date has to be after the start date.",
  immutable_field:
    "Email and role cannot be changed here. Use the existing account actions for those.",
  invalid_officer_field: "Keep each profile field under 200 characters.",

  // ---- request module (03110-03115)
  //
  // The distinct-answer failures are worded as instructions, because each one
  // has exactly one fix and the person reading it can apply it directly.
  invalid_requirement: "Give every checklist item a name of at least 2 characters.",
  answer_required: "Attach a file or paste a link before saving your answer.",
  unaccepted_type:
    "That file type is not accepted for this item. Check the types the office listed.",
  note_required: "Write a short note so the unit knows what to change.",
  task_closed: "This task is closed, so it no longer takes answers or messages.",
  already_closed: "This task has already been closed.",
  already_done: "The office has already marked this unit done.",
  already_submitted: "This task is already waiting for USG review.",
  missing_requirements: "Answer every required item before submitting for review.",
  not_under_review: "This task is not waiting for review, so it cannot be withdrawn.",
  under_review: "This item is already waiting for review.",
  review_started: "USG has already opened this submission, so it can no longer be withdrawn.",
  invalid_body: "Write the resolution clauses in at least 10 characters.",
  invalid_resolution_no: "Enter a resolution number of 80 characters or fewer.",
  invalid_date_passed: "Choose the date the resolution was passed.",
  invalid_summary: "Write a short summary of 10 to 1000 characters.",
  invalid_budget: "Enter a proposed budget of zero or more.",
  extension_pending: "That unit already has a pending extension request for this task.",
  invalid_subject: "Give the request a subject of 4 to 160 characters.",
  invalid_feedback_subject: "Give the feedback a subject of 3 to 160 characters.",
  invalid_message: "Write feedback of at least 10 characters.",
  invalid_cover_letter: "Write a cover letter of at least 10 characters.",
  message_empty: "Write something before sending.",
  message_too_long: "That message is too long. Keep it under 4000 characters.",
  not_your_message: "Only the person who sent this message can unsend it.",
  invalid_reaction: "That reaction is not one of the four available.",
  invalid_narrative: "Write what was accomplished in at least 10 characters.",

  // ---- task lifecycle (SLICE 2A)
  cannot_withdraw: "This submission can no longer be withdrawn.",
  incomplete_review: "Review every required item before sending a decision.",
  not_draft: "Only a draft task can be published or discarded.",
  invalid_highlights: "Keep the highlights under 2000 characters.",
  duplicate_report:
    "A report for this event has already been filed. Wait for it to be returned before revising it.",
  attachment_not_allowed: "That attachment is not one you can use for this report.",
  event_not_available: "That event can no longer take an accomplishment report.",
  not_assigned:
    "Only people assigned to this event by the USG can file an accomplishment report.",
  invalid_assignees: "Choose only active accounts from your organization.",

  // ---- feedback forms (03300)
  invalid_form_title: "Enter a form title between 3 and 200 characters.",
  invalid_form_description: "Keep the description under 4,000 characters.",
  invalid_questions: "Check the questions and try again.",
  no_questions: "Add at least one question before opening the form.",
  questions_locked: "Questions cannot change after the first response.",
  form_locked: "Access, identity, and audience cannot change after the form opens.",
  form_not_open: "This form is not accepting responses.",
  invalid_audience: "Choose a valid audience for this form.",
  invalid_answers: "Check the answers and try again.",
  invalid_slug: "This feedback link is not valid.",
  invalid_respondent:
    "Enter your name, year and section, course, department or campus, and email to continue.",
  responses_exist: "Forms with responses cannot be deleted.",

  // ---- account lifecycle (20261205020000)
  invalid_action: "Choose either deactivate or delete.",
  invalid_code: "That code is not correct. Check the email and try again.",
  expired_code: "That code has expired. Request a new one.",
  already_used: "That code has already been used. Start the action again.",
  confirmation_incomplete:
    "Tick every confirmation before continuing. Deleting the account removes everyone under it.",
  not_scheduled: "This account is not scheduled for deletion.",
  undo_window_closed:
    "The undo window has closed. Deletion can no longer be cancelled from here.",
  invalid_token: "This reactivation link is invalid or has already been used.",
};

export function messageFor(reason?: string): string {
  if (!reason) return "Something went wrong. Please try again.";
  return RPC_MESSAGES[reason] ?? "Something went wrong. Please try again.";
}

/** Hides all but the first character of an address in UI and logs. */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "your email";
  return `${email.slice(0, 1)}${"*".repeat(Math.min(6, at - 1))}${email.slice(at)}`;
}
