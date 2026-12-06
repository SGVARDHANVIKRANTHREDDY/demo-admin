 
'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  X,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input, Label, Textarea } from '@/components/ui/input-primitives';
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
import {
  filterProjects,
  filterVerifiedProjects,
  formatDisplayDate,
  getProjectVerificationRecords,
} from '@/lib/analytics';
import {
  AvatarMonogram,
  EmptyState,
  Pagination,
  StatusTag,
} from '@/components/common/UiPrimitives';
import { ProjectDecisionEmailModal } from '@/components/modals/ProjectDecisionEmailModal';
import type { ProjectStatus, ProjectSubmission } from '@/types/buildx';

const PAGE_SIZE = 8;
const SECTION_PAGE_SIZE = 6;

const TABS: ('All' | ProjectStatus)[] = [
  'All',
  'Pending',
  'Under Review',
  'Revision Required',
  'Approved',
  'Rejected',
];

const VERIFIED_TABS: ('All' | Exclude<ProjectStatus, 'Pending'>)[] = [
  'All',
  'Approved',
  'Rejected',
  'Revision Required',
  'Under Review',
];

export function ProjectsPage() {
  const { state, navigate, createProjectSubmission } = useBuildX();
  const isStudent = state.currentUser?.role === 'student';

  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('IoT');
  const [newDept, setNewDept] = useState(
    state.currentUser?.departmentCode || state.departments[0]?.code || 'EEE',
  );
  const [newSupervisor, setNewSupervisor] = useState('');
  const [newAbstract, setNewAbstract] = useState('');
  const [newDocName, setNewDocName] = useState('');
  const [submittingProject, setSubmittingProject] = useState(false);

  const [activeTab, setActiveTab] = useState<'All' | ProjectStatus>('All');
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [decisionState, setDecisionState] = useState<{
    project: ProjectSubmission;
    status: ProjectStatus;
  } | null>(null);

  const [verifiedTab, setVerifiedTab] =
    useState<'All' | Exclude<ProjectStatus, 'Pending'>>('All');
  const [verifiedQuery, setVerifiedQuery] = useState('');
  const [verifiedPage, setVerifiedPage] = useState(1);

  const categories = useMemo(
    () => Array.from(new Set(state.projects.map((p) => p.category))).sort(),
    [state.projects],
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { All: state.projects.length };

    for (const status of TABS) {
      if (status !== 'All') map[status] = 0;
    }

    for (const project of state.projects) {
      map[project.status] = (map[project.status] ?? 0) + 1;
    }

    return map;
  }, [state.projects]);

  const filtered = useMemo(
    () => filterProjects(state.projects, activeTab, query, deptFilter, catFilter),
    [state.projects, activeTab, query, deptFilter, catFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const allVerificationRecords = useMemo(
    () => getProjectVerificationRecords(state.projects),
    [state.projects],
  );

  const verifiedCounts = useMemo(() => {
    const map: Record<string, number> = {
      All: allVerificationRecords.length,
    };

    for (const tab of VERIFIED_TABS) {
      if (tab !== 'All') map[tab] = 0;
    }

    for (const record of allVerificationRecords) {
      map[record.decision] = (map[record.decision] ?? 0) + 1;
    }

    return map;
  }, [allVerificationRecords]);

  const filteredVerified = useMemo(
    () => filterVerifiedProjects(allVerificationRecords, verifiedTab, verifiedQuery),
    [allVerificationRecords, verifiedTab, verifiedQuery],
  );

  const verifiedTotalPages = Math.max(
    1,
    Math.ceil(filteredVerified.length / SECTION_PAGE_SIZE),
  );

  const safeVerifiedPage = Math.min(verifiedPage, verifiedTotalPages);

  const paginatedVerified = filteredVerified.slice(
    (safeVerifiedPage - 1) * SECTION_PAGE_SIZE,
    safeVerifiedPage * SECTION_PAGE_SIZE,
  );

  return (
    <div className="space-y-10">
      {/* PROJECT APPROVALS */}

      <section
        aria-labelledby="project-approvals-heading"
        className="space-y-6"
      >
        <Card className="bx-page-banner overflow-hidden border shadow-none">
          <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1
                id="project-approvals-heading"
                className="font-display text-2xl font-bold tracking-tight text-slate-900"
              >
                Project Approvals
              </h1>

              <p className="mt-1 text-sm text-slate-600">
                Review student submissions, leave feedback, and record approval decisions.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => setSubmitModalOpen(true)}
                className="bx-accent-btn gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Submit Project
              </Button>
              <a
                href="#project-verified"
                className="bx-accent-outline-btn inline-flex w-fit items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-[var(--bx-accent)]" />
                Project Verified ({allVerificationRecords.length})
              </a>
            </div>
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
          <TabsList className="h-auto flex-wrap gap-1 border border-[var(--bx-accent-border)] bg-[var(--bx-surface-tint)] p-1">
            {TABS.map((tab) => (
              <TabsTrigger
                key={tab}
                value={tab}
                className="gap-1.5 px-3 py-1.5 text-xs data-active:bg-white data-active:text-[var(--bx-accent-soft-text)] data-active:shadow-xs"
              >
                <span>{tab}</span>
                <span className="bx-accent-badge rounded border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">
                  {counts[tab] ?? 0}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Card className="overflow-hidden border-slate-200 py-0 shadow-none">
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-[var(--bx-surface-tint)] p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative max-w-md flex-1">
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
                className="h-9 border-slate-200 bg-white pl-9 text-xs"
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
                <SelectTrigger
                  aria-label="Filter by department"
                  className="h-9 w-40 border-slate-200 bg-white text-xs"
                >
                  <SelectValue>
                    {deptFilter === 'all' ? 'All departments' : deptFilter}
                  </SelectValue>
                </SelectTrigger>

                <SelectContent>
                  <SelectItem value="all">All departments</SelectItem>
                  {state.departments.map((department) => (
                    <SelectItem key={department.id} value={department.code}>
                      {department.code}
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
                <SelectTrigger
                  aria-label="Filter by category"
                  className="h-9 w-40 border-slate-200 bg-white text-xs"
                >
                  <SelectValue>
                    {catFilter === 'all' ? 'All categories' : catFilter}
                  </SelectValue>
                </SelectTrigger>

                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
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
                <TableRow className="bg-slate-50/80 text-xs font-semibold text-slate-600 hover:bg-slate-50/80">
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
                  const canQuickDecide =
                    p.status === 'Pending' || p.status === 'Under Review';

                  return (
                    <TableRow key={p.id} className="transition-colors hover:bg-[var(--bx-surface-tint)]">
                      <TableCell className="px-4 py-3">
                        <a
                          href={`/projects/${p.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/projects/${p.id}`);
                          }}
                          className="font-semibold text-slate-900 transition-colors hover:text-[var(--bx-accent-soft-text)]"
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
                            <p className="font-mono text-[11px] text-slate-500">
                              {p.studentId}
                            </p>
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
                          {canQuickDecide && !isStudent && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                aria-label={`Approve ${p.title}`}
                                onClick={() =>
                                  setDecisionState({ project: p, status: 'Approved' })
                                }
                                className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                aria-label={`Reject ${p.title}`}
                                onClick={() =>
                                  setDecisionState({ project: p, status: 'Rejected' })
                                }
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
                                  setDecisionState({
                                    project: p,
                                    status: 'Under Review',
                                  })
                                }
                                className="text-xs"
                              >
                                Mark Under Review
                              </DropdownMenuItem>

                              <DropdownMenuItem
                                onClick={() =>
                                  setDecisionState({
                                    project: p,
                                    status: 'Revision Required',
                                  })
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
      </section>

      {/* PROJECT VERIFIED */}

      <section
        id="project-verified"
        aria-labelledby="project-verified-heading"
        className="space-y-5 border-t border-slate-200 pt-8"
      >
        <Card className="border-slate-200 bg-white shadow-none">
          <CardContent className="flex flex-col gap-3 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="bx-accent-icon mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
                <ShieldCheck className="h-5 w-5" />
              </span>

              <div>
                <h2
                  id="project-verified-heading"
                  className="font-display text-xl font-bold tracking-tight text-slate-900"
                >
                  Project Verified
                </h2>

                <p className="mt-1 text-xs text-slate-600">
                  Dedicated verification log showing every approved, rejected, revision-requested,
                  or reviewed project alongside the admin who verified or reviewed it.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 tabular-nums">
                {verifiedCounts.Approved ?? 0} Approved
              </span>

              <span className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-rose-800 tabular-nums">
                {verifiedCounts.Rejected ?? 0} Rejected
              </span>

              <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 tabular-nums">
                {(verifiedCounts['Revision Required'] ?? 0) +
                  (verifiedCounts['Under Review'] ?? 0)}{' '}
                In Review / Revision
              </span>
            </div>
          </CardContent>
        </Card>

        <Tabs
          value={verifiedTab}
          onValueChange={(v) => {
            if (v) {
              setVerifiedTab(v as 'All' | Exclude<ProjectStatus, 'Pending'>);
              setVerifiedPage(1);
            }
          }}
        >
          <TabsList className="h-auto flex-wrap gap-1 border border-[var(--bx-accent-border)] bg-[var(--bx-surface-tint)] p-1">
            {VERIFIED_TABS.map((tab) => (
              <TabsTrigger
                key={tab}
                value={tab}
                className="gap-1.5 px-3 py-1.5 text-xs data-active:bg-white data-active:text-[var(--bx-accent-soft-text)] data-active:shadow-xs"
              >
                <span>{tab === 'All' ? 'All Verified & Reviewed' : tab}</span>
                <span className="bx-accent-badge rounded border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">
                  {verifiedCounts[tab] ?? 0}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Card className="overflow-hidden border-slate-200 py-0 shadow-none">
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-[var(--bx-surface-tint)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />

              <Input
                type="text"
                aria-label="Search verified projects or admin verifier"
                value={verifiedQuery}
                onChange={(e) => {
                  setVerifiedQuery(e.target.value);
                  setVerifiedPage(1);
                }}
                placeholder="Search by project, student, or verifier admin name…"
                className="h-9 border-slate-200 bg-white pl-9 text-xs"
              />
            </div>

            <span className="text-xs font-medium text-slate-500 tabular-nums">
              Showing {filteredVerified.length} verified / reviewed record(s)
            </span>
          </div>

          {paginatedVerified.length === 0 ? (
            <EmptyState
              title="No verified or reviewed projects match"
              description="Approved, rejected, revision-required, and under-review projects will appear here with the verifier admin's name."
              actionLabel="Reset filter"
              onAction={() => {
                setVerifiedTab('All');
                setVerifiedQuery('');
              }}
            />
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="bg-slate-50/80 text-xs font-semibold text-slate-600 hover:bg-slate-50/80">
                  <TableHead className="px-4">Project</TableHead>
                  <TableHead className="px-4">Student &amp; Dept</TableHead>
                  <TableHead className="px-4">Decision</TableHead>
                  <TableHead className="px-4">Verified / Reviewed By</TableHead>
                  <TableHead className="px-4">Verified On</TableHead>
                  <TableHead className="px-4">Verification Remarks</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {paginatedVerified.map((rec) => (
                  <TableRow
                    key={rec.project.id}
                    className="transition-colors hover:bg-[var(--bx-surface-tint)]"
                  >
                    <TableCell className="px-4 py-3">
                      <a
                        href={`/projects/${rec.project.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/projects/${rec.project.id}`);
                        }}
                        className="font-semibold text-slate-900 transition-colors hover:text-[var(--bx-accent-soft-text)]"
                      >
                        {rec.project.title}
                      </a>

                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {rec.project.code} · {rec.project.category}
                      </p>
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <p className="font-medium text-slate-900">
                        {rec.project.studentName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {rec.project.departmentCode} · {rec.project.studentId}
                      </p>
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <StatusTag status={rec.decision} />
                    </TableCell>

                    <TableCell className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <AvatarMonogram
                          name={rec.verifierName}
                          size="sm"
                          tone="accent"
                        />
                        <div>
                          <p className="font-semibold text-slate-900">
                            {rec.verifierName}
                          </p>
                          <p className="text-[11px] font-medium text-slate-500">
                            {rec.verifierRole}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="px-4 py-3 font-mono text-slate-500 tabular-nums">
                      {rec.verifiedAt}
                    </TableCell>

                    <TableCell className="max-w-xs px-4 py-3 text-slate-600">
                      <p className="line-clamp-2">
                        {rec.note || 'Decision recorded.'}
                      </p>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <Pagination
            page={safeVerifiedPage}
            totalPages={verifiedTotalPages}
            totalItems={filteredVerified.length}
            pageSize={SECTION_PAGE_SIZE}
            itemLabel="verified projects"
            onPageChange={setVerifiedPage}
          />
        </Card>
      </section>

      <ProjectDecisionEmailModal
        project={decisionState?.project ?? null}
        targetStatus={decisionState?.status ?? null}
        onClose={() => setDecisionState(null)}
      />

      <Dialog open={submitModalOpen} onOpenChange={setSubmitModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">Submit New Project</DialogTitle>
            <DialogDescription className="text-xs">
              Creates a new project submission and automatically generates one linked Project Review ticket (BX-TKT).
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmittingProject(true);
              const res = await createProjectSubmission({
                title: newTitle,
                category: newCategory,
                departmentCode: newDept,
                supervisor: newSupervisor || undefined,
                abstract: newAbstract,
                documentName: newDocName || undefined,
              });
              setSubmittingProject(false);
              if (res.ok) {
                setNewTitle('');
                setNewAbstract('');
                setNewDocName('');
                setSubmitModalOpen(false);
              }
            }}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="proj-title" className="text-xs">
                Project Title <span className="text-rose-600">*</span>
              </Label>
              <Input
                id="proj-title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Smart Campus Energy Monitoring"
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="proj-dept" className="text-xs">
                  Department
                </Label>
                <Select value={newDept} onValueChange={(v) => v && setNewDept(v)}>
                  <SelectTrigger id="proj-dept" className="w-full text-xs">
                    <SelectValue>{newDept}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {state.departments.map((d) => (
                      <SelectItem key={d.id} value={d.code}>
                        {d.code} — {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="proj-cat" className="text-xs">
                  Category
                </Label>
                <Input
                  id="proj-cat"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="IoT / Machine Learning / Robotics"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="proj-sup" className="text-xs">
                  Supervisor (optional)
                </Label>
                <Input
                  id="proj-sup"
                  value={newSupervisor}
                  onChange={(e) => setNewSupervisor(e.target.value)}
                  placeholder="Defaults to Department HOD"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="proj-doc" className="text-xs">
                  Document Filename
                </Label>
                <Input
                  id="proj-doc"
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  placeholder="Project_Specification.pdf"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="proj-abs" className="text-xs">
                Project Abstract <span className="text-rose-600">*</span>
              </Label>
              <Textarea
                id="proj-abs"
                rows={3}
                value={newAbstract}
                onChange={(e) => setNewAbstract(e.target.value)}
                placeholder="Describe engineering scope, methodology, and deliverables..."
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSubmitModalOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submittingProject || !newTitle.trim() || !newAbstract.trim()}
                className="bx-accent-btn text-xs"
              >
                {submittingProject ? 'Submitting…' : 'Submit Project'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
