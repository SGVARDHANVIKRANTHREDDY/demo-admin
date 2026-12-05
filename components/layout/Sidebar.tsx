'use client';

import React from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Building2,
  FileCheck2,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Mail,
  ScrollText,
  Settings,
  UserCheck,
} from 'lucide-react';
import { Separator } from '@/components/ui/input-primitives';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useBuildX } from '@/context/BuildXContext';
import { computeDashboardMetrics, countMailboxFolders } from '@/lib/analytics';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function Sidebar() {
  const {
    state,
    route,
    mobileNavOpen,
    setMobileNavOpen,
    setDocsModalOpen,
  } = useBuildX();
  const metrics = computeDashboardMetrics(state);
  const mailboxCounts = countMailboxFolders(state.mailbox ?? []);

  const mainMenu: NavItem[] = [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/students', label: 'Students & Accounts', icon: GraduationCap },
    { path: '/departments', label: 'Departments & HODs', icon: Building2 },
    { path: '/principals', label: 'Principal Accounts', icon: UserCheck },
    {
      path: '/projects',
      label: 'Project Approvals',
      icon: FileCheck2,
      badge: metrics.pendingApprovals,
    },
  ];

  const systemMenu: NavItem[] = [
    { path: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
    { path: '/logs', label: 'Audit Logs', icon: ScrollText },
    {
      path: '/email',
      label: 'Email Management',
      icon: Mail,
      badge: mailboxCounts.inboxUnread,
    },
    { path: '/settings', label: 'Platform Settings', icon: Settings },
  ];

  const isActive = (path: string) => {
    if (path === '/') return route === '/';
    return route === path || route.startsWith(`${path}/`);
  };

  const renderNavLink = (item: NavItem) => {
    const active = isActive(item.path);
    const Icon = item.icon;
    return (
      <li key={item.path}>
        <Link
          href={item.path}
          prefetch={false}
          onClick={() => setMobileNavOpen(false)}
          aria-current={active ? 'page' : undefined}
          className={`group flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
            active
              ? 'bg-[var(--bx-accent-soft)] text-[var(--bx-accent-soft-text)] font-semibold'
              : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Icon
              className={`h-4 w-4 shrink-0 transition-colors ${
                active
                  ? 'text-[var(--bx-accent)]'
                  : 'text-slate-400 group-hover:text-slate-700'
              }`}
            />
            <span className="truncate">{item.label}</span>
          </span>
          {typeof item.badge === 'number' && item.badge > 0 && (
            <span
              className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums ${
                active
                  ? 'bg-[var(--bx-accent)] text-white'
                  : 'border border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {item.badge}
            </span>
          )}
        </Link>
      </li>
    );
  };

  const sidebarContent = (
    <div className="flex h-full w-64 flex-col bg-white text-slate-700">
      <div className="flex h-14 items-center px-4">
        <Link
          href="/"
          prefetch={false}
          onClick={() => setMobileNavOpen(false)}
          aria-label="BuildX Admin Console"
          className="flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--bx-accent)]"
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-xs font-bold text-white transition-colors"
            style={{ backgroundColor: 'var(--bx-accent)' }}
          >
            BX
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-sm font-semibold text-slate-900">
              {state.settings.general.platformName}
            </span>
            <span className="block truncate text-[11px] text-slate-500">
              Admin Console
            </span>
          </span>
        </Link>
      </div>

      <Separator />

      <nav aria-label="Main navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <div>
          <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400">
            Workspace
          </p>
          <ul className="space-y-0.5">{mainMenu.map(renderNavLink)}</ul>
        </div>
        <Separator />
        <div>
          <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400">
            Administration
          </p>
          <ul className="space-y-0.5">{systemMenu.map(renderNavLink)}</ul>
        </div>
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <HelpCircle className="h-4 w-4 text-[var(--bx-accent)]" />
            <span>Need help?</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Browse the admin guide for {state.settings.general.platformName}.
          </p>
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setDocsModalOpen(true);
            }}
            className="mt-2 inline-flex items-center text-xs font-medium text-[var(--bx-accent-soft-text)] hover:underline whitespace-nowrap cursor-pointer"
          >
            Open documentation →
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64">
        {sidebarContent}
      </aside>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-64 bg-white p-0 sm:max-w-64" showCloseButton>
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          {sidebarContent}
        </SheetContent>
      </Sheet>
    </>
  );
}
