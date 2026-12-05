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
    if (route === '/reports') return [base, { label: 'Reports & Analytics' }];
    if (route === '/logs') return [base, { label: 'Audit Logs' }];
    if (route === '/email') return [base, { label: 'Email Management' }];
    if (route === '/settings') return [base, { label: 'Platform Settings' }];
    return [base, { label: 'Page not found' }];
  }, [route, state.projects]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
      <div className="flex h-14 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="shrink-0 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </Button>
          <div role="search" className="min-w-0 flex-1 max-w-md overflow-hidden">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Search BuildX"
              className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 sm:px-3 text-left text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-[var(--bx-accent)] cursor-pointer"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate sm:hidden">Search BuildX…</span>
                <span className="hidden truncate sm:inline">
                  Search modules, students, projects…
                </span>
              </span>
              <kbd className="hidden shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline-block">
                ⌘K
              </kbd>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Popover open={notifOpen} onOpenChange={setNotifOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Notifications, ${unreadCount} unread`}
                  className="relative"
                />
              }
            >
              <Bell className="h-4 w-4 text-slate-600" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-0">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <span className="text-xs font-semibold text-slate-900">
                  Notifications ({unreadCount} unread)
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--bx-accent-soft-text)] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Mark all read
                  </button>
                )}
              </div>
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {state.notifications.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(n.id);
                        setNotifOpen(false);
                        navigate(n.targetRoute);
                      }}
                      className={`flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-slate-50 cursor-pointer ${
                        n.read ? 'opacity-70' : 'bg-[var(--bx-surface-tint)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                        <span className="shrink-0 text-[11px] text-slate-400">{n.timeLabel}</span>
                      </div>
                      <p className="text-xs text-slate-600">{n.description}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Open profile menu"
                  className="h-auto gap-2.5 px-2 py-1 text-left"
                />
              }
            >
              <AvatarMonogram name="Surya" tone="accent" size="sm" />
              <span className="hidden min-w-0 sm:block">
                <span className="block truncate text-xs font-semibold text-slate-900">
                  Surya
                </span>
                <span className="block truncate text-[11px] font-normal text-slate-500">
                  {activeRole}
                </span>
              </span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <div className="px-2.5 py-2">
                <p className="text-xs font-semibold text-slate-900">Surya</p>
                <p className="text-[11px] text-slate-500">
                  surya@{state.settings.general.platformName.toLowerCase()}.edu
                </p>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Preview Role Context</DropdownMenuLabel>
                {state.roles.map((r) => (
                  <DropdownMenuItem
                    key={r.id}
                    onClick={() => setActiveRolePreview(r.id)}
                    className="justify-between text-xs"
                  >
                    <span>{r.name}</span>
                    {state.activeRolePreview === r.id && (
                      <Check className="h-3.5 w-3.5 text-[var(--bx-accent)]" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/email')} className="text-xs">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                Email Management
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')} className="text-xs">
                <Settings className="h-3.5 w-3.5 text-slate-400" />
                Platform Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDocsModalOpen(true)} className="text-xs">
                <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                Admin Guide
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={resetWorkspaceData}
                className="text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Workspace Data
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={signOut}
                className="text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex h-10 items-center border-t border-slate-100 bg-slate-50/70 px-4 sm:px-6 lg:px-8">
        <Breadcrumb>
          <BreadcrumbList className="text-xs">
            {crumbs.map((c, idx) => {
              const isLast = idx === crumbs.length - 1;
              return (
                <React.Fragment key={`${c.label}-${idx}`}>
                  {idx > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem>
                    {c.path && !isLast ? (
                      <BreadcrumbLink
                        href={c.path}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(c.path!);
                        }}
                      >
                        {c.label}
                      </BreadcrumbLink>
                    ) : (
                      <BreadcrumbPage className="font-medium text-slate-900">
                        {c.label}
                      </BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                </React.Fragment>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
    </header>
  );
}
