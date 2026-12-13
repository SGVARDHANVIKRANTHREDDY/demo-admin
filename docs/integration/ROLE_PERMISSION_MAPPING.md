# Role & Permission Mapping — `demo-admin` vs Official `BUILDX`

## 1. Seven-Role Model Preservation & Canonical Alignment

All seven active institutional roles in `demo-admin` are preserved verbatim in `types/buildx.ts`, `lib/supabase/auth.ts`, `lib/config/platform.ts`, and Supabase RLS policies. Where canonical `BUILDX` defines additional roles (`faculty_mentor`, `reviewer`, `club_lead`, `partner`), the adapter cleanly translates between systems:

| `demo-admin` Role (`RoleId`) | Canonical `BUILDX` `app_role` | Mapping Strategy | Scope / Boundaries |
|---|---|---|---|
| `super_admin` | `super_admin` | Exact 1:1 | Full institutional access across all scopes, PII/contact numbers (`contacts:read_all`), org approvals, event creation/publish, role edits. |
| `admin` | `admin` | Exact 1:1 | Operational admin: students, projects, assigned tickets (`tickets:read_assigned`), bulk mail, registrations, attendance, certificates. Blocked from `contacts:read_all` unless assigned support ticket. |
| `principal` | `principal` | Exact 1:1 | Institutional oversight: project reviews/approvals, audit logs, certificate issuance, department ticket visibility (`tickets:read_department`). |
| `hod` | `hod` | Exact 1:1 | Department-scoped (`departmentScopes` / `departmentCode`): department students, projects, review tickets, department-eligible events. |
| `organization_lead` | `club_lead` | Semantic 1:1 alias in adapter | Scoped strictly to `organizationId`; manages domains, nominates domain leads, submits executives for approval (`Draft` / `Pending Approval` only), manages assigned organization events. |
| `domain_lead` | `club_lead` (domain sub-scope) / custom extension | Preserve `domain_lead` explicitly in `demo-admin` + request additive enum value in canonical `BUILDX` | Scoped to `organizationId` + `domainId`; read-only / domain-scoped coordination & assigned event tasks (`events:tasks_assigned`). |
| `student` | `student` | Exact 1:1 | Portal self-service: own projects (`isStudentAssociatedWithProject`), own support tickets (`tickets:read_own`), eligible event registration, own certificates. |
| _(Adapter Compat)_ | `faculty_mentor`, `reviewer`, `partner` | Recognized read-only / normalized in `@buildx/validators` & `@buildx/auth` adapter | Mapped cleanly when integrated into canonical monorepo (`reviewer` -> project review read/comment; `faculty_mentor` -> department mentor scope; `partner` -> external non-staff). |

## 2. Canonical `proxy.ts` Staff Gate Fix Documented

In canonical `BUILDX/apps/admin/src/proxy.ts`, `updateSession(..., { requireAdmin: true })` checked only `["super_admin", "admin"]`, which conflicts with `@buildx/auth/server` `requireStaff()` (`super_admin`, `admin`, `principal`, `hod`, `faculty_mentor`, `reviewer`, `club_lead`).
In this aligned Admin Portal:
- `src/proxy.ts` enforces session refresh + strict CSP/security headers + safe redirect rules without locking out `principal`, `hod`, `organization_lead`/`club_lead`, or `domain_lead`.
- Server routes and Server Components continue enforcing `requireAuth` / `requirePermission` / `requireStaff` backed by Supabase session + `public.profiles`.

## 3. Permission Scope Unification & Security Hardening

In `@buildx/validators` adapter (`src/adapters/validators/permissions.ts`) and `types/buildx.ts`:
- **All 41 canonical `BUILDX` scopes** (`dashboard:read`, `projects:*`, `showcase:write`, `taxonomy:write`, `teams:*`, `mentors:write`, `departments:write`, `roles:write`, `content:write`, `badges:write`, `inbox:*`, `reports:read`, `integrations:write`, `api_keys:write`, `feature_flags:write`, `system:read`, etc.) are declared alongside **`demo-admin` granular scopes** (`events:create`, `events:manage`, `events:poster`, `events:registrations`, `events:attendance`, `events:tasks_manage`, `events:tasks_assigned`, `organizations:*`, `tickets:*`, `certificates:*`, `import:*`, `contacts:*`).
- **Event Permission Separation Fixes Applied**:
  - Dedicated permission checks for poster uploads (`canManageEventPosters`), event editing (`canEditEventDetails`), registrations (`events:registrations` / `manage_registrations`), attendance (`events:attendance` / `manage_attendance`), tasks (`events:tasks_manage` / `events:tasks_assigned`), and publishing (`events:publish`).
  - Poster upload (`POST /api/events/poster`) and event edits respect both top-level role scopes and per-event coordinator `EventManagerPermission` flags (`manage_posters`, `edit_event`) rather than conflating poster uploads with `events:publish`.
- **Role Preview Isolation**:
  - `POST /api/auth/role-preview` strictly requires authenticated `super_admin` (`allowedRoles: ['super_admin']`).
  - Server-side authorization (`requireAuth`, `guardMutation`, `guardRead`, `requireStaffAuth`) **never** reads `activeRolePreview`; preview applies exclusively to client navigation preview state for Super Admin inspection.
