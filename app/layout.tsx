import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';
import { BuildXProvider } from '@/context/BuildXContext';
import { resolveCurrentSession } from '@/lib/auth';
import { createEmptyBuildXState } from '@/lib/config/platform';
import { getPublicBuildXState } from '@/lib/server-store';
import { getSupabaseDiagnostics, SupabaseConfigError } from '@/lib/supabase/env';
import './globals.css';

export const metadata: Metadata = {
  title: 'BuildX Admin Console',
  description:
    'Institutional SaaS platform for managing student accounts, academic departments, project approvals, ticket management, audit trails, email campaigns, analytics, and role-based access control.',
  openGraph: {
    title: 'BuildX Admin Console',
    description:
      'Institutional SaaS platform for managing student accounts, academic departments, project approvals, ticket management, audit trails, email campaigns, analytics, and role-based access control.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BuildX Admin Console',
    description:
      'Institutional SaaS platform for managing student accounts, academic departments, project approvals, ticket management, audit trails, email campaigns, analytics, and role-based access control.',
  },
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const diag = getSupabaseDiagnostics();

  let initialSignedOut = true;
  let initialAuthState: 'authenticated' | 'signed_out' | 'missing_profile' | 'inactive_profile' =
    'signed_out';
  let initialAuthEmail: string | undefined;
  let initialState = createEmptyBuildXState();
  let configError: { message: string; missingVars: string[] } | null = null;

  if (!diag.publicConfigured) {
    configError = {
      message:
        'Supabase configuration is required for BuildX-admin. Set the environment variables below in demo-admin/.env.local and restart the server.',
      missingVars: diag.missingAdminVars,
    };
  } else {
    try {
      const session = await resolveCurrentSession();
      initialSignedOut = session.signedOut || !session.user;
      initialAuthState =
        session.authState ?? (initialSignedOut ? 'signed_out' : 'authenticated');
      initialAuthEmail = session.authEmail;
      initialState = await getPublicBuildXState(session.user);
    } catch (err) {
      if (err instanceof SupabaseConfigError) {
        configError = {
          message: err.message,
          missingVars: err.missingVars,
        };
      } else {
        initialSignedOut = true;
        initialState = createEmptyBuildXState();
      }
    }
  }

  return (
    <html lang="en" data-page="dashboard">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
        />
      </head>
      <body className="bg-slate-50 text-slate-900 antialiased" suppressHydrationWarning>
        {configError ? (
          <main className="flex min-h-screen items-center justify-center bg-[#f4f7fc] p-6">
            <section className="w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-8 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                BuildX-admin · Backend Configuration Required
              </p>
              <h1 className="mt-2 font-display text-2xl font-bold text-slate-900">
                Supabase Connection Not Configured
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{configError.message}</p>
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">
                  Missing environment variables in <code className="font-mono">demo-admin/.env.local</code>:
                </p>
                <ul className="mt-2 space-y-1 font-mono text-xs text-rose-700">
                  {configError.missingVars.map((v) => (
                    <li key={v}>• {v}</li>
                  ))}
                </ul>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Copy <code className="font-mono">.env.example</code> to{' '}
                <code className="font-mono">.env.local</code>, populate credentials for your{' '}
                <strong>BuildX-admin</strong> Supabase project, run database migrations, and restart
                the server. SQLite fallback is disabled.
              </p>
            </section>
          </main>
        ) : (
          <BuildXProvider
            initialState={initialState}
            initialSignedOut={initialSignedOut}
            initialAuthState={initialAuthState}
            initialAuthEmail={initialAuthEmail}
          >
            <AppShell>{children}</AppShell>
          </BuildXProvider>
        )}
      </body>
    </html>
  );
}
