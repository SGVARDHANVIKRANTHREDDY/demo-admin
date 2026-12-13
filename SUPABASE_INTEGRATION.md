# BuildX-admin — Supabase Migration & Integration Guide

This standalone Next.js App Router admin console (`demo-admin`) is prepared to run against your **`BuildX-admin`** Supabase project (PostgreSQL + Supabase Auth + Row Level Security) while preserving all existing Admin Portal modules, privacy boundaries, and workflows.

---

## 1. Environment Configuration (`.env.local`)

Copy `.env.example` to `.env.local` and supply your real **BuildX-admin** project credentials:

```env
NEXT_PUBLIC_SUPABASE_URL="https://<your-project-ref>.supabase.co"
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."
SUPABASE_SERVICE_ROLE_KEY="sb_secret_..."
BUILDX_DATA_BACKEND="supabase"
```

Security rules enforced by `lib/supabase/env.ts`:
- `SUPABASE_SERVICE_ROLE_KEY` is strictly server-only (`import 'server-only'`) and throws if accessed in browser code.
- Never prefix secret keys with `NEXT_PUBLIC_`.
- Never commit `.env.local` (`.gitignore` excludes `.env*` while keeping `.env.example`).

`getDataBackendMode()` strictly defaults to `'supabase'`. If `.env.local` is missing required Supabase credentials, the application displays an explicit **`Supabase Connection Not Configured`** diagnostic page and API endpoints return HTTP `503` rather than falling back silently to SQLite or demo fixtures. (SQLite is enabled only when `BUILDX_DATA_BACKEND="sqlite"` or an isolated `BUILDX_DB_PATH` is explicitly set for legacy local tests.)

---

## 2. Database Schema, RLS & System Defaults

All migrations live under `supabase/migrations/`:

1. `202612120001_buildx_schema.sql` — Normalized PostgreSQL schema across 42 tables (`roles`, `platform_settings`, `departments`, `profiles`, `students`, `principals`, `projects`, `organizations`, `organization_domains`, `organization_members`, `organization_submissions`, `organization_invitations`, `organization_activities`, `certificate_templates`, `events`, `event_coordinators`, `event_registrations`, `event_tasks`, `event_task_activities`, `event_activities`, `certificates`, `certificate_delivery_logs`, `tickets`, `ticket_messages`, `ticket_attachments`, `ticket_activities`, `ticket_assignment_history`, `ticket_email_deliveries`, `contact_access_logs`, `email_*`, `mail_messages`, `import_*`, `audit_logs`, `activity_items`, `notifications`, `code_counters`) + atomic `allocate_next_code()` RPC.
2. `202612120002_rls_and_privacy.sql` — Enables RLS across all 42 tables, enforces scoped permissions for all 7 roles (`super_admin`, `admin`, `principal`, `hod`, `organization_lead`, `domain_lead`, `student`), restricts phone numbers to `super_admin` via safe views (`students_safe`, `principals_safe`, `organizations_safe`, `organization_members_safe`, `event_registrations_safe`), and provides `get_authorized_ticket_contact(p_ticket_id)` RPC so regular Admins can inspect a student's phone number **only** within assigned `Student Support` tickets with audit logging to `contact_access_logs`.
3. `202612120003_system_defaults.sql` — Seeds legitimate static role permissions and default settings (no synthetic users or demo business rows).
4. `202612120004_storage_and_helpers.sql` — Creates `public.stored_files` with RLS, provisions non-public Supabase Storage buckets (`buildx-media` and `buildx-private`) with scoped `storage.objects` policies, and adds mail delivery metadata columns (`original_folder`, `recipient_count`, `delivery_mode`).

To link and push migrations using the local Supabase CLI:

```powershell
npx.cmd supabase login
npx.cmd supabase link --project-ref <your-project-ref>
npm.cmd run supabase:push
```

Optional dev-only synthetic records (never run automatically in production) are isolated in `supabase/seed.sql`.

---

## 3. Migrating Data from SQLite (`data/buildx.sqlite`)

Inspect what would be migrated safely **without modifying Supabase or deleting SQLite**:

```powershell
npm.cmd run supabase:migrate:sqlite
```

Apply migration (all 42 PostgreSQL entities + binary files in `data/attachments` & `data/media-assets` uploaded to Supabase Storage `buildx-private` / `buildx-media` and recorded in `public.stored_files`; non-synthetic records by default; add `--include-demo` only if explicitly desired in a staging environment):

```powershell
npx.cmd tsx scripts/migrate-sqlite-to-supabase.ts --apply
```

> Load `.env.local` environment variables into your PowerShell session before running `--apply`, or pass them directly when running the migration script.

### Authentication Migration Note
- Legacy SQLite password hashes (`scrypt`) are **never** copied into `auth.users`.
- After migrating profiles into `public.profiles`, invite or send password-reset emails via Supabase Auth (`lib/supabase/auth.ts` `inviteUserViaSupabaseAuth` or Supabase Dashboard -> Authentication) so users set their own password cleanly.
- On first sign-in with matching email, `resolveSupabaseSession()` links `auth.users(id)` to `profiles.auth_user_id`.

---

## 4. Empty-State Behavior

Production runtime code (`context/BuildXContext.tsx`, `lib/server-store.ts`, `lib/config/platform.ts`) uses `EMPTY_BUILDX_STATE` when a database has no rows yet, instead of shipping hardcoded demo fixtures in the client bundle. Synthetic dev fixtures remain isolated inside `lib/seedData.ts` (tests/dev opt-in via `BUILDX_AUTO_SEED_DEV="true"`) and `supabase/seed.sql`.

---

## 5. Verification Commands

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```
