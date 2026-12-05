import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { AppShell } from '@/components/AppShell';
import { BuildXProvider } from '@/context/BuildXContext';
import { verifySessionToken } from '@/lib/auth';
import { getPublicBuildXState } from '@/lib/server-store';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-plus-jakarta',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: 'BuildX Admin Console',
  description:
    'Institutional SaaS platform for managing student accounts, academic departments, project approvals, audit trails, email campaigns, analytics, and role-based access control.',
  openGraph: {
    title: 'BuildX Admin Console',
    description:
      'Institutional SaaS platform for managing student accounts, academic departments, project approvals, audit trails, email campaigns, analytics, and role-based access control.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BuildX Admin Console',
    description:
      'Institutional SaaS platform for managing student accounts, academic departments, project approvals, audit trails, email campaigns, analytics, and role-based access control.',
  },
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('buildx_session')?.value;
  const session = verifySessionToken(sessionCookie);
  const initialSignedOut = session ? session.signedOut : false;
  const initialState = await getPublicBuildXState();

  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
      data-page="dashboard"
    >
      <body className="bg-slate-50 text-slate-900 antialiased" suppressHydrationWarning>
        <BuildXProvider initialState={initialState} initialSignedOut={initialSignedOut}>
          <AppShell>{children}</AppShell>
        </BuildXProvider>
      </body>
    </html>
  );
}
