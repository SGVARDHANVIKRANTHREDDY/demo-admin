'use client';

import React from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Building2,
  CalendarRange,
  FileCheck2,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Mail,
  ScrollText,
  Settings,
  UserCheck,
} from 'lucide-react';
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
    {
      path: '/events',
      label: 'Event Management',
      icon: CalendarRange,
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
          className={`group flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-[13px] transition-colors duration-150 whitespace-nowrap ${
            active
              ? 'bg-white/12 text-white ring-1 ring-white/15'
              : 'text-slate-400 hover:bg-white/5 hover:text-white'
          }`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors"
              style={
                active
                  ? { backgroundColor: 'var(--bx-accent)', color: '#ffffff' }
                  : undefined
              }
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                }`}
              />
            </span>
            <span className="truncate font-medium">{item.label}</span>
          </span>
          {typeof item.badge === 'number' && item.badge > 0 && (
            <span
              className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums ${
                active
                  ? 'bg-white text-slate-900'
                  : 'bg-white/10 text-slate-200'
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
    <div className="flex h-full w-64 flex-col bg-[#0f172a] text-white">
      {/* Brand */}
      <div className="flex h-[72px] items-center gap-3 border-b border-white/10 px-5">
        <Link
          href="/"
          prefetch={false}
          onClick={() => setMobileNavOpen(false)}
          aria-label={`${state.settings.general.platformName} Admin Console`}
          className="flex min-w-0 items-center gap-3"
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white transition-colors"
            style={{ backgroundColor: 'var(--bx-accent)' }}
          >
            BX
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-[15px] font-bold tracking-tight text-white">
              {state.settings.general.platformName}
            </span>
            <span className="block text-[11px] font-medium text-slate-400">
              Admin Console
            </span>
          </span>
        </Link>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Main navigation"
        className="flex-1 space-y-6 overflow-y-auto px-3.5 py-6"
      >
        <div>
          <p className="mb-2.5 px-3 text-[11px] font-medium text-slate-400">
            Workspace
          </p>
          <ul className="space-y-1">{mainMenu.map(renderNavLink)}</ul>
        </div>
        <div>
          <p className="mb-2.5 px-3 text-[11px] font-medium text-slate-400">
            Administration
          </p>
          <ul className="space-y-1">{systemMenu.map(renderNavLink)}</ul>
        </div>
      </nav>

      {/* Help Section */}
      <div className="border-t border-white/10 p-4">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-slate-300" />
            <span className="text-xs font-semibold text-white">
              Need help?
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            Browse the administrator guide for {state.settings.general.platformName}.
          </p>
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setDocsModalOpen(true);
            }}
            className="mt-2.5 text-xs font-semibold text-white/90 underline-offset-2 transition-colors hover:text-white hover:underline cursor-pointer"
          >
            Open documentation →
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden shrink-0 border-r border-slate-800 lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64">
        {sidebarContent}
      </aside>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent
          side="left"
          className="w-64 border-slate-800 bg-[#0f172a] p-0 sm:max-w-64"
          showCloseButton
        >
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          {sidebarContent}
        </SheetContent>
      </Sheet>
    </>
  );
}
