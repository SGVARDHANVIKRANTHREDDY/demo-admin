'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Mail,
  ScrollText,
  Settings,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useBuildX } from '@/context/BuildXContext';
import { computeDashboardMetrics, countMailboxFolders } from '@/lib/analytics';
import type { TicketQueueTab } from '@/types/buildx';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface TicketSubItem {
  queue: TicketQueueTab;
  label: string;
  href: string;
}

const TICKET_SUBMENU_ITEMS: TicketSubItem[] = [
  { queue: 'all', label: 'All Tickets', href: '/tickets?queue=all' },
  { queue: 'unassigned', label: 'Unassigned Tickets', href: '/tickets?queue=unassigned' },
  { queue: 'project-reviews', label: 'Project Reviews', href: '/tickets?queue=project-reviews' },
  { queue: 'student-support', label: 'Student Support', href: '/tickets?queue=student-support' },
  { queue: 'team-requests', label: 'Team Requests', href: '/tickets?queue=team-requests' },
  { queue: 'closed-revived', label: 'Closed / Revived Tickets', href: '/tickets?queue=closed-revived' },
];

function SidebarInner() {
  const {
    state,
    route,
    mobileNavOpen,
    setMobileNavOpen,
    setDocsModalOpen,
  } = useBuildX();
  const searchParams = useSearchParams();

  const isTicketsRoute = route === '/tickets' || route.startsWith('/tickets/');
  const currentScopeKey = isTicketsRoute ? 'tickets' : 'other';
  const [ticketToggle, setTicketToggle] = useState<{
    scopeKey: 'tickets' | 'other';
    open: boolean;
  } | null>(null);

  const isTicketMenuExpanded =
    ticketToggle && ticketToggle.scopeKey === currentScopeKey
      ? ticketToggle.open
      : isTicketsRoute;

  const activeTicketQueue = (() => {
    if (route !== '/tickets') return null;
    const param = searchParams.get('queue') as TicketQueueTab | null;
    if (param && TICKET_SUBMENU_ITEMS.some((item) => item.queue === param)) {
      return param;
    }
    return 'all';
  })();

  const metrics = computeDashboardMetrics(state);
  const mailboxCounts = countMailboxFolders(state.mailbox ?? []);
  const activeTicketsCount = state.ticketStats
    ? Math.max(0, state.ticketStats.total - state.ticketStats.closed)
    : 0;
  const isStudent = state.currentUser?.role === 'student';

  const mainMenu: NavItem[] = isStudent
    ? [
        {
          path: '/tickets',
          label: 'My Support & Tickets',
          icon: Ticket,
          badge: activeTicketsCount,
        },
        {
          path: '/projects',
          label: 'My Projects',
          icon: FileCheck2,
        },
      ]
    : [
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

  const systemMenu: NavItem[] = isStudent
    ? []
    : [
        { path: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
        { path: '/logs', label: 'Audit Logs', icon: ScrollText },
        {
          path: '/email',
          label: 'Email Management',
          icon: Mail,
          badge: mailboxCounts.inboxUnread,
        },
        {
          path: '/tickets',
          label: 'Ticket Management',
          icon: Ticket,
          badge: activeTicketsCount,
        },
        { path: '/settings', label: 'Platform Settings', icon: Settings },
      ];

  const isActive = (path: string) => {
    if (path === '/') return route === '/';
    return route === path || route.startsWith(`${path}/`);
  };

  const renderTicketExpandableItem = (item: NavItem) => {
    const active = isActive(item.path);
    const Icon = item.icon;

    return (
      <li key={item.path}>
        <div
          className={`group flex items-center justify-between gap-1 rounded-xl pr-1.5 transition-colors duration-150 ${
            active
              ? 'bg-white/12 text-white ring-1 ring-white/15'
              : 'text-slate-400 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Link
            href="/tickets"
            prefetch={false}
            onClick={() => {
              setTicketToggle({ scopeKey: 'tickets', open: true });
              setMobileNavOpen(false);
            }}
            aria-current={active ? 'page' : undefined}
            className="flex min-w-0 flex-1 items-center justify-between gap-2.5 py-2.5 pl-3 text-[13px] whitespace-nowrap"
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

          <button
            type="button"
            onClick={() =>
              setTicketToggle({
                scopeKey: currentScopeKey,
                open: !isTicketMenuExpanded,
              })
            }
            aria-expanded={isTicketMenuExpanded}
            aria-controls="ticket-management-submenu"
            aria-label={
              isTicketMenuExpanded
                ? 'Collapse Ticket Management submenu'
                : 'Expand Ticket Management submenu'
            }
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              active
                ? 'text-slate-200 hover:bg-white/10 hover:text-white'
                : 'text-slate-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isTicketMenuExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        </div>

        {isTicketMenuExpanded && (
          <ul
            id="ticket-management-submenu"
            aria-label="Ticket Management sections"
            className="mt-1 ml-5 space-y-0.5 border-l border-white/10 pl-3"
          >
            {TICKET_SUBMENU_ITEMS.map((sub) => {
              const subActive = activeTicketQueue === sub.queue;
              return (
                <li key={sub.queue}>
                  <Link
                    href={sub.href}
                    prefetch={false}
                    onClick={() => setMobileNavOpen(false)}
                    aria-current={subActive ? 'page' : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] transition-colors duration-150 whitespace-nowrap ${
                      subActive
                        ? 'bg-white/10 font-semibold text-white'
                        : 'font-medium text-slate-400 hover:bg-white/5 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                        subActive ? 'bg-[var(--bx-accent)]' : 'bg-slate-600'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{sub.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  const renderNavLink = (item: NavItem) => {
    if (item.path === '/tickets' && !isStudent) {
      return renderTicketExpandableItem(item);
    }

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
    <div className="flex h-full min-h-0 w-64 flex-col bg-[#0f172a] text-white">
      {/* Brand */}
      <div className="flex h-[72px] shrink-0 items-center gap-3 border-b border-white/10 px-5">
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
        className="bx-no-scrollbar flex-1 min-h-0 space-y-6 overflow-y-auto px-3.5 py-6"
      >
        <div>
          <p className="mb-2.5 px-3 text-[11px] font-medium text-slate-400">
            Workspace
          </p>
          <ul className="space-y-1">{mainMenu.map(renderNavLink)}</ul>
        </div>
        {systemMenu.length > 0 && (
          <div>
            <p className="mb-2.5 px-3 text-[11px] font-medium text-slate-400">
              Administration
            </p>
            <ul className="space-y-1">{systemMenu.map(renderNavLink)}</ul>
          </div>
        )}
      </nav>

      {/* Help Section */}
      <div className="shrink-0 border-t border-white/10 p-4">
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

export function Sidebar() {
  return (
    <Suspense fallback={<aside className="hidden w-64 shrink-0 border-r border-slate-800 bg-[#0f172a] lg:block" />}>
      <SidebarInner />
    </Suspense>
  );
}
