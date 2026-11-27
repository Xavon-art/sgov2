# SLICE 2A UPLOAD PROBE

Read-only probe of the chunked upload subsystem via the pooled Postgres connection in `.env.local` (session role not switched; queries run as the connection's default role). No schema or data changes were made.

Generated: 2026-11-26

## Scope

- Schemas: `public`, `smartgov` (tables); functions in `public`, `smartgov`, `storage`.
- Table name filter (case-insensitive substring): `upload` or `document`.
- Function name filter (case-insensitive substring): `upload`, `chunk`, `claim`, `confirm`.
- Migration read: `supabase/migrations/20260101003116_request_module_uploads.sql`.

## Tables and Columns

### smartgov.document_uploads

- Type: BASE TABLE
- PK: `storage_path` (text). RLS enabled. Row count: 0.

| # | Column | Data type | Nullable | Default |
|---:|---|---|---|---|
| 1 | storage_path | text | NO |  |
| 2 | organization_id | uuid | NO | FK organizations(id) ON DELETE CASCADE |
| 3 | uploaded_by | uuid | NO | FK accounts(id) |
| 4 | requirement_item | uuid | YES | FK requirement_items(id) ON DELETE CASCADE |
| 5 | original_name | text | NO | CHECK length 1..128 |
| 6 | mime_type | text | NO | 'application/octet-stream' |
| 7 | size_bytes | bigint | NO | CHECK 1..10485760 |
| 8 | large_object_oid | bigint | YES |  |
| 9 | created_at | timestamptz | NO | now() |
| 10 | confirmed_at | timestamptz | YES |  |
| 11 | proposal_id | uuid | YES | FK proposals(id) ON DELETE CASCADE |
| 12 | written_bytes | bigint | NO | 0 |
| 13 | proposal_requirement | uuid | YES | FK proposal_requirements(id) ON DELETE CASCADE |
| 14 | task_requirement | uuid | YES | FK task_requirements(id) ON DELETE CASCADE |
| 15 | personal_request | uuid | YES | FK personal_requests(id) ON DELETE CASCADE |
| 16 | accomplishment_report | uuid | YES | FK accomplishment_reports(id) ON DELETE CASCADE |
| 17 | resolution | uuid | YES | FK resolutions(id) ON DELETE CASCADE |

Constraints:

- `document_uploads_pkey` PRIMARY KEY (storage_path)
- `document_uploads_owner_exclusive` CHECK: at most one of requirement_item / proposal_requirement / task_requirement / personal_request / accomplishment_report / resolution is non-null.
- `document_uploads_size_bytes_check` CHECK size_bytes 1..10485760
- `document_uploads_original_name_check` CHECK length(original_name) 1..128
- FKs listed above.

Indexes:

- `document_uploads_pkey` UNIQUE btree (storage_path)
- `document_uploads_staging_idx` btree (storage_path) WHERE confirmed_at IS NULL
- `document_uploads_requirement_idx` btree (proposal_requirement) WHERE proposal_requirement IS NOT NULL
- `document_uploads_accomplishment_idx` btree (accomplishment_report) WHERE accomplishment_report IS NOT NULL
- `document_uploads_resolution_idx` btree (resolution) WHERE resolution IS NOT NULL

### smartgov.document_catalog

- Type: BASE TABLE. Row count: 0.
- Columns: submission_id (uuid, NO), organization_id (uuid, NO), title (text, NO), description (text, NO, ''), keywords (text, NO, ''), group_kind (text, NO, 'requirement'), group_id (uuid, YES), group_label (text, YES), approval_status (text, NO, 'pending'), approval_remark (text, YES), approved_by (uuid, YES), approved_at (timestamptz, YES), created_at (timestamptz, NO, now()), updated_at (timestamptz, NO, now()), search_vector (tsvector, YES).

### smartgov.filed_document_catalog

- Type: BASE TABLE. Row count: 0.
- Columns: document_key (text, PK-ish NO), organization_id (uuid, NO), source_kind (text, NO), source_id (text, NO), source_status (text, YES), group_kind (text, NO), group_id (uuid, YES), group_label (text, NO, ''), origin_unit_id (uuid, YES), title (text, NO), description (text, NO, ''), keywords (text, NO, ''), type (text, NO, 'FILE'), status (text, NO, 'pending'), submitted_at (timestamptz, NO, now()), storage_oid (bigint, YES), mime_type (text, NO, 'application/octet-stream'), original_name (text, NO, 'document'), size_bytes (bigint, YES), download_url (text, YES), external_url (text, YES), created_by (uuid, YES), uploaded_by (uuid, YES), visible_to_org (boolean, NO, false), search_vector (tsvector, YES).

No tables matching the filter exist in `public`.

## Functions (pg_proc)

All upload-related functions are `SECURITY DEFINER`. `smartgov` implementations are plpgsql; `public` wrappers are sql. None in `storage` except `list_multipart_uploads_with_delimiter` (storage schema, unrelated to this subsystem).

### Shared downstream (unchanged, keyed by storage_path)

- `smartgov.write_document_chunk(p_session_token, p_storage_path, p_offset bigint, p_chunk bytea, p_total_bytes bigint) -> jsonb` (public wrapper identical).
  - Validates caller owns the reservation (uploaded_by + organization_id, not confirmed). Enforces sequential offset (`written_bytes == p_offset`), total size match, 10 MB cap, no overflow. Writes via `lo_put`/`lo_from_bytea`; updates `large_object_oid` + `written_bytes`. Returns `{ok, writtenBytes, complete}` or `{ok:false, reason}` (`unauthenticated`, `invalid_request`, `not_found`, `size_mismatch`, `already_uploaded`, `offset_mismatch`).
- `smartgov.confirm_document_upload(p_session_token, p_storage_path, p_actual_bytes bigint) -> jsonb`.
  - Requires `written_bytes == size_bytes` and `p_actual_bytes == size_bytes`; then sets `confirmed_at = now()`. Returns `{ok, storagePath}` or `{ok:false, reason}` (`unauthenticated`, `not_found`, `incomplete_upload`, `size_mismatch`).
- `smartgov.discard_document_upload(p_session_token, p_storage_path) -> jsonb`.
  - Deletes reservation only if `large_object_oid IS NULL` (i.e. nothing written yet) and caller owns it. Returns `{ok:true}`.

### Claim variants (one per owner; all share the downstream three)

| Function | Path shape | Owner column set | Notes |
|---|---|---|---|
| `claim_document_upload` | `<org>/proposals/<frag>/v<n>/<item>/<name>` | requirement_item | validates requirement_items kind='file', accepted_types; resumes in-flight reservation |
| `claim_requirement_upload` | `<org>/proposals/<frag>/reqs/v<n>/<req>/<name>` | proposal_requirement | proposal status requirements_requested, requested; extension allowlist; rejects if already uploaded |
| `claim_task_assignment_upload` | `<org>/tasks/<task>/response/v<n>/<unit>/<name>` | (none) | task must not be closed; unit must be assigned; no resume special-casing beyond oid reuse |
| `claim_task_requirement_upload` | `<org>/tasks/<task>/reqs/v<n>/<req>/<name>` | task_requirement | USG or assigned LSG unit; task not closed; accepted_types check; resumes in-flight |
| `claim_accomplishment_upload` | `<org>/accomplishments/<event>/<nonce>/<name>` | (none; owner set later) | can_file_accomplishment check; resumes with `resumed:true` |
| `claim_resolution_upload` | `<org>/resolutions/v<n>/<scope>/<name>` | resolution (null at claim) | scope must be org/unit/USG-governance unit; resumes in-flight |
| `claim_personal_request_upload` | `<org>/requests/v<n>/<unit>/<name>` | personal_request (null at claim) | unit must own; request row bound later via file_personal_request |

All claim functions: authenticate, rate-limit `document:upload:<account>` 60/10min, validate name (no separators, length 1..128), size 1..10485760, org prefix == caller org, parse/version (1..50), scope checks, then reuse in-flight reservation by storage_path or `lo_create(0)` + insert. Return `{ok, storagePath, writtenBytes}` (+`resumed` on some).

### Other pg_proc matches (not upload-chunk claim/confirm, listed for completeness)

- `public/smartgov.claim_event(p_session_token, p_event_id, p_support_files, p_claim_note)` -- event claim, unrelated.
- `public/smartgov.confirm_assignment_done(p_session_token, p_task_id, p_unit_id, p_note)` -- task assignment confirmation, unrelated.

## Migration 20260101003116_request_module_uploads.sql

Adds the request-module upload support on top of the shared subsystem:

1. `smartgov.claim_task_requirement_upload(...)` -- new claim for a task checklist item, path `<org>/tasks/<task>/reqs/v<n>/<requirement>/<name>`, scope: task exists in org; requirement belongs to task; caller is USG or a unit assigned to the task; task not closed; accepted_types enforced at claim time.
2. `smartgov.claim_personal_request_upload(...)` -- new claim for a personal request, path `<org>/requests/v<n>/<unit>/<name>`, scope: unit caller only; `personal_request` left null at claim.
3. Re-issues `smartgov.file_personal_request(...)` so a filed request with a staged, sealed document stamps `personal_request` onto the matching `document_uploads` row (binds ownership on filing). Validates the staged upload exists, is confirmed, unbound, and its path's unit matches.
4. `public` sql wrappers + `grant execute ... to anon, authenticated, service_role` for both new claims and file_personal_request.

Everything downstream (`write_document_chunk`, `confirm_document_upload`, `discard_document_upload`) is left unchanged and shared.

## Observations

- `document_uploads` uses `storage_path` as PK, so a path can only be reserved once; in-flight reservations are reused by path rather than duplicated.
- Owner exclusivity is enforced at the DB level (CHECK), so a row can belong to at most one owner kind; personal_request binding happens only after the request row exists.
- Max file size 10 MB (10485760 bytes) enforced both in claim (size_bytes) and chunk/confirm.
- Version segment capped at 1..50.
- Rate limit bucket shared across all upload claims: `document:upload:<account>` 60 requests / 10 minutes.
- RLS is enabled on document_uploads; functions are security definer with search_path pinned.
- All three tables in scope currently have 0 rows (clean state).
- Live function definitions match the migration file (claim_task_requirement_upload, claim_personal_request_upload, file_personal_request present and granted).
UPLOAD_PROBE_DONE
