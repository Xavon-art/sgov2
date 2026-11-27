# DB Workflow (production-like target)

- Target project ref `knlasorjxyqvhdecrubm` (smartgov-xavon) is production-like. Every schema change requires explicit `CONFIRM <what>` until a separate dev project exists. Recommend creating a dev project.
- Apply schema changes directly to Supabase using an available tool (MCP apply_migration, CLI, or pg driver). Record a descriptive name in the remote ledger (`smartgov.applied_migrations`).
- Save the SQL summary in the commit message or `CHANGELOG_SYSTEM_REDESIGN.txt`, not a new migration file per change.
- Refresh `supabase/schema.sql` with a schema-only dump after each batch.
- All changes must be additive/reversible, transaction-wrapped, and preserve RLS/role checks and `SECURITY DEFINER` `search_path`.
- Destructive SQL requires explicit `CONFIRM`.
- Never print secrets; reference env vars by name (`DATABASE_URL`, etc.).
- Backups: create a git tag `backup-before-<change>-YYYYMMDD` at current HEAD; dump to `C:\Users\Julius M. Matro\AppData\Local\Temp\opencode\smartgov-backups\<YYYYMMDD>\` (schema/data/full `.sql`).
