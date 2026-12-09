'use client';

import React, { useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  LogOut,
  Mail,
  Menu,
  RotateCcw,
  Search,
  Settings,
} from 'lucide-react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useBuildX } from '@/context/BuildXContext';
import { AvatarMonogram } from '@/components/common/UiPrimitives';

interface Crumb {
  label: string;
  path?: string;
}

export function TopBar() {
  const {
    state,
    route,
    navigate,
    setCommandPaletteOpen,
    setDocsModalOpen,
    setMobileNavOpen,
    markNotificationRead,
    markAllNotificationsRead,
    setActiveRolePreview,
    resetWorkspaceData,
    signOut,
  } = useBuildX();

  const [notifOpen, setNotifOpen] = useState(false);

  const unreadCount = state.notifications.filter((n) => !n.read).length;
  const activeRole =
    state.roles.find((r) => r.id === state.activeRolePreview)?.name ?? 'Super Admin';

  const crumbs: Crumb[] = useMemo(() => {
    const base: Crumb = { label: 'Home', path: '/' };
    if (route === '/') return [base, { label: 'Dashboard' }];
    if (route === '/students') return [base, { label: 'Students & Accounts' }];
    if (route === '/departments') return [base, { label: 'Departments & HODs' }];
    if (route === '/principals') return [base, { label: 'Principal Accounts' }];
    if (route === '/projects') return [base, { label: 'Project Approvals' }];
    if (route.startsWith('/projects/')) {
      const id = route.slice('/projects/'.length);
      const proj = state.projects.find((p) => p.id === id);
      return [
        base,
        { label: 'Project Approvals', path: '/projects' },
        { label: proj ? proj.code : id },
      ];
    }
    if (route === '/events' || route.startsWith('/events/')) {
      return [base, { label: 'Event Management' }];
    }
    if (route === '/reports') return [base, { label: 'Reports & Analytics' }];
    if (route === '/logs') return [base, { label: 'Audit Logs' }];
    if (route === '/email') return [base, { label: 'Email Management' }];
    if (route === '/settings') return [base, { label: 'Platform Settings' }];
    return [base, { label: 'Page not found' }];
  }, [route, state.projects]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
      {/* Primary Bar */}
      <div className="flex min-h-[72px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Search Trigger */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="h-10 w-10 shrink-0 rounded-lg lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div role="search" className="w-full max-w-[460px]">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label={`Search ${state.settings.general.platformName}`}
              className="group flex h-10 w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-left transition-colors hover:border-[var(--bx-accent-border)] hover:bg-white focus-visible:outline-2 focus-visible:outline-[var(--bx-accent)] cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Search className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[var(--bx-accent)]" />
                <span className="truncate text-[13px] text-slate-500">
                  <span className="sm:hidden">Search {state.settings.general.platformName}...</span>
                  <span className="hidden sm:inline">
                    Search students, projects, events, or modules...
                  </span>
                </span>
              </span>
              <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 sm:inline-block">
                Ctrl K
              </kbd>
            </button>
          </div>
        </div>

        {/* Utility Actions */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {/* Notifications */}
          <Popover open={notifOpen} onOpenChange={setNotifOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Notifications, ${unreadCount} unread`}
                  className="relative h-10 w-10 rounded-lg text-slate-600 hover:bg-slate-100"
                />
              }
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span
                  className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-md px-1 text-[10px] font-bold text-white ring-2 ring-white tabular-nums"
                  style={{ backgroundColor: 'var(--bx-accent)' }}
                >
                  {unreadCount}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[340px] rounded-xl p-0 shadow-lg">
              <div className="flex items-center justify-between border-b px-4 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Notifications</h3>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {unreadCount} unread updates
                  </p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[var(--bx-accent-soft-text)] hover:bg-[var(--bx-accent-soft)] cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                )}
              </div>
              <ul className="max-h-[340px] divide-y overflow-y-auto">
                {state.notifications.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(n.id);
                        setNotifOpen(false);
                        navigate(n.targetRoute);
                      }}
                      className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-[var(--bx-surface-tint)] cursor-pointer ${
                        n.read ? 'bg-white' : 'bg-[var(--bx-surface-tint)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {n.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {n.timeLabel}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {n.description}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
              {state.notifications.length === 0 && (
                <p className="px-4 py-8 text-center text-xs text-slate-500">
                  No notifications yet.
                </p>
              )}
            </PopoverContent>
          </Popover>

          <div className="hidden h-7 w-px bg-slate-200 sm:block" />

          {/* Admin Profile */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Open profile menu"
                  className="h-auto gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 sm:px-2.5"
                />
              }
            >
              <AvatarMonogram name="Surya" tone="accent" size="sm" />
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[110px] truncate text-xs font-semibold text-slate-900">
                  Surya
                </span>
                <span className="block max-w-[130px] truncate text-[11px] text-slate-500">
                  {activeRole}
                </span>
              </span>
              <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 rounded-xl p-2 shadow-lg">
              <div className="flex items-center gap-3 px-2 py-2.5">
                <AvatarMonogram name="Surya" tone="accent" size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">Surya</p>
                  <p className="truncate text-xs text-slate-500">
                    surya@{state.settings.general.platformName.toLowerCase()}.edu
                  </p>
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[11px] font-medium text-slate-500">
                  Preview role context
                </DropdownMenuLabel>
                {state.roles.map((r) => (
                  <DropdownMenuItem
                    key={r.id}
                    onClick={() => setActiveRolePreview(r.id)}
                    className={`justify-between rounded-lg text-xs ${
                      state.activeRolePreview === r.id
                        ? 'bg-[var(--bx-accent-soft)] font-semibold text-[var(--bx-accent-soft-text)]'
                        : 'text-slate-600'
                    }`}
                  >
                    <span>{r.name}</span>
                    {state.activeRolePreview === r.id && (
                      <Check className="h-4 w-4 text-[var(--bx-accent)]" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/email')} className="rounded-lg text-xs">
                <Mail className="mr-2 h-4 w-4 text-slate-400" />
                Email Management
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')} className="rounded-lg text-xs">
                <Settings className="mr-2 h-4 w-4 text-slate-400" />
                Platform Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDocsModalOpen(true)} className="rounded-lg text-xs">
                <BookOpen className="mr-2 h-4 w-4 text-slate-400" />
                Admin Guide
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={resetWorkspaceData} className="rounded-lg text-xs">
                <RotateCcw className="mr-2 h-4 w-4" />
                Reset Workspace Data
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={signOut} className="rounded-lg text-xs">
                <LogOut className="mr-2 h-4 w-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Breadcrumbs */}
      <div className="flex min-h-[40px] items-center border-t border-slate-100 bg-slate-50/70 px-4 sm:px-6 lg:px-8">
        <Breadcrumb>
          <BreadcrumbList className="gap-2 text-xs">
            {crumbs.map((c, idx) => {
              const isLast = idx === crumbs.length - 1;
              return (
                <React.Fragment key={`${c.label}-${idx}`}>
                  {idx > 0 && <BreadcrumbSeparator className="text-slate-300" />}
                  <BreadcrumbItem>
                    {c.path && !isLast ? (
                      <BreadcrumbLink
                        href={c.path}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(c.path!);
                        }}
                        className="font-medium text-slate-500 hover:text-[var(--bx-accent-soft-text)]"
                      >
                        {c.label}
                      </BreadcrumbLink>
                    ) : (
                      <BreadcrumbPage className="font-semibold text-slate-900">
                        {c.label}
                      </BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                </React.Fragment>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
        <span className="ml-auto hidden text-xs text-slate-500 md:block">
          Role: <span className="font-medium text-slate-700">{activeRole}</span>
        </span>
      </div>
    </header>
  );
}
