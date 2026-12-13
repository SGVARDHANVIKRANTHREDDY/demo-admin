# Target Folder Structure — Monorepo-Aligned `demo-admin`

Aligns `demo-admin` to drop cleanly into `BUILDX/apps/admin` while remaining 100% standalone-installable and runnable (`pnpm install`, `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`).

```text
demo-admin/
  package.json                    # Workspace root scripts + pnpm@10.34.9 + Turbo orchestration
  pnpm-workspace.yaml             # packages: ["apps/*"]
  pnpm-lock.yaml                  # Generated via corepack pnpm install
  turbo.json                      # Aligned to canonical BUILDX pipeline (build, dev, lint, typecheck, test)
  tsconfig.base.json              # Shared TypeScript strict baseline aligned with packages/config/tsconfig
  .prettierrc.json                # Canonical Prettier + prettier-plugin-tailwindcss config
  .env.example                    # Combined clean template (Supabase + App URLs + optional SMTP/Resend, zero secrets)
  .gitignore
  docs/
    integration/                  # Complete architectural & migration documentation suite (11 files)
  supabase/
    config.jsonc
    README.md
    seed.sql
    migrations/                   # Applied BuildX-admin migrations (unchanged) + additive alignment migration draft
  scripts/                        # Support scripts & alias test loader
  apps/
    admin/
      AGENTS.md                   # Canonical Next.js 16 framework warning
      package.json                # Independent app dependencies (Next 16.5+, React 19.2.1, Zod 4.6.7, next-safe-action, t3-env, @supabase/ssr)
      next.config.ts              # Standalone output, turbopack config, typescript strict check
      postcss.config.mjs          # @tailwindcss/postcss
      eslint.config.mjs           # ESLint flat config matching canonical packages/config/eslint/next.js rules
      tsconfig.json               # @/* -> ["./*", "./src/*"] + @buildx/* -> ["./src/adapters/*"]
      public/
        assets/                   # Existing 16 used PNG brand/UI assets + manifest
      src/
        env.ts                    # @t3-oss/env-nextjs + Zod validation matching BUILDX env contract
        proxy.ts                  # Next.js 16 proxy (replaces middleware.ts): Supabase session refresh + CSP nonce
        adapters/                 # Thin, replaceable @buildx/* package adapters for standalone operation
          analytics/
          auth/
          certificates/
          db/
          email/
          notifications/
          storage/
          ui/
          utils/
          validators/
        app/
          globals.css             # BuildX unified tokens + Tailwind v4
          layout.tsx              # Fonts, metadata, SSR Supabase diagnostics & session hydration
          loading.tsx
          not-found.tsx
          login/page.tsx          # Compatible login surface (Supabase sign-in + optional Portal redirect)
          forbidden/page.tsx      # Canonical 403 Staff access required view
          activate/[token]/page.tsx
          verify/[code]/page.tsx
          (console)/              # Canonical authenticated console layout group
            layout.tsx            # Console layout boundary
            loading.tsx
            error.tsx
            not-found.tsx
            page.tsx              # Dashboard
            approvals/page.tsx + [id]/page.tsx   # Canonical Approvals (shared Project Approvals module)
            projects/page.tsx + [id]/page.tsx    # Preserved Projects route alias
            students/page.tsx
            departments/page.tsx
            principals/page.tsx
            organizations/page.tsx + [id]/page.tsx
            events/
              page.tsx
              new/page.tsx
              registrations/page.tsx
              tasks/page.tsx
              certificates/page.tsx
              [id]/page.tsx
            certificates/page.tsx                # Canonical Certificates route alias
            tickets/page.tsx + [id]/page.tsx
            inbox/page.tsx + [id]/page.tsx       # Canonical Inbox bridge
            email/
              page.tsx
              templates/page.tsx                 # Canonical sub-route -> Email Templates tab
              settings/page.tsx                  # Canonical sub-route -> Email SMTP/Settings tab
            broadcasts/page.tsx                  # Canonical sub-route -> Bulk/Personalized Mail tab
            reports/page.tsx
            audit/page.tsx                       # Canonical Audit route
            logs/page.tsx                        # Preserved Logs alias
            settings/page.tsx
            roles/page.tsx                       # Canonical Roles -> Settings Access & Policies tab
            showcase/page.tsx                    # Canonical PlaceholderPage (schema-gated)
            taxonomy/page.tsx                    # Canonical PlaceholderPage (schema-gated)
            teams/page.tsx                       # Canonical PlaceholderPage (schema-gated)
            mentors/page.tsx                     # Canonical PlaceholderPage (schema-gated)
            content/page.tsx                     # Canonical PlaceholderPage (schema-gated)
            badges/page.tsx                      # Canonical PlaceholderPage (schema-gated)
            crm/page.tsx                         # Canonical PlaceholderPage (schema-gated)
            media/page.tsx                       # Media overview + schema-gated R2/media note
            integrations/page.tsx                # Canonical Integrations view (Settings Integrations)
            api-keys/page.tsx                    # Canonical PlaceholderPage (schema-gated)
            feature-flags/page.tsx               # Canonical PlaceholderPage (schema-gated)
            system/page.tsx                      # System diagnostics & cron/jobs status (schema-gated)
          api/
            cron/jobs/route.ts                   # Canonical cron dispatch endpoint (secret-guarded)
            webhooks/inbound/route.ts            # Canonical inbound webhook (410 until tables exist)
            webhooks/resend/route.ts             # Canonical Resend webhook (410 until tables exist)
            ... (all existing demo-admin /api/* endpoints preserved untouched in path)
        components/               # Moved from root components/
        context/                  # Moved from root context/
        hooks/                    # Moved from root hooks/
      lib/                        # Moved from root lib/ (actions/, queries/, config/, supabase/, email, events, certificates, tickets, organizations, spreadsheet, privacy, tests)
      types/                      # Moved from root types/ (buildx.ts, database.ts)
      tests/                      # Moved from root tests/ (fixtures/buildx-fixtures.ts)
```
