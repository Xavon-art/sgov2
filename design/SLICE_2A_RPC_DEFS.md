# SLICE 2A RPC DEFS

Read-only definitions retrieved via pg_get_functiondef for public functions. No secrets included.

Generated: 2026-11-26T08:29:35.909Z

## public.create_task

### Signature

- Arguments: `p_session_token text, p_title text, p_details text, p_due_date date, p_priority text, p_unit_ids jsonb`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.create_task(p_session_token text, p_title text, p_details text, p_due_date date, p_priority text, p_unit_ids jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.create_task(p_session_token, p_title, p_details, p_due_date, p_priority, p_unit_ids); $function$

```

## public.create_task_v2

### Signature

- Arguments: `p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.create_task_v2(p_session_token text, p_title text, p_details text, p_due_date date, p_due_time time without time zone, p_due_timezone text, p_priority text, p_auto_close boolean, p_unit_ids jsonb, p_requirements jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.create_task_v2(p_session_token, p_title, p_details, p_due_date, p_due_time, p_due_timezone, p_priority, p_auto_close, p_unit_ids, p_requirements); $function$

```

## public.submit_requirement_answer

### Signature

- Arguments: `p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_link_url text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.submit_requirement_answer(p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_link_url text, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.submit_requirement_answer(p_session_token, p_requirement_id, p_unit_id, p_link_url, p_storage_path, p_original_name, p_mime_type, p_size_bytes); $function$

```

## public.review_requirement_answer

### Signature

- Arguments: `p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_verdict text, p_note text`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.review_requirement_answer(p_session_token text, p_requirement_id uuid, p_unit_id uuid, p_verdict text, p_note text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.review_requirement_answer(p_session_token, p_requirement_id, p_unit_id, p_verdict, p_note); $function$

```

## public.update_task_status

### Signature

- Arguments: `p_session_token text, p_task_id uuid, p_unit_id uuid, p_status text, p_note text`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.update_task_status(p_session_token text, p_task_id uuid, p_unit_id uuid, p_status text, p_note text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.update_task_status(p_session_token, p_task_id, p_unit_id, p_status, p_note); $function$

```

## public.close_task

### Signature

- Arguments: `p_session_token text, p_task_id uuid, p_note text`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.close_task(p_session_token text, p_task_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.close_task(p_session_token, p_task_id, p_note); $function$

```

## public.request_task_extension

### Signature

- Arguments: `p_session_token text, p_task_id uuid, p_unit_id uuid, p_days integer, p_reason text`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.request_task_extension(p_session_token text, p_task_id uuid, p_unit_id uuid, p_days integer, p_reason text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
AS $function$ select smartgov.request_task_extension($1,$2,$3,$4,$5); $function$

```

## public.decide_task_extension

### Signature

- Arguments: `p_session_token text, p_extension_id uuid, p_decision text, p_note text`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.decide_task_extension(p_session_token text, p_extension_id uuid, p_decision text, p_note text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
AS $function$ select smartgov.decide_task_extension($1,$2,$3,$4); $function$

```

## public.list_review_queue

_Not found in public schema._

## public.task_detail

### Signature

- Arguments: `p_session_token text, p_task_id uuid`
- Returns: `jsonb`

### Definition

```sql
CREATE OR REPLACE FUNCTION public.task_detail(p_session_token text, p_task_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'smartgov', 'pg_temp'
AS $function$ select smartgov.task_detail(p_session_token, p_task_id); $function$

```

