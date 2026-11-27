# SLICE 2A SCHEMA PROBE

Read-only probe of remote Supabase database via temporary CLI login role (session role set to postgres). No schema or data changes were made.

Generated: 2026-11-26T08:22:30.165657+00:00

## Scope

- Schemas: public, smartgov (tables); functions in public, smartgov, storage.
- Name filters (case-insensitive substring): task, requirement, submission, review, extension, audit, notification.
- Table columns from information_schema.columns.
- Function signatures from pg_proc (pg_get_function_arguments, pg_get_function_result).

## Tables and Columns

### public.submissions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | organization_id | uuid | NO |  |
| 3 | reference_no | text | NO |  |
| 4 | title | text | NO |  |
| 5 | body | text | YES |  |
| 6 | status | text | NO | 'received'::text |
| 7 | submitted_by_email | text | YES |  |
| 8 | created_at | timestamp with time zone | NO | now() |

### smartgov.accomplishment_report_reviews

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | report_id | uuid | NO |  |
| 3 | reviewer_id | uuid | YES |  |
| 4 | decision | text | NO |  |
| 5 | remark | text | YES |  |
| 6 | created_at | timestamp with time zone | NO | now() |

### smartgov.audit_log

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | organization_id | uuid | NO |  |
| 3 | actor_id | uuid | YES |  |
| 4 | action | text | NO |  |
| 5 | target_type | text | YES |  |
| 6 | target_id | uuid | YES |  |
| 7 | detail | jsonb | YES |  |
| 8 | created_at | timestamp with time zone | NO | now() |

### smartgov.event_report_requirements

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | event_id | uuid | NO |  |
| 2 | unit_id | uuid | NO |  |
| 3 | required | boolean | NO | true |
| 4 | created_at | timestamp with time zone | NO | now() |

### smartgov.gov_structure_reviews

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | structure_id | uuid | NO |  |
| 3 | revision | integer | NO |  |
| 4 | decision | text | NO |  |
| 5 | remark | text | YES |  |
| 6 | decided_by | uuid | YES |  |
| 7 | created_at | timestamp with time zone | NO | now() |

### smartgov.item_submissions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | version_id | uuid | NO |  |
| 3 | requirement_item_id | uuid | NO |  |
| 4 | submission_kind | text | NO |  |
| 5 | storage_path | text | YES |  |
| 6 | original_name | text | YES |  |
| 7 | mime_type | text | YES |  |
| 8 | size_bytes | bigint | YES |  |
| 9 | link_url | text | YES |  |
| 10 | submitted_at | timestamp with time zone | NO | now() |

### smartgov.notifications

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | account_id | uuid | NO |  |
| 3 | organization_id | uuid | YES |  |
| 4 | kind | text | NO |  |
| 5 | title | text | NO |  |
| 6 | body | text | YES |  |
| 7 | link | text | YES |  |
| 8 | read_at | timestamp with time zone | YES |  |
| 9 | created_at | timestamp with time zone | NO | now() |

### smartgov.proposal_requirements

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | proposal_id | uuid | NO |  |
| 3 | version_id | uuid | YES |  |
| 4 | created_by | uuid | NO |  |
| 5 | position | integer | NO | 0 |
| 6 | label | text | NO |  |
| 7 | detail | text | NO | ''::text |
| 8 | status | text | NO | 'requested'::text |
| 9 | link_url | text | YES |  |
| 10 | storage_path | text | YES |  |
| 11 | original_name | text | YES |  |
| 12 | mime_type | text | YES |  |
| 13 | size_bytes | bigint | YES |  |
| 14 | responded_note | text | YES |  |
| 15 | responded_by | uuid | YES |  |
| 16 | responded_at | timestamp with time zone | YES |  |
| 17 | created_at | timestamp with time zone | NO | now() |

### smartgov.requirement_items

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | organization_id | uuid | NO |  |
| 3 | program_id | uuid | YES |  |
| 4 | label | text | NO |  |
| 5 | item_kind | text | NO |  |
| 6 | allowed_extensions | ARRAY | NO | '{}'::text[] |
| 7 | position | integer | NO | 0 |
| 8 | created_at | timestamp with time zone | NO | now() |

### smartgov.resolution_reviews

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | resolution_id | uuid | NO |  |
| 3 | reviewer_id | uuid | YES |  |
| 4 | decision | text | NO |  |
| 5 | remark | text | YES |  |
| 6 | created_at | timestamp with time zone | NO | now() |

### smartgov.reviews

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | proposal_id | uuid | NO |  |
| 3 | version_id | uuid | NO |  |
| 4 | decided_by | uuid | NO |  |
| 5 | decision | text | NO |  |
| 6 | remark | text | YES |  |
| 7 | created_at | timestamp with time zone | NO | now() |

### smartgov.submission_verifications

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | submission_id | uuid | NO |  |
| 3 | verified_by | uuid | NO |  |
| 4 | verdict | text | NO |  |
| 5 | remark | text | YES |  |
| 6 | created_at | timestamp with time zone | NO | now() |

### smartgov.task_assignments

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | task_id | uuid | NO |  |
| 2 | unit_id | uuid | NO |  |
| 3 | status | text | NO | 'assigned'::text |
| 4 | note | text | NO | ''::text |
| 5 | updated_by | uuid | YES |  |
| 6 | updated_at | timestamp with time zone | NO | now() |
| 7 | response_path | text | YES |  |
| 8 | response_name | text | YES |  |
| 9 | response_mime | text | YES |  |
| 10 | response_bytes | bigint | YES |  |
| 11 | responded_by | uuid | YES |  |
| 12 | responded_at | timestamp with time zone | YES |  |

### smartgov.task_extensions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | task_id | uuid | NO |  |
| 3 | unit_id | uuid | NO |  |
| 4 | requested_by | uuid | NO |  |
| 5 | requested_days | integer | NO |  |
| 6 | reason | text | NO |  |
| 7 | status | text | NO | 'pending'::text |
| 8 | decided_by | uuid | YES |  |
| 9 | decided_at | timestamp with time zone | YES |  |
| 10 | decision_note | text | YES |  |
| 11 | created_at | timestamp with time zone | NO | now() |

### smartgov.task_message_reactions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | message_id | uuid | NO |  |
| 2 | account_id | uuid | NO |  |
| 3 | reaction | text | NO |  |
| 4 | created_at | timestamp with time zone | NO | now() |

### smartgov.task_messages

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | task_id | uuid | NO |  |
| 3 | unit_id | uuid | YES |  |
| 4 | author_id | uuid | NO |  |
| 5 | author_side | text | NO |  |
| 6 | body | text | NO |  |
| 7 | reply_to | uuid | YES |  |
| 8 | hidden_from_office | boolean | NO | false |
| 9 | hidden_from_unit | boolean | NO | false |
| 10 | created_at | timestamp with time zone | NO | now() |
| 11 | edited_at | timestamp with time zone | YES |  |

### smartgov.task_requirement_answer_versions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | requirement_id | uuid | NO |  |
| 3 | unit_id | uuid | NO |  |
| 4 | version | integer | NO |  |
| 5 | link_url | text | YES |  |
| 6 | storage_path | text | YES |  |
| 7 | original_name | text | YES |  |
| 8 | mime_type | text | YES |  |
| 9 | size_bytes | bigint | YES |  |
| 10 | review_status | text | YES |  |
| 11 | review_note | text | YES |  |
| 12 | responded_at | timestamp with time zone | NO | now() |

### smartgov.task_requirement_reviews

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | requirement_id | uuid | NO |  |
| 3 | unit_id | uuid | NO |  |
| 4 | verdict | text | NO |  |
| 5 | note | text | NO | ''::text |
| 6 | reviewer_id | uuid | NO |  |
| 7 | created_at | timestamp with time zone | NO | now() |

### smartgov.task_requirement_submissions

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | requirement_id | uuid | NO |  |
| 2 | unit_id | uuid | NO |  |
| 3 | review_status | text | NO | 'pending'::text |
| 4 | review_note | text | NO | ''::text |
| 5 | reviewed_by | uuid | YES |  |
| 6 | reviewed_at | timestamp with time zone | YES |  |
| 7 | link_url | text | NO | ''::text |
| 8 | storage_path | text | YES |  |
| 9 | original_name | text | YES |  |
| 10 | mime_type | text | YES |  |
| 11 | size_bytes | bigint | YES |  |
| 12 | responded_by | uuid | YES |  |
| 13 | responded_at | timestamp with time zone | YES |  |

### smartgov.task_requirements

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | task_id | uuid | NO |  |
| 3 | position | integer | NO | 0 |
| 4 | label | text | NO |  |
| 5 | instructions | text | NO | ''::text |
| 6 | accepted_types | jsonb | NO | '[]'::jsonb |
| 7 | required | boolean | NO | true |
| 8 | sample_file | jsonb | YES |  |
| 9 | created_at | timestamp with time zone | NO | now() |
| 10 | max_size_bytes | bigint | YES |  |
| 11 | rules | text | YES |  |
| 12 | template_file | jsonb | YES |  |

### smartgov.tasks

- Type: BASE TABLE

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | NO | gen_random_uuid() |
| 2 | organization_id | uuid | NO |  |
| 3 | title | text | NO |  |
| 4 | details | text | NO | ''::text |
| 5 | due_date | date | YES |  |
| 6 | priority | text | NO | 'normal'::text |
| 7 | created_by | uuid | NO |  |
| 8 | created_at | timestamp with time zone | NO | now() |
| 9 | due_time | time without time zone | YES |  |
| 10 | due_timezone | text | YES |  |
| 11 | auto_close | boolean | NO | false |
| 12 | closed_at | timestamp with time zone | YES |  |
| 13 | closed_by | uuid | YES |  |
| 14 | closing_note | text | NO | ''::text |

## Functions and Signatures

### Schema: public

| Function | Arguments | Returns | Kind |
|---|---|---|---|
| am_i_reviewer | p_session_token text | jsonb | function |
| claim_requirement_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| claim_task_assignment_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| claim_task_requirement_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| close_task | p_session_token text, p_task_id uuid, p_note text | jsonb | function |
| create_notification | p_session_token text, p_account_id uuid, p_kind text, p_title text, p_body text, p_link text | jsonb | function |
| create_task | p_session_token text, p_title text, p_details text, p_due_date date, p_priority text, p_unit_ids jsonb | jsonb | function |
| create_task_v2 | p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb | jsonb | function |
| decide_task_extension | p_session_token text, p_extension_id uuid, p_decision text, p_note text | jsonb | function |
| delete_notification | p_session_token text, p_notification_id uuid | jsonb | function |
| delete_task_message | p_session_token text, p_message_id uuid | jsonb | function |
| get_requirement_file | p_session_token text, p_requirement uuid | jsonb | function |
| get_task_assignment_file | p_session_token text, p_task_id uuid, p_unit_id uuid | jsonb | function |
| get_task_requirement_file | p_session_token text, p_requirement_id uuid, p_unit_id uuid | jsonb | function |
| list_audit_log | p_session_token text, p_limit integer | jsonb | function |
| list_default_requirements | p_session_token text | jsonb | function |
| list_my_tasks | p_session_token text, p_status text | jsonb | function |
| list_notifications | p_session_token text, p_limit integer | jsonb | function |
| list_requirement_answer_versions | p_session_token text, p_requirement_id uuid, p_unit_id uuid | jsonb | function |
| list_task_extensions | p_session_token text, p_task_id uuid | jsonb | function |
| list_task_thread | p_session_token text, p_task_id uuid | jsonb | function |
| list_tasks | p_session_token text | jsonb | function |
| log_audit | p_session_token text, p_action text, p_target_type text, p_target_id uuid, p_detail jsonb | jsonb | function |
| mark_all_notifications_read | p_session_token text | jsonb | function |
| mark_notification_read | p_session_token text, p_notification_id uuid | jsonb | function |
| match_proposal_requirement | p_session_token text, p_proposal_id uuid, p_requirement uuid | boolean | function |
| match_requirement_item | p_session_token text, p_item_id uuid | jsonb | function |
| post_task_message | p_session_token text, p_task_id uuid, p_body text, p_unit_id uuid, p_reply_to uuid | jsonb | function |
| request_task_extension | p_session_token text, p_task_id uuid, p_unit_id uuid, p_days integer, p_reason text | jsonb | function |
| review_accomplishment_report | p_session_token text, p_report_id uuid, p_decision text, p_remark text DEFAULT NULL::text | jsonb | function |
| review_budget | p_session_token text, p_budget_id uuid, p_decision text, p_approved_total numeric, p_remark text | jsonb | function |
| review_proposal | p_session_token text, p_proposal_id uuid, p_decision text, p_remark text, p_requirements jsonb DEFAULT NULL::jsonb | jsonb | function |
| review_requirement_answer | p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_verdict text, p_note text | jsonb | function |
| review_resolution | p_session_token text, p_resolution_id uuid, p_decision text, p_remark text | jsonb | function |
| review_structure | p_session_token text, p_structure_id uuid, p_decision text, p_remark text | jsonb | function |
| set_default_requirements | p_session_token text, p_items jsonb | jsonb | function |
| sgov_queue_notification_events | (none) | trigger | function |
| start_proposal_review | p_session_token text, p_proposal_id uuid | jsonb | function |
| submit_requirement_answer | p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_link_url text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| submit_requirement_response | p_session_token text, p_proposal_id uuid, p_note text, p_items jsonb | jsonb | function |
| task_assignment_responses | p_session_token text, p_task_id uuid | jsonb | function |
| task_detail | p_session_token text, p_task_id uuid | jsonb | function |
| unread_notification_count | p_session_token text | jsonb | function |
| update_task_status | p_session_token text, p_task_id uuid, p_unit_id uuid, p_status text, p_note text | jsonb | function |
| verify_proposal_requirements | p_session_token text, p_proposal_id uuid, p_decisions jsonb, p_remark text DEFAULT NULL::text | jsonb | function |
| verify_submission | p_session_token text, p_submission_id uuid, p_verdict text, p_remark text | jsonb | function |
### Schema: smartgov

| Function | Arguments | Returns | Kind |
|---|---|---|---|
| am_i_reviewer | p_session_token text | jsonb | function |
| claim_requirement_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| claim_task_assignment_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| claim_task_requirement_upload | p_session_token text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| close_task | p_session_token text, p_task_id uuid, p_note text | jsonb | function |
| create_notification | p_session_token text, p_account_id uuid, p_kind text, p_title text, p_body text, p_link text | jsonb | function |
| create_task | p_session_token text, p_title text, p_details text, p_due_date date, p_priority text, p_unit_ids jsonb | jsonb | function |
| create_task_v2 | p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb | jsonb | function |
| decide_task_extension | p_session_token text, p_extension_id uuid, p_decision text, p_note text | jsonb | function |
| delete_notification | p_session_token text, p_notification_id uuid | jsonb | function |
| delete_task_message | p_session_token text, p_message_id uuid | jsonb | function |
| feedback_form_can_review | p_account smartgov.accounts, p_form smartgov.feedback_forms | boolean | function |
| get_requirement_file | p_session_token text, p_requirement uuid | jsonb | function |
| get_task_assignment_file | p_session_token text, p_task_id uuid, p_unit_id uuid | jsonb | function |
| get_task_requirement_file | p_session_token text, p_requirement_id uuid, p_unit_id uuid | jsonb | function |
| is_org_reviewer | p_account uuid, p_organization uuid | boolean | function |
| list_audit_log | p_session_token text, p_limit integer | jsonb | function |
| list_default_requirements | p_session_token text | jsonb | function |
| list_my_tasks | p_session_token text, p_status text | jsonb | function |
| list_notifications | p_session_token text, p_limit integer | jsonb | function |
| list_requirement_answer_versions | p_session_token text, p_requirement_id uuid, p_unit_id uuid | jsonb | function |
| list_task_extensions | p_session_token text, p_task_id uuid | jsonb | function |
| list_task_thread | p_session_token text, p_task_id uuid | jsonb | function |
| list_tasks | p_session_token text | jsonb | function |
| log_audit | p_session_token text, p_action text, p_target_type text, p_target_id uuid, p_detail jsonb | jsonb | function |
| mark_all_notifications_read | p_session_token text | jsonb | function |
| mark_notification_read | p_session_token text, p_notification_id uuid | jsonb | function |
| match_proposal_requirement | p_session_token text, p_proposal_id uuid, p_requirement uuid | boolean | function |
| match_requirement_item | p_session_token text, p_item_id uuid | jsonb | function |
| post_task_message | p_session_token text, p_task_id uuid, p_body text, p_unit_id uuid, p_reply_to uuid | jsonb | function |
| prune_account_notifications | (none) | trigger | function |
| request_task_extension | p_session_token text, p_task_id uuid, p_unit_id uuid, p_days integer, p_reason text | jsonb | function |
| review_accomplishment_report | p_session_token text, p_report_id uuid, p_decision text, p_remark text DEFAULT NULL::text | jsonb | function |
| review_budget | p_session_token text, p_budget_id uuid, p_decision text, p_approved_total numeric, p_remark text | jsonb | function |
| review_proposal | p_session_token text, p_proposal_id uuid, p_decision text, p_remark text | jsonb | function |
| review_proposal | p_session_token text, p_proposal_id uuid, p_decision text, p_remark text, p_requirements jsonb DEFAULT NULL::jsonb | jsonb | function |
| review_requirement_answer | p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_verdict text, p_note text | jsonb | function |
| review_resolution | p_session_token text, p_resolution_id uuid, p_decision text, p_remark text DEFAULT NULL::text | jsonb | function |
| review_resolution_notice | p_resolution_id uuid, p_organization_id uuid, p_actor_id uuid, p_title text | void | function |
| review_structure | p_session_token text, p_structure_id uuid, p_decision text, p_remark text | jsonb | function |
| set_default_requirements | p_session_token text, p_items jsonb | jsonb | function |
| snapshot_requirement_answer | (none) | trigger | function |
| start_proposal_review | p_session_token text, p_proposal_id uuid | jsonb | function |
| submit_requirement_answer | p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_link_url text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint | jsonb | function |
| submit_requirement_response | p_session_token text, p_proposal_id uuid, p_note text, p_items jsonb | jsonb | function |
| sync_event_report_requirements | p_event_id uuid | void | function |
| sync_event_report_requirements_on_event | (none) | trigger | function |
| sync_event_report_requirements_on_scope | (none) | trigger | function |
| task_assignment_responses | p_session_token text, p_task_id uuid | jsonb | function |
| task_detail | p_session_token text, p_task_id uuid | jsonb | function |
| unread_notification_count | p_session_token text | jsonb | function |
| update_task_status | p_session_token text, p_task_id uuid, p_unit_id uuid, p_status text, p_note text | jsonb | function |
| verify_proposal_requirements | p_session_token text, p_proposal_id uuid, p_decisions jsonb, p_remark text DEFAULT NULL::text | jsonb | function |
| verify_submission | p_session_token text, p_submission_id uuid, p_verdict text, p_remark text | jsonb | function |
### Schema: storage

| Function | Arguments | Returns | Kind |
|---|---|---|---|
| extension | name text | text | function |
