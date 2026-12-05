'use client';

import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input, Label, Progress } from '@/components/ui/input-primitives';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useBuildX } from '@/context/BuildXContext';
import { validateDepartmentInput } from '@/lib/analytics';
import { AvatarMonogram, EmptyState, StatusTag } from '@/components/common/UiPrimitives';
import type { Department, DepartmentStatus } from '@/types/buildx';

export function DepartmentsPage() {
  const { state, addDepartment, assignHod, toggleDepartmentStatus } = useBuildX();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DepartmentStatus>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [addOpen, setAddOpen] = useState(false);
  const [hodTarget, setHodTarget] = useState<Department | null>(null);
  const [detailDept, setDetailDept] = useState<Department | null>(null);
  const [savingDept, setSavingDept] = useState(false);
  const [savingHod, setSavingHod] = useState(false);

  const [deptForm, setDeptForm] = useState({
    code: '',
    name: '',
    establishedYear: 2024,
    building: '',
    hodName: '',
    hodEmail: '',
  });
  const [deptErrors, setDeptErrors] = useState<Record<string, string>>({});
  const [hodForm, setHodForm] = useState({ hodName: '', hodEmail: '' });
  const [hodError, setHodError] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.departments.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (
        q &&
        !d.name.toLowerCase().includes(q) &&
        !d.code.toLowerCase().includes(q) &&
        !(d.hodName ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.departments, query, statusFilter]);

  const maxStudents = Math.max(1, ...state.departments.map((d) => d.studentCount));

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = validateDepartmentInput({
      code: deptForm.code,
      name: deptForm.name,
      establishedYear: Number(deptForm.establishedYear),
    });
    if (!val.valid) {
      setDeptErrors(val.errors);
      return;
    }
    setSavingDept(true);
    const ok = await addDepartment({
      code: deptForm.code.trim().toUpperCase(),
      name: deptForm.name.trim(),
      establishedYear: Number(deptForm.establishedYear),
      building: deptForm.building.trim() || 'Academic Block A',
      hodName: deptForm.hodName.trim() || null,
      hodEmail: deptForm.hodEmail.trim() || null,
      studentCount: 0,
      projectCount: 0,
      status: 'Active',
    });
    setSavingDept(false);
    if (ok) {
      setAddOpen(false);
      setDeptForm({
        code: '',
        name: '',
        establishedYear: 2024,
        building: '',
        hodName: '',
        hodEmail: '',
      });
    }
  };

  const handleAssignHod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hodTarget) return;
    if (!hodForm.hodName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hodForm.hodEmail.trim())) {
      setHodError('Enter both HOD name and a valid institutional email address.');
      return;
    }
    setSavingHod(true);
    const ok = await assignHod(hodTarget.id, hodForm.hodName.trim(), hodForm.hodEmail.trim());
    setSavingHod(false);
    if (ok) {
      setHodTarget(null);
      setHodError('');
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Departments &amp; HODs
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Configure academic departments, assign Heads of Department, and monitor enrollment.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => {
              setDeptErrors({});
              setAddOpen(true);
            }}
            className="gap-1.5 self-start text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add department
          </Button>
        </CardContent>
      </Card>

      <Card className="py-0 shadow-none">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              aria-label="Search departments"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search departments or HOD name"
              className="h-9 bg-slate-50/70 pl-9 text-xs"
            />
          </div>
          <div className="flex items-center gap-2.5">
            <Select
              value={statusFilter}
              onValueChange={(v) => v && setStatusFilter(v as 'all' | DepartmentStatus)}
            >
              <SelectTrigger aria-label="Filter status" className="h-9 w-36 bg-white text-xs">
                <SelectValue>{statusFilter === 'all' ? 'All status' : statusFilter}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <Button
                type="button"
                variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                size="icon-sm"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={viewMode === 'grid' ? 'bg-white shadow-2xs' : ''}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant={viewMode === 'table' ? 'secondary' : 'ghost'}
                size="icon-sm"
                aria-label="Table view"
                onClick={() => setViewMode('table')}
                className={viewMode === 'table' ? 'bg-white shadow-2xs' : ''}
              >
                <List className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <Card className="shadow-none">
          <EmptyState
            title="No departments found"
            description="No academic departments matched your search or status filter."
            actionLabel="Reset filters"
            onAction={() => {
              setQuery('');
              setStatusFilter('all');
            }}
          />
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((dept) => {
            const pct = Math.max(8, Math.round((dept.studentCount / maxStudents) * 100));
            return (
              <Card key={dept.id} className="py-0 shadow-none">
                <CardContent className="flex h-full flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex rounded-md border border-[var(--bx-accent-border)] bg-[var(--bx-accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--bx-accent-soft-text)]">
                          {dept.code}
                        </span>
                        <h2 className="mt-2 font-display text-base font-semibold text-slate-900">
                          {dept.name}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Est. {dept.establishedYear} · {dept.building}
                        </p>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${dept.name}`}
                            />
                          }
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem
                            onClick={() => {
                              setHodTarget(dept);
                              setHodForm({
                                hodName: dept.hodName ?? '',
                                hodEmail: dept.hodEmail ?? '',
                              });
                              setHodError('');
                            }}
                            className="text-xs"
                          >
                            {dept.hodName ? 'Change HOD' : 'Assign HOD'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => void toggleDepartmentStatus(dept.id)}
                            className="text-xs"
                          >
                            {dept.status === 'Active' ? 'Set Inactive' : 'Set Active'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                      <p className="text-[11px] font-medium text-slate-500">Head of Department</p>
                      {dept.hodName ? (
                        <div className="mt-2 flex items-center gap-2.5">
                          <AvatarMonogram name={dept.hodName} size="sm" tone="accent" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {dept.hodName}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">{dept.hodEmail}</p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-dashed border-amber-300 bg-amber-50/70 px-3 py-2">
                          <p className="text-xs font-medium text-amber-900">No HOD assigned</p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setHodTarget(dept);
                              setHodForm({ hodName: '', hodEmail: '' });
                              setHodError('');
                            }}
                            className="h-7 bg-white px-2.5 text-xs text-amber-900"
                          >
                            Assign
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 space-y-2">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-500">Students</p>
                          <p className="mt-0.5 font-display text-base font-bold text-slate-900 tabular-nums">
                            {dept.studentCount}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Projects</p>
                          <p className="mt-0.5 font-display text-base font-bold text-slate-900 tabular-nums">
                            {dept.projectCount}
                          </p>
                        </div>
                      </div>
                      <Progress value={pct} />
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                    <StatusTag status={dept.status} />
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setDetailDept(dept)}
                      className="h-auto p-0 text-xs"
                    >
                      View details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden py-0 shadow-none">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:bg-slate-50/80">
                <TableHead className="px-4">Code</TableHead>
                <TableHead className="px-4">Department</TableHead>
                <TableHead className="px-4">Head of Department</TableHead>
                <TableHead className="px-4">Students</TableHead>
                <TableHead className="px-4">Projects</TableHead>
                <TableHead className="px-4">Status</TableHead>
                <TableHead className="px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="px-4 py-3 font-mono font-semibold text-[var(--bx-accent-soft-text)]">
                    {d.code}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{d.name}</p>
                    <p className="text-[11px] text-slate-500">Est. {d.establishedYear}</p>
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    {d.hodName ? (
                      <span className="text-slate-800">{d.hodName}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setHodTarget(d);
                          setHodForm({ hodName: '', hodEmail: '' });
                        }}
                        className="text-xs font-medium text-amber-700 underline cursor-pointer"
                      >
                        Assign HOD
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 font-medium text-slate-900 tabular-nums">
                    {d.studentCount}
                  </TableCell>
                  <TableCell className="px-4 py-3 font-medium text-slate-900 tabular-nums">
                    {d.projectCount}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <StatusTag status={d.status} />
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right">
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setDetailDept(d)}
                      className="h-auto p-0 text-xs"
                    >
                      View details
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add academic department</DialogTitle>
            <DialogDescription>
              Register a new department and assign its HOD.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateDept} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dep-code" className="text-xs">
                  Code
                </Label>
                <Input
                  id="dep-code"
                  type="text"
                  value={deptForm.code}
                  onChange={(e) => setDeptForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="ROBO"
                  className="font-mono uppercase"
                />
                {deptErrors.code && <p className="text-xs text-rose-600">{deptErrors.code}</p>}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dep-name" className="text-xs">
                  Department name
                </Label>
                <Input
                  id="dep-name"
                  type="text"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Robotics & Autonomous Systems"
                />
                {deptErrors.name && <p className="text-xs text-rose-600">{deptErrors.name}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dep-year" className="text-xs">
                  Established year
                </Label>
                <Input
                  id="dep-year"
                  type="number"
                  value={deptForm.establishedYear}
                  onChange={(e) =>
                    setDeptForm((f) => ({ ...f, establishedYear: Number(e.target.value) }))
                  }
                  className="tabular-nums"
                />
                {deptErrors.establishedYear && (
                  <p className="text-xs text-rose-600">{deptErrors.establishedYear}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dep-building" className="text-xs">
                  Location / Block
                </Label>
                <Input
                  id="dep-building"
                  type="text"
                  value={deptForm.building}
                  onChange={(e) => setDeptForm((f) => ({ ...f, building: e.target.value }))}
                  placeholder="Innovation Hub, Floor 2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dep-hod" className="text-xs">
                  HOD name
                </Label>
                <Input
                  id="dep-hod"
                  type="text"
                  value={deptForm.hodName}
                  onChange={(e) => setDeptForm((f) => ({ ...f, hodName: e.target.value }))}
                  placeholder="Dr. Vigneshwaran"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dep-hod-email" className="text-xs">
                  HOD email
                </Label>
                <Input
                  id="dep-hod-email"
                  type="email"
                  value={deptForm.hodEmail}
                  onChange={(e) => setDeptForm((f) => ({ ...f, hodEmail: e.target.value }))}
                  placeholder="vigneshwaran@buildx.edu"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingDept}>
                {savingDept ? 'Creating…' : 'Create department'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(hodTarget)} onOpenChange={(open) => !open && setHodTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign Head of Department · {hodTarget?.code ?? ''}</DialogTitle>
            <DialogDescription>{hodTarget?.name}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAssignHod} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="hod-name" className="text-xs">
                Faculty name
              </Label>
              <Input
                id="hod-name"
                type="text"
                value={hodForm.hodName}
                onChange={(e) => setHodForm((f) => ({ ...f, hodName: e.target.value }))}
                placeholder="Dr. Narayanan"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hod-email" className="text-xs">
                Faculty email
              </Label>
              <Input
                id="hod-email"
                type="email"
                value={hodForm.hodEmail}
                onChange={(e) => setHodForm((f) => ({ ...f, hodEmail: e.target.value }))}
                placeholder="narayanan@buildx.edu"
              />
            </div>
            {hodError && <p className="text-xs text-rose-600">{hodError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setHodTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingHod}>
                {savingHod ? 'Saving…' : 'Save assignment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Sheet open={Boolean(detailDept)} onOpenChange={(open) => !open && setDetailDept(null)}>
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader className="border-b border-slate-100 pb-4">
            <SheetTitle>{detailDept?.name ?? 'Department'}</SheetTitle>
            <SheetDescription>
              {detailDept ? `${detailDept.code} · Est. ${detailDept.establishedYear}` : ''}
            </SheetDescription>
          </SheetHeader>
          {detailDept && (
            <div className="space-y-5 p-4">
              <div className="flex items-center justify-between">
                <StatusTag status={detailDept.status} />
                <span className="text-xs text-slate-500">{detailDept.building}</span>
              </div>
              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50 text-xs">
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Head of Department</dt>
                  <dd className="font-medium text-slate-900">
                    {detailDept.hodName ?? 'Unassigned'}
                  </dd>
                </div>
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">HOD Email</dt>
                  <dd className="font-medium text-slate-900">{detailDept.hodEmail ?? '—'}</dd>
                </div>
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Enrolled Students</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {detailDept.studentCount}
                  </dd>
                </div>
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Submitted Projects</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {detailDept.projectCount}
                  </dd>
                </div>
              </dl>
              <Button
                type="button"
                onClick={() => {
                  const d = detailDept;
                  setDetailDept(null);
                  setHodTarget(d);
                  setHodForm({ hodName: d.hodName ?? '', hodEmail: d.hodEmail ?? '' });
                }}
                className="w-full text-xs"
              >
                {detailDept.hodName ? 'Reassign HOD' : 'Assign HOD'}
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
