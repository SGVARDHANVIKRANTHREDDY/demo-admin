'use client';

import React, { useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input-primitives';
import { Toaster } from '@/components/ui/sonner';
import { useBuildX } from '@/context/BuildXContext';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { DocumentationModal } from '@/components/modals/DocumentationModal';
import { GlobalCommandPalette } from '@/components/modals/GlobalCommandPalette';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { state, route, activePageKey, isSignedOut, resumeSession } = useBuildX();
  const [password, setPassword] = useState('');
  const [signInError, setSignInError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-page', activePageKey);
  }, [activePageKey]);

  if (isSignedOut) {
    const platformName = state.settings.general.platformName || 'BuildX';
    const platformHandle = platformName.trim().toLowerCase() || 'buildx';
    const needsPassword = Boolean(state.hasCustomPassword);

    const handleSignIn = async (e: React.FormEvent) => {
      e.preventDefault();
      setSignInError('');
      setSigningIn(true);
      const res = await resumeSession(needsPassword ? password : undefined);
      setSigningIn(false);
      if (!res.ok) {
        setSignInError(res.error ?? 'Authentication failed.');
      } else {
        setPassword('');
      }
    };

    return (
      <div
        data-page={activePageKey}
        className="flex min-h-screen items-center justify-center bg-slate-50/70 p-4 text-slate-900"
      >
        <Card className="w-full max-w-md border-slate-200 shadow-xs">
          <CardContent className="space-y-5 px-6 py-8">
            <div className="space-y-2 text-center">
              <div
                className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold text-white"
                style={{ backgroundColor: 'var(--bx-accent)' }}
              >
                BX
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
                Signed out
              </h1>
              <p className="text-xs leading-relaxed text-slate-600">
                Your session for <span className="font-medium text-slate-900">Surya</span> (surya@
                {platformHandle}.edu) has ended on {platformName}.
              </p>
            </div>
            <form onSubmit={handleSignIn} className="space-y-4">
              {needsPassword && (
                <div className="space-y-1.5">
                  <Label htmlFor="signin-password" className="text-xs">
                    Admin password
                  </Label>
                  <Input
                    id="signin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (signInError) setSignInError('');
                    }}
                    placeholder="Enter your updated admin password"
                  />
                  {signInError && (
                    <p className="text-xs font-medium text-rose-600">{signInError}</p>
                  )}
                </div>
              )}
              <Button type="submit" disabled={signingIn} className="w-full gap-2 text-xs">
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Signing in…' : 'Return to Console'}
              </Button>
            </form>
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
          <motion.div
            key={route}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        </main>
      </div>
      <GlobalCommandPalette />
      <DocumentationModal />
      <Toaster position="bottom-right" />
    </div>
  );
}
