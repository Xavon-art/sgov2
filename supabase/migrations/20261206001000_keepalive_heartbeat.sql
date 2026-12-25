-- Keep Supabase active: a scheduled job inserts then deletes one heartbeat row
-- every few days so the project registers real DB activity (and does not auto-pause).
-- No app code reads this table; no anon/authenticated access.

create table if not exists smartgov.keepalive_heartbeat (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

revoke all on table smartgov.keepalive_heartbeat from public, anon, authenticated;
grant all on table smartgov.keepalive_heartbeat to service_role;
