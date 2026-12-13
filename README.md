# BuildX Admin Console

Institutional administration portal for BuildX (`demo-admin`), built with Next.js App Router, React 19, TypeScript, Tailwind CSS v4, and Supabase PostgreSQL + Supabase Auth.

## Run Locally

**Prerequisites:** Node.js 24+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables by copying `.env.example` to `.env.local` and adding your `BuildX-admin` Supabase credentials (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, server-only `SUPABASE_SERVICE_ROLE_KEY`).
   - Full database migration, RLS, and SQLite import instructions are in [SUPABASE_INTEGRATION.md](./SUPABASE_INTEGRATION.md).
3. Run the development server:
   ```bash
   npm run dev
   ```
