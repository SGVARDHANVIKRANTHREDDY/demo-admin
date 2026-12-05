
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
          className={`group flex items-center justify-between gap-3 rounded-xl px-3 py-3 text-[13px] transition-all duration-200 ${
            active
              ? 'bg-blue-500/15 text-white shadow-sm ring-1 ring-blue-400/20'
              : 'text-slate-400 hover:bg-white/5 hover:text-white'
          }`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <Icon
              className={`h-[18px] w-[18px] shrink-0 ${
                active
                  ? 'text-blue-400'
                  : 'text-slate-500 group-hover:text-slate-200'
              }`}
            />
            <span className="truncate font-medium">{item.label}</span>
          </span>

          {typeof item.badge === 'number' && item.badge > 0 && (
            <span
              className={`flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[10px] font-bold ${
                active
                  ? 'bg-blue-500 text-white'
                  : 'bg-amber-500/15 text-amber-400'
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
    <div className="flex h-full w-64 flex-col bg-[#111827] text-white">

      {/* Brand */}
      <div className="flex h-[76px] items-center gap-3 border-b border-white/10 px-5">
        <Link
          href="/"
          prefetch={false}
          onClick={() => setMobileNavOpen(false)}
          aria-label="BuildX Admin Console"
          className="flex min-w-0 items-center gap-3"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white shadow-lg shadow-blue-900/30">
            BX
          </span>

          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold tracking-wide text-white">
              {state.settings.general.platformName}
            </span>
            <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">
              Admin Console
            </span>
          </span>
        </Link>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Main navigation"
        className="flex-1 space-y-7 overflow-y-auto px-4 py-7"
      >
        <div>
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Workspace
          </p>
          <ul className="space-y-1.5">
            {mainMenu.map(renderNavLink)}
          </ul>
        </div>

        <div>
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Administration
          </p>
          <ul className="space-y-1.5">
            {systemMenu.map(renderNavLink)}
          </ul>
        </div>
      </nav>

      {/* Help Section */}
      <div className="border-t border-white/10 p-4">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-blue-400" />
            <span className="text-xs font-semibold text-white">
              Need help?
            </span>
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Browse the admin guide for {state.settings.general.platformName}.
          </p>

          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setDocsModalOpen(true);
            }}
            className="mt-3 text-xs font-semibold text-blue-400 transition-colors hover:text-blue-300"
          >
            Open documentation →
          </button>
        </div>

        <p className="mt-4 text-center text-[10px] text-slate-600">
          BuildX Admin Platform
        </p>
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
          className="w-64 border-slate-800 bg-[#111827] p-0 sm:max-w-64"
          showCloseButton
        >
          <SheetTitle className="sr-only">
            Navigation menu
          </SheetTitle>
          {sidebarContent}
        </SheetContent>
      </Sheet>
    </>
  );
}
