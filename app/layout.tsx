import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { AppShell } from '@/components/AppShell';
import { BuildXProvider } from '@/context/BuildXContext';
import { resolveSessionFromToken, SESSION_COOKIE_NAME } from '@/lib/auth';
import { getPublicBuildXState } from '@/lib/server-store';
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
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = resolveSessionFromToken(sessionCookie);
  const initialSignedOut = session.signedOut || !session.user;
  const initialState = await getPublicBuildXState(session.user);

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
        <BuildXProvider initialState={initialState} initialSignedOut={initialSignedOut}>
          <AppShell>{children}</AppShell>
        </BuildXProvider>
      </body>
    </html>
  );
}
