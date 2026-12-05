import React from 'react';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Toaster } from '@/components/ui/sonner';
import { useBuildX } from '../context/BuildXContext';
import { Sidebar } from './layout/Sidebar';
import { TopBar } from './layout/TopBar';
import { GlobalCommandPalette } from './modals/GlobalCommandPalette';
import { DocumentationModal } from './modals/DocumentationModal';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { state, activePageKey, isSignedOut, resumeSession } = useBuildX();

  if (isSignedOut) {
    const platformName = state.settings.general.platformName || 'BuildX';
    const platformHandle = platformName.trim().toLowerCase() || 'buildx';
    return (
      <div
        data-page={activePageKey}
        className="flex min-h-screen items-center justify-center bg-slate-50/70 p-4 text-slate-900"
      >
        <Card className="w-full max-w-md border-slate-200 shadow-xs">
          <CardContent className="space-y-5 px-6 py-8 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white">
              BX
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
                Signed out
              </h1>
              <p className="text-xs leading-relaxed text-slate-600">
                Your session for <span className="font-medium text-slate-900">Surya</span> (surya@
                {platformHandle}.edu) has ended on {platformName}.
              </p>
            </div>
            <Button type="button" onClick={resumeSession} className="w-full gap-2 text-xs">
              <LogIn className="h-3.5 w-3.5" />
              Return to Console
            </Button>
          </CardContent>
        </Card>
        <Toaster position="bottom-right" />
      </div>
    );
  }

  return (
    <div
      data-page={activePageKey}
      className="flex min-h-screen bg-slate-50/70 text-slate-900"
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 lg:px-8">
          {children}
        </main>
      </div>
      <GlobalCommandPalette />
      <DocumentationModal />
      <Toaster position="bottom-right" />
    </div>
  );
}

