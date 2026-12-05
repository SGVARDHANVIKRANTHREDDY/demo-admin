import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Download,
  Eye,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useBuildX } from '../context/BuildXContext';
import type { AuditActionType, AuditLogEntry, AuditLogScope } from '../types/buildx';
import {
  type AuditTimelinePreset,
  countAuditLogScopes,
  exportAuditLogsCsv,
  filterAuditLogs,
} from '../utils/analytics';
import { AvatarMonogram, EmptyState, Pagination, StatusTag } from '../components/common/UiPrimitives';

const PAGE_SIZE = 10;

const ACTION_OPTIONS: ('all' | AuditActionType)[] = [
  'all',
  'Approved',
  'Rejected',
  'Revision Required',
  'Under Review',
  'Submitted',
  'Comment Added',
  'Project Updated',
  'Account Updated',
  'Settings Updated',
  'Email Sent',
  'Access & Roles',
];

function formatScopeLabel(scope: AuditLogScope): string {
  if (scope === 'student') return 'Student Logs';
  if (scope === 'admin') return 'Admin Logs';
  return 'Principal & HOD Logs';
}

export function AuditLogsPage() {
  const { state, navigate, showToast } = useBuildX();

  const [scopeTab, setScopeTab] = useState<'all' | AuditLogScope>('all');
  const [leadershipRole, setLeadershipRole] = useState<'all' | 'Principal' | 'HOD'>('all');
  const [query, setQuery] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditActionType>('all');
  const [projectId, setProjectId] = useState('all');
  const [departmentCode, setDepartmentCode] = useState('all');
  const [timelinePreset, setTimelinePreset] = useState<AuditTimelinePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toDate, setToDate] = useState('');
  const [toTime, setToTime] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const scopeCounts = useMemo(() => countAuditLogScopes(state.auditLogs), [state.auditLogs]);

  const filtered = useMemo(
    () =>
      filterAuditLogs(state.auditLogs, {
        scope: scopeTab,
        leadershipRole,
        query,
        action: actionFilter,
        projectId,
        departmentCode,
        timelinePreset,
        fromDate,
        fromTime,
        toDate,
        toTime,
        sortOrder,
      }),
    [
      state.auditLogs,
      scopeTab,
      leadershipRole,
      query,
      actionFilter,
      projectId,
      departmentCode,
      timelinePreset,
      fromDate,
      fromTime,
      toDate,
      toTime,
      sortOrder,
    ],
  );

  const hasActiveFilters = Boolean(
    query.trim() ||
      actionFilter !== 'all' ||
      projectId !== 'all' ||
      departmentCode !== 'all' ||
      timelinePreset !== 'all' ||
      fromDate ||
      fromTime ||
      toDate ||
      toTime ||
      (scopeTab === 'principal_hod' && leadershipRole !== 'all') ||
      sortOrder !== 'newest',
  );

  const resetAllFilters = () => {
    setLeadershipRole('all');
    setQuery('');
    setActionFilter('all');
    setProjectId('all');
    setDepartmentCode('all');
    setTimelinePreset('all');
    setFromDate('');
    setFromTime('');
    setToDate('');
    setToTime('');
    setSortOrder('newest');
    setPage(1);
  };

  const handleExportCsv = () => {
    const csv = exportAuditLogsCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `buildx-audit-logs-${scopeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filtered.length} audit log record(s) to CSV.`);
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedProjectLabel =
    projectId === 'all'
      ? 'All projects'
      : (() => {
          const found = state.projects.find((p) => p.id === projectId);
          return found ? `${found.code} — ${found.title}` : 'Selected project';
        })();

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Audit Logs
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Inspect project approvals, rejections, student changes, and institutional activity across all roles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={resetAllFilters}
                className="gap-1.5 bg-white text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset filters
              </Button>
            )}
            <Button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Summary metrics */}
      <section aria-label="Audit summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Total audit events</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {scopeCounts.all}
            </p>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              {filtered.length} matching current view
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Project decisions</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {scopeCounts.approvals + scopeCounts.rejections}
            </p>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              <span className="font-semibold text-emerald-700">{scopeCounts.approvals} approved</span>
              <span aria-hidden="true"> · </span>
              <span className="font-semibold text-rose-700">{scopeCounts.rejections} rejected</span>
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Student side logs</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {scopeCounts.student}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Submissions, uploads &amp; team replies
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Admin &amp; leadership logs</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {scopeCounts.admin + scopeCounts.principal_hod}
            </p>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              {scopeCounts.admin} admin · {scopeCounts.principal_hod} principal &amp; HOD
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Role-scoped log tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={scopeTab}
          onValueChange={(v) => {
            if (v) {
              setScopeTab(v as 'all' | AuditLogScope);
              setPage(1);
            }
          }}
        >
          <TabsList className="h-auto flex-wrap gap-1 bg-slate-100 p-1">
            <TabsTrigger
              value="all"
              className="gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap data-active:bg-white data-active:text-[var(--bx-accent-soft-text)]"
            >
              <span>All Logs</span>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                {scopeCounts.all}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="student"
              className="gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap data-active:bg-white data-active:text-[var(--bx-accent-soft-text)]"
            >
              <span>Student Logs</span>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                {scopeCounts.student}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="admin"
              className="gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap data-active:bg-white data-active:text-[var(--bx-accent-soft-text)]"
            >
              <span>Admin Logs</span>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                {scopeCounts.admin}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="principal_hod"
              className="gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap data-active:bg-white data-active:text-[var(--bx-accent-soft-text)]"
            >
              <span>Principal &amp; HOD Logs</span>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                {scopeCounts.principal_hod}
              </span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {scopeTab === 'principal_hod' && (
          <div
            role="group"
            aria-label="Filter Principal or HOD logs"
            className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1"
          >
            {(['all', 'Principal', 'HOD'] as const).map((roleOpt) => {
              const active = leadershipRole === roleOpt;
              const label =
                roleOpt === 'all' ? 'All Leadership' : roleOpt === 'Principal' ? 'Principals' : 'HODs';
              return (
                <button
                  key={roleOpt}
                  type="button"
                  onClick={() => {
                    setLeadershipRole(roleOpt);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-white text-[var(--bx-accent-soft-text)] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters & Audit Table */}
      <Card className="overflow-hidden py-0 shadow-none">
        <div className="space-y-3 border-b border-slate-200 p-4">
          {/* Primary search & entity filters */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="text"
                aria-label="Search audit logs"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search project, actor, reason, or log ID"
                className="h-9 bg-slate-50/70 pl-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={timelinePreset}
                onValueChange={(v) => {
                  if (v) {
                    setTimelinePreset(v as AuditTimelinePreset);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger aria-label="Filter by timeline" className="h-9 w-36 bg-white text-xs">
                  <SelectValue>
                    {timelinePreset === 'all'
                      ? 'All time'
                      : timelinePreset === '24h'
                        ? 'Last 24 hours'
                        : timelinePreset === '7d'
                          ? 'Last 7 days'
                          : timelinePreset === '30d'
                            ? 'Last 30 days'
                            : 'Custom range'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All time</SelectItem>
                  <SelectItem value="24h">Last 24 hours</SelectItem>
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="custom">Custom range</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={actionFilter}
                onValueChange={(v) => {
                  if (v) {
                    setActionFilter(v as 'all' | AuditActionType);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger aria-label="Filter by action" className="h-9 w-40 bg-white text-xs">
                  <SelectValue>
                    {actionFilter === 'all' ? 'All actions' : actionFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ACTION_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt === 'all' ? 'All actions' : opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={projectId}
                onValueChange={(v) => {
                  if (v) {
                    setProjectId(v);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger aria-label="Filter by project" className="h-9 w-52 bg-white text-xs">
                  <SelectValue>
                    <span className="truncate">{selectedProjectLabel}</span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All projects</SelectItem>
                  {state.projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={departmentCode}
                onValueChange={(v) => {
                  if (v) {
                    setDepartmentCode(v);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger aria-label="Filter by department" className="h-9 w-36 bg-white text-xs">
                  <SelectValue>
                    {departmentCode === 'all' ? 'All depts' : departmentCode}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All departments</SelectItem>
                  {state.departments.map((d) => (
                    <SelectItem key={d.id} value={d.code}>
                      {d.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={sortOrder}
                onValueChange={(v) => {
                  if (v) {
                    setSortOrder(v as 'newest' | 'oldest');
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger aria-label="Sort logs" className="h-9 w-32 bg-white text-xs">
                  <SelectValue>
                    {sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="oldest">Oldest first</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Exact date & time slice controls */}
          <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-1.5 self-center text-xs font-medium text-slate-600">
              <CalendarClock className="h-3.5 w-3.5 text-[var(--bx-accent)]" />
              <span>Date &amp; time window</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="audit-from-date" className="text-[11px] text-slate-500">
                  From date
                </Label>
                <Input
                  id="audit-from-date"
                  type="date"
                  aria-label="From date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    if (e.target.value && timelinePreset === 'all') {
                      setTimelinePreset('custom');
                    }
                    setPage(1);
                  }}
                  className="h-8 w-36 bg-white font-mono text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Label htmlFor="audit-from-time" className="text-[11px] text-slate-500">
                  From time
                </Label>
                <Input
                  id="audit-from-time"
                  type="time"
                  aria-label="From time"
                  value={fromTime}
                  onChange={(e) => {
                    setFromTime(e.target.value);
                    if (e.target.value && timelinePreset === 'all') {
                      setTimelinePreset('custom');
                    }
                    setPage(1);
                  }}
                  className="h-8 w-28 bg-white font-mono text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Label htmlFor="audit-to-date" className="text-[11px] text-slate-500">
                  To date
                </Label>
                <Input
                  id="audit-to-date"
                  type="date"
                  aria-label="To date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    if (e.target.value && timelinePreset === 'all') {
                      setTimelinePreset('custom');
                    }
                    setPage(1);
                  }}
                  className="h-8 w-36 bg-white font-mono text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Label htmlFor="audit-to-time" className="text-[11px] text-slate-500">
                  To time
                </Label>
                <Input
                  id="audit-to-time"
                  type="time"
                  aria-label="To time"
                  value={toTime}
                  onChange={(e) => {
                    setToTime(e.target.value);
                    if (e.target.value && timelinePreset === 'all') {
                      setTimelinePreset('custom');
                    }
                    setPage(1);
                  }}
                  className="h-8 w-28 bg-white font-mono text-xs tabular-nums"
                />
              </div>

              {(fromDate || fromTime || toDate || toTime) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFromDate('');
                    setFromTime('');
                    setToDate('');
                    setToTime('');
                    if (timelinePreset === 'custom') setTimelinePreset('all');
                    setPage(1);
                  }}
                  className="h-8 px-2 text-xs text-slate-600"
                >
                  Clear dates
                </Button>
              )}
            </div>
          </div>
        </div>

        {paginated.length === 0 ? (
          <EmptyState
            title="No audit events match your filters"
            description="Adjust the role section, timeline window, date or time range, or search query to inspect matching events."
            actionLabel="Reset all filters"
            onAction={resetAllFilters}
          />
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:bg-slate-50/80">
                <TableHead className="px-4">Timestamp</TableHead>
                <TableHead className="px-4">Actor &amp; Role</TableHead>
                <TableHead className="px-4">Action</TableHead>
                <TableHead className="px-4">Project / Target</TableHead>
                <TableHead className="px-4">Details &amp; Reason</TableHead>
                <TableHead className="px-4 text-right">Inspect</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginated.map((entry) => {
                const avatarTone =
                  entry.scope === 'student'
                    ? 'indigo'
                    : entry.scope === 'admin'
                      ? 'amber'
                      : 'emerald';

                return (
                  <TableRow key={entry.id}>
                    <TableCell className="px-4 py-3 align-top whitespace-nowrap">
                      <p className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {entry.timestamp}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                        {entry.id}
                      </p>
                    </TableCell>

                    <TableCell className="px-4 py-3 align-top">
                      <div className="flex items-center gap-2.5">
                        <AvatarMonogram name={entry.actor} tone={avatarTone} size="sm" />
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">{entry.actor}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                            <span>{entry.actorRole}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{formatScopeLabel(entry.scope)}</span>
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="px-4 py-3 align-top">
                      <StatusTag status={entry.action} />
                      {entry.previousStatus && entry.newStatus && (
                        <p className="mt-1 text-[11px] text-slate-500 whitespace-nowrap">
                          {entry.previousStatus} → {entry.newStatus}
                        </p>
                      )}
                    </TableCell>

                    <TableCell className="px-4 py-3 align-top max-w-[240px]">
                      {entry.projectId && entry.projectTitle ? (
                        <div>
                          <a
                            href={`/projects/${entry.projectId}`}
                            onClick={(e) => {
                              e.preventDefault();
                              navigate(`/projects/${entry.projectId}`);
                            }}
                            className="font-semibold text-slate-900 hover:text-[var(--bx-accent-soft-text)] hover:underline"
                          >
                            {entry.projectTitle}
                          </a>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {entry.projectCode}
                            {entry.departmentCode ? ` · ${entry.departmentCode}` : ''}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="font-medium text-slate-900">
                            {entry.affectedEntity ?? 'Platform Operation'}
                          </p>
                          {entry.departmentCode && (
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {entry.departmentCode}
                            </p>
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="px-4 py-3 align-top max-w-[320px]">
                      <p className="text-slate-700 leading-relaxed">{entry.summary}</p>
                      {entry.reasonOrNote && (
                        <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                          Note: {entry.reasonOrNote}
                        </p>
                      )}
                      {typeof entry.recipientsNotified === 'number' &&
                        entry.recipientsNotified > 0 && (
                          <p className="mt-1 text-[11px] font-medium text-[var(--bx-accent-soft-text)] tabular-nums">
                            Email sent to {entry.recipientsNotified} recipient(s)
                          </p>
                        )}
                    </TableCell>

                    <TableCell className="px-4 py-3 align-top text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Inspect ${entry.id}`}
                        onClick={() => setSelectedLog(entry)}
                        className="gap-1.5 text-xs whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Details
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        <Pagination
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          itemLabel="audit events"
          onPageChange={setPage}
        />
      </Card>

      {/* Audit Event Inspector Dialog */}
      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="sm:max-w-xl">
          {selectedLog && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-2 pr-6">
                  <span>Audit Event {selectedLog.id}</span>
                  <StatusTag status={selectedLog.action} />
                </DialogTitle>
                <DialogDescription>
                  Recorded {selectedLog.timestamp} · {formatScopeLabel(selectedLog.scope)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div>
                    <p className="text-[11px] text-slate-500">Actor</p>
                    <p className="mt-0.5 font-semibold text-slate-900">{selectedLog.actor}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Role &amp; Section</p>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {selectedLog.actorRole} · {formatScopeLabel(selectedLog.scope)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Department</p>
                    <p className="mt-0.5 font-mono font-medium text-slate-800">
                      {selectedLog.departmentCode ?? 'Institution-wide'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Status transition</p>
                    <p className="mt-0.5 font-medium text-slate-800">
                      {selectedLog.previousStatus && selectedLog.newStatus
                        ? `${selectedLog.previousStatus} → ${selectedLog.newStatus}`
                        : selectedLog.newStatus ?? 'Recorded'}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-slate-500">Summary</p>
                  <p className="rounded-lg border border-slate-200 bg-white p-3 leading-relaxed text-slate-800">
                    {selectedLog.summary}
                  </p>
                </div>

                {selectedLog.reasonOrNote && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-slate-500">
                      Reason / Reviewer Note
                    </p>
                    <p className="rounded-lg border border-slate-200 bg-white p-3 leading-relaxed text-slate-800">
                      {selectedLog.reasonOrNote}
                    </p>
                  </div>
                )}

                {selectedLog.projectId && selectedLog.projectTitle && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">Linked Project</p>
                      <p className="truncate font-semibold text-slate-900">
                        {selectedLog.projectCode} — {selectedLog.projectTitle}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const target = `/projects/${selectedLog.projectId}`;
                        setSelectedLog(null);
                        navigate(target);
                      }}
                      className="shrink-0 gap-1.5 text-xs whitespace-nowrap"
                    >
                      Open project
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}

                {typeof selectedLog.recipientsNotified === 'number' &&
                  selectedLog.recipientsNotified > 0 && (
                    <p className="text-xs text-slate-600 tabular-nums">
                      Automated formal email dispatched to{' '}
                      <strong className="text-slate-900">{selectedLog.recipientsNotified}</strong>{' '}
                      recipient(s).
                    </p>
                  )}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedLog(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

