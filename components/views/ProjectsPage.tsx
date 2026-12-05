'use client';

import React, { useMemo, useState } from 'react';
import { Check, MoreHorizontal, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input-primitives';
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
import { useBuildX } from '@/context/BuildXContext';
import { filterProjects, formatDisplayDate } from '@/lib/analytics';
import { AvatarMonogram, EmptyState, Pagination, StatusTag } from '@/components/common/UiPrimitives';
import { ProjectDecisionEmailModal } from '@/components/modals/ProjectDecisionEmailModal';
import type { ProjectStatus, ProjectSubmission } from '@/types/buildx';

const PAGE_SIZE = 8;

const TABS: ('All' | ProjectStatus)[] = [
  'All',
  'Pending',
  'Under Review',
  'Revision Required',
  'Approved',
  'Rejected',
];

export function ProjectsPage() {
  const { state, navigate } = useBuildX();
  const [activeTab, setActiveTab] = useState<'All' | ProjectStatus>('All');
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [decisionState, setDecisionState] = useState<{
    project: ProjectSubmission;
    status: ProjectStatus;
  } | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(state.projects.map((p) => p.category))).sort(),
    [state.projects],
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { All: state.projects.length };
    for (const s of TABS) {
      if (s !== 'All') map[s] = 0;
    }
    for (const p of state.projects) {
      map[p.status] = (map[p.status] ?? 0) + 1;
    }
    return map;
  }, [state.projects]);

  const filtered = useMemo(
    () => filterProjects(state.projects, activeTab, query, deptFilter, catFilter),
    [state.projects, activeTab, query, deptFilter, catFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="px-6 py-5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Project Approvals
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review student submissions, leave feedback, and record approval decisions.
          </p>
        </CardContent>
      </Card>

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          if (v) {
            setActiveTab(v as 'All' | ProjectStatus);
            setPage(1);
          }
        }}
      >
        <TabsList className="h-auto flex-wrap gap-1 bg-slate-100 p-1">
          {TABS.map((tab) => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="gap-1.5 px-3 py-1.5 text-xs data-active:bg-white data-active:text-[var(--bx-accent-soft-text)]"
            >
              <span>{tab}</span>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                {counts[tab] ?? 0}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="overflow-hidden py-0 shadow-none">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              aria-label="Search projects"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search project title, student, or ID"
              className="h-9 bg-slate-50/70 pl-9 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              value={deptFilter}
              onValueChange={(v) => {
                if (v) {
                  setDeptFilter(v);
                  setPage(1);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by department" className="h-9 w-40 bg-white text-xs">
                <SelectValue>
                  {deptFilter === 'all' ? 'All departments' : deptFilter}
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
              value={catFilter}
              onValueChange={(v) => {
                if (v) {
                  setCatFilter(v);
                  setPage(1);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by category" className="h-9 w-40 bg-white text-xs">
                <SelectValue>
                  {catFilter === 'all' ? 'All categories' : catFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {paginated.length === 0 ? (
          <EmptyState
            title="No project submissions found"
            description="No submissions match the selected status tab and filters."
            actionLabel="Reset filters"
            onAction={() => {
              setActiveTab('All');
              setQuery('');
              setDeptFilter('all');
              setCatFilter('all');
            }}
          />
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:bg-slate-50/80">
                <TableHead className="px-4">Project</TableHead>
                <TableHead className="px-4">Student</TableHead>
                <TableHead className="px-4">Department</TableHead>
                <TableHead className="px-4">Submitted</TableHead>
                <TableHead className="px-4">Status</TableHead>
                <TableHead className="px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginated.map((p) => {
                const canQuickDecide = p.status === 'Pending' || p.status === 'Under Review';
                return (
                  <TableRow key={p.id}>
                    <TableCell className="px-4 py-3">
                      <a
                        href={`/projects/${p.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/projects/${p.id}`);
                        }}
                        className="font-semibold text-slate-900 hover:text-[var(--bx-accent-soft-text)]"
                      >
                        {p.title}
                      </a>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {p.category} · {p.documents.length}{' '}
                        {p.documents.length === 1 ? 'file' : 'files'}
                      </p>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <AvatarMonogram name={p.studentName} size="sm" tone="slate" />
                        <div>
                          <p className="font-medium text-slate-900">{p.studentName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{p.studentId}</p>
                          {p.contributors && p.contributors.length > 0 && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              +{p.contributors.map((c) => c.name).join(', ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-3 font-medium text-slate-700">
                      {p.departmentCode}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-slate-500 tabular-nums">
                      {formatDisplayDate(p.submittedDate)}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <StatusTag status={p.status} />
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {canQuickDecide && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Approve ${p.title}`}
                              onClick={() => setDecisionState({ project: p, status: 'Approved' })}
                              className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Reject ${p.title}`}
                              onClick={() => setDecisionState({ project: p, status: 'Rejected' })}
                              className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`More actions for ${p.title}`}
                              />
                            }
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem
                              onClick={() => navigate(`/projects/${p.id}`)}
                              className="text-xs"
                            >
                              Open review details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                setDecisionState({ project: p, status: 'Under Review' })
                              }
                              className="text-xs"
                            >
                              Mark Under Review
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                setDecisionState({ project: p, status: 'Revision Required' })
                              }
                              className="text-xs text-amber-800"
                            >
                              Request revision
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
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
          itemLabel="projects"
          onPageChange={setPage}
        />
      </Card>

      <ProjectDecisionEmailModal
        project={decisionState?.project ?? null}
        targetStatus={decisionState?.status ?? null}
        onClose={() => setDecisionState(null)}
      />
    </div>
  );
}
