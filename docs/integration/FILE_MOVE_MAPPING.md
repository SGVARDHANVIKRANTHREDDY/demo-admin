# File Move Mapping — Restructure from Root to `apps/admin`

| Original Location (`demo-admin/`) | Target Location (`demo-admin/`) | Notes / Updates Applied |
|---|---|---|
| `app/**` (pages, layouts, loading, not-found, globals.css) | `apps/admin/src/app/(console)/**` & `apps/admin/src/app/**` | Interactive console routes grouped under `(console)/`; public/auth routes (`/login`, `/forbidden`, `/activate/[token]`, `/verify/[code]`) & `/api/*` placed directly under `apps/admin/src/app/`. URLs are unchanged because `(console)` is a Next.js route group. |
| `middleware.ts` | `apps/admin/src/proxy.ts` | Replaced deprecated Next.js 15 `middleware.ts` with Next.js 16 `proxy()` function adding CSP nonce + canonical Supabase session refresh (`updateSession` / `updateSupabaseSession`). |
| `components/**` | `apps/admin/src/components/**` | All UI primitives, layout, views, charts, modals, tickets, certificates, settings, and import components moved cleanly. `@/components/*` resolves via `tsconfig.json` `"@/*": ["./*", "./src/*"]`. |
| `context/BuildXContext.tsx` | `apps/admin/src/context/BuildXContext.tsx` | Extended `PagePaletteKey` & `getPageKeyFromRoute` for canonical routes (`/approvals`, `/audit`, `/inbox`, `/broadcasts`, `/roles`, `/certificates`, `/integrations`, etc.). |
| `hooks/use-mobile.ts` | `apps/admin/src/hooks/use-mobile.ts` | Preserved intact. |
| `lib/**` | `apps/admin/lib/**` | Matches canonical `BUILDX/apps/admin/lib/` convention; includes all domain logic, Supabase queries/actions, tests (`*.test.ts`). |
| `types/**` | `apps/admin/types/**` | Matches canonical `BUILDX/apps/admin/types/`. Added canonical permission scopes to `PERMISSION_SCOPES` without removing any existing scopes. |
| `tests/**` | `apps/admin/tests/**` | Test fixtures preserved cleanly outside runtime code. |
| `public/**` | `apps/admin/public/**` | All 16 active brand & UI assets preserved for `next/image`. |
| `scripts/ts-alias-loader.mjs` | `apps/admin/scripts/ts-alias-loader.mjs` | Updated alias resolver to resolve both `@/` (`./*` + `./src/*`) and `@buildx/*` (`./src/adapters/*`) so `node --test` and `pnpm test` pass seamlessly. |
| `package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs` | Root workspace files + `apps/admin/` app configs | Root becomes pnpm/Turbo workspace orchestrator; `apps/admin/` houses the Next.js 16.5+ app package. Legacy `package-lock.json` removed in favor of `pnpm-lock.yaml` after pnpm install succeeds. |
| `supabase/**`, `data/**` | Kept at repository root (`supabase/`, `data/` remains gitignored backup) | Matches canonical `BUILDX` where `supabase/` sits at monorepo root. |
| _(New)_ | `apps/admin/src/env.ts` | `@t3-oss/env-nextjs` typed environment validation compatible with canonical `BUILDX`. |
| _(New)_ | `apps/admin/src/adapters/{auth,db,validators,ui,utils,email,storage,notifications,certificates,analytics}/` | Thin adapter modules implementing canonical `@buildx/*` interfaces backed by existing `demo-admin` libraries. |
| _(New)_ | `apps/admin/src/app/(console)/{approvals,audit,roles,inbox,broadcasts,showcase,taxonomy,teams,mentors,content,badges,crm,media,integrations,api-keys,feature-flags,system,certificates}/` & `email/{templates,settings}/`, `login/`, `forbidden/`, `api/{cron,webhooks}/*` | Canonical route parity + honest schema-gated placeholders without replacing any working `demo-admin` modules. |
