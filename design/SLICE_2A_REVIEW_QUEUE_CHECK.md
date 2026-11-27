# SLICE 2A REVIEW QUEUE CHECK

Read-only probe of remote Supabase database (project ref: knlasorjxyqvhdecrubm). No schema or data changes were made.

Generated: 2026-11-26T08:38:23.432Z

## Scope

- Source: pg_proc joined to pg_namespace (all schemas).
- Name filter (case-insensitive substring): review_queue.
- Columns returned: schema, function name, identity arguments, return type, security definer, search_path (proconfig).

## Query

`sql
SELECT n.nspname AS schema,
       p.proname AS name,
       pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_function_result(p.oid) AS returns,
       p.prosecdef AS security_definer,
       COALESCE(array_to_string(p.proconfig, '; '), '(none)') AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname ILIKE '%review_queue%'
ORDER BY 1, 2, 3;
`

## Result

No functions found (0 rows).

| Schema | Function | Arguments | Returns | Security definer | Search path |
|---|---|---|---|---|---|
| (none) | (none) | (none) | (none) | (none) | (none) |

## Notes

- The connected database currently has no function whose name contains `review_queue` in any schema.
- Latest recorded migration in `smartgov.applied_migrations`: `20260101004500_structure_hardening.sql` (review_queue migration `20260101004900_review_queue.sql` not yet applied).
