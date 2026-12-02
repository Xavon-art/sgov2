# SmartGov

Centralized and Intelligent Governance Management System for the **federated (decentralized)** student government model: one University Student Government (USG) with many Local Student Governments (LSGs) under it.

## Tech stack

- Vite + React 19 + React Router + TypeScript (strict)
- Express 5 + TypeScript server (`server/server.ts`)
- Tailwind CSS v4
- Supabase / Postgres (via `pg`)
- Nodemailer (SMTP) with dev Outbox fallback
- dnd-kit

## Setup

### 1. Install

```bash
npm install
```

### 2. Environment variables

Copy `.env.local.example` to `.env.local` and fill in:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# Optional Vite-prefixed aliases for the browser bundle:
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
CRON_SECRET=<shared secret for /api/cron/tick>
AUTH_PEPPER=<64 hex chars>
GMAIL_USER=<your gmail>
GMAIL_APP_PASSWORD=<google app password>
MAIL_FROM_NAME=SmartGov
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
NEXT_PUBLIC_SITE_URL=https://your-deploy-url
```

If SMTP is not configured, emails are stored in the `smartgov.outbox` table and viewable at `/dev/outbox` (dev only).

### 3. Database migrations

```bash
node scripts/apply-one-migration.mjs 20260101004100_database_realtime.sql
```

Pass one or more migration filenames (relative to `supabase/migrations/`). Each
migration is recorded in `smartgov.applied_migrations`; the ledger insert is a
no-op on re-run, so migrations are written to be safely re-applied
(`create or replace`, `drop trigger if exists`). You can also apply them from
the connected Supabase MCP project `smartgov-xavon` (`knlasorjxyqvhdecrubm`).

### 4. Run

```bash
npm run dev
```

Vite serves the client at http://localhost:5173 and proxies API requests to the Express server on http://localhost:3001.

For a production run: `npm run build && npm start` serves the built client and API together on http://localhost:3000.

### 5. Verification

```bash
npm run lint
npm run typecheck
npm run build
npm run check:navigation
npm run check:reveal
```

## Architecture

- **Auth**: email + password (bcrypt via pgcrypto), httpOnly session cookie, rate limiting.
- **Storage**: files are uploaded in chunks and stored as Postgres large objects, then served through the authenticated document routes.
- **Scheduler**: time-based behavior (auto-close tasks, expire requests, deactivation windows, survey close) is computed lazily on read so it stays correct even if a scheduler was down. A daily Vercel cron calls `/api/cron/tick`.
- **Timezones**: stored as IANA names, timestamps in UTC.
- **Real-time**: Supabase Realtime broadcast signals from database triggers, with polling as a fallback.
- **AI**: server-side OpenRouter adapter with a static SmartGov knowledge pack; the key never reaches the browser.

## Swapping SQLite for Postgres

The codebase uses Postgres (Supabase) exclusively. To use a local Postgres, point `DATABASE_URL` at your local instance and run the migrations.

## Swapping local storage for S3

File uploads go through `src/lib/storage` (or the upload routes). Implement the storage interface for S3 and swap the binding.