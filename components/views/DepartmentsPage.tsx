
'use client';

import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Building2,
  Check,
  Minus,
  Users,
  UserCheck,
  GraduationCap,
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
import {
  AvatarMonogram,
  EmptyState,
  StatusTag,
} from '@/components/common/UiPrimitives';

import type {
  Department,
  DepartmentStatus,
} from '@/types/buildx';

export function DepartmentsPage() {
  const {
    state,
    addDepartment,
    assignHod,
    toggleDepartmentStatus,
  } = useBuildX();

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
  const [hodForm, setHodForm] = useState({
    hodName: '',
    hodEmail: '',
  });

  const [hodError, setHodError] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return state.departments.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) {
        return false;
      }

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

  const totalDepartments = state.departments.length;

  const activeDepartments = state.departments.filter(
    (d) => d.status === 'Active',
  ).length;

  const inactiveDepartments = totalDepartments - activeDepartments;

  const assignedHods = state.departments.filter(
    (d) => Boolean(d.hodName),
  ).length;

  const maxStudents = Math.max(
    1,
    ...state.departments.map((d) => d.studentCount),
  );

  const statCards = [
    {
      title: 'Total Departments',
      value: totalDepartments,
      subtitle: 'Academic departments',
      icon: Building2,
      iconBg: 'bg-violet-50',
      iconColor: 'text-violet-600',
      valueColor: 'text-violet-700',
    },
    {
      title: 'Active Departments',
      value: activeDepartments,
      subtitle: 'Currently operational',
      icon: Check,
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-600',
      valueColor: 'text-emerald-700',
    },
    {
      title: 'Inactive Departments',
      value: inactiveDepartments,
      subtitle: 'Currently disabled',
      icon: Minus,
      iconBg: 'bg-slate-100',
      iconColor: 'text-slate-500',
      valueColor: 'text-slate-600',
    },
    {
      title: 'Assigned HODs',
      value: `${assignedHods} / ${totalDepartments}`,
      subtitle: 'Department leadership',
      icon: UserCheck,
      iconBg: 'bg-violet-50',
      iconColor: 'text-violet-600',
      valueColor: 'text-slate-900',
    },
  ];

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

    if (
      !hodForm.hodName.trim() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hodForm.hodEmail.trim())
    ) {
      setHodError(
        'Enter both HOD name and a valid institutional email address.',
      );
      return;
    }

    setSavingHod(true);

    const ok = await assignHod(
      hodTarget.id,
      hodForm.hodName.trim(),
      hodForm.hodEmail.trim(),
    );

    setSavingHod(false);

    if (ok) {
      setHodTarget(null);
      setHodError('');
    }
  };

  const openHodAssignment = (dept: Department) => {
    setHodTarget(dept);

    setHodForm({
      hodName: dept.hodName ?? '',
      hodEmail: dept.hodEmail ?? '',
    });

    setHodError('');
  };

  return (
    <div className="space-y-6">

      {/* Page Header */}
      <Card className="overflow-hidden border border-violet-200 bg-gradient-to-r from-violet-100 via-purple-100 to-violet-50 py-0 shadow-sm">
        <CardContent className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <div className="h-7 w-1 rounded-full bg-violet-700" />

              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                Departments &amp; HODs
              </h1>
            </div>

            <p className="pl-3 text-sm text-slate-600">
              Manage academic departments, assign HODs, and monitor enrollment.
            </p>
          </div>

          <Button
            type="button"
            onClick={() => {
              setDeptErrors({});
              setAddOpen(true);
            }}
            className="h-10 gap-2 self-start rounded-lg bg-violet-700 px-4 text-xs font-semibold text-white shadow-sm hover:bg-violet-800 sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            Add Department
          </Button>
        </CardContent>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((item) => {
          const Icon = item.icon;

          return (
            <Card
              key={item.title}
              className="group border border-slate-200 bg-white py-0 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-md"
            >
              <CardContent className="flex items-center justify-between p-5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold tracking-wide text-slate-500">
                    {item.title}
                  </p>

                  <p className={`mt-2 font-display text-2xl font-bold tabular-nums ${item.valueColor}`}>
                    {item.value}
                  </p>

                  <p className="mt-1 text-[11px] text-slate-400">
                    {item.subtitle}
                  </p>
                </div>

                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${item.iconBg} transition-transform duration-200 group-hover:scale-105`}>
                  <Icon className={`h-5 w-5 ${item.iconColor}`} />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Search and Filters */}
      <Card className="border border-slate-200 bg-white py-0 shadow-sm">
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />

            <Input
              type="text"
              aria-label="Search departments"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search departments or HOD name..."
              className="h-10 rounded-lg border-slate-200 bg-slate-50 pl-9 text-xs focus-visible:ring-violet-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              value={statusFilter}
              onValueChange={(v) =>
                v && setStatusFilter(v as 'all' | DepartmentStatus)
              }
            >
              <SelectTrigger
                aria-label="Filter status"
                className="h-10 w-36 rounded-lg bg-white text-xs"
              >
                <SelectValue>
                  {statusFilter === 'all' ? 'All Status' : statusFilter}
                </SelectValue>
              </SelectTrigger>

              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <Button
                type="button"
                variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                size="icon-sm"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={viewMode === 'grid' ? 'bg-white text-violet-600 shadow-sm' : 'text-slate-500'}
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>

              <Button
                type="button"
                variant={viewMode === 'table' ? 'secondary' : 'ghost'}
                size="icon-sm"
                aria-label="Table view"
                onClick={() => setViewMode('table')}
                className={viewMode === 'table' ? 'bg-white text-violet-600 shadow-sm' : 'text-slate-500'}
              >
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Department Content */}
      {filtered.length === 0 ? (
        <Card className="border border-slate-200 bg-white shadow-sm">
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
            const pct = Math.max(
              8,
              Math.round((dept.studentCount / maxStudents) * 100),
            );

            return (
              <Card
                key={dept.id}
                className="group overflow-hidden border border-slate-200 bg-white py-0 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-md"
              >
                <CardContent className="flex h-full flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-flex rounded-md border border-violet-100 bg-violet-50 px-2.5 py-1 font-mono text-[11px] font-bold text-violet-700">
                          {dept.code}
                        </span>

                        <h2 className="mt-3 text-base font-bold text-slate-900">
                          {dept.name}
                        </h2>

                        <p className="mt-1 text-xs text-slate-500">
                          Established {dept.establishedYear}
                        </p>

                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {dept.building}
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
                              className="rounded-lg text-slate-500 hover:bg-violet-50 hover:text-violet-700"
                            />
                          }
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem
                            onClick={() => openHodAssignment(dept)}
                            className="cursor-pointer text-xs"
                          >
                            {dept.hodName ? 'Change HOD' : 'Assign HOD'}
                          </DropdownMenuItem>

                          <DropdownMenuItem
                            onClick={() => void toggleDepartmentStatus(dept.id)}
                            className="cursor-pointer text-xs"
                          >
                            {dept.status === 'Active' ? 'Set Inactive' : 'Set Active'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-5 rounded-xl border border-violet-100 bg-violet-50/30 p-3.5">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Head of Department
                        </p>
                        <GraduationCap className="h-4 w-4 text-violet-500" />
                      </div>

                      {dept.hodName ? (
                        <div className="mt-3 flex items-center gap-3">
                          <AvatarMonogram
                            name={dept.hodName}
                            size="sm"
                            tone="accent"
                          />

                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {dept.hodName}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {dept.hodEmail}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-col gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-xs font-medium text-amber-800">
                            No HOD assigned
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openHodAssignment(dept)}
                            className="h-7 bg-white px-3 text-xs text-amber-800 hover:bg-amber-100"
                          >
                            Assign HOD
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-violet-100 bg-violet-50/30 p-3">
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4 text-violet-600" />
                          <p className="text-[11px] font-medium text-slate-500">
                            Students
                          </p>
                        </div>
                        <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
                          {dept.studentCount}
                        </p>
                      </div>

                      <div className="rounded-xl border border-indigo-100 bg-indigo-50/30 p-3">
                        <div className="flex items-center gap-2">
                          <LayoutGrid className="h-4 w-4 text-indigo-600" />
                          <p className="text-[11px] font-medium text-slate-500">
                            Projects
                          </p>
                        </div>
                        <p className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
                          {dept.projectCount}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-medium text-slate-500">
                          Student enrollment comparison
                        </p>
                        <span className="text-[11px] font-semibold text-violet-700">
                          {pct}%
                        </span>
                      </div>
                      <Progress value={pct} />
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                    <StatusTag status={dept.status} />
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setDetailDept(dept)}
                      className="h-auto p-0 text-xs font-semibold text-violet-600 hover:text-violet-800"
                    >
                      View Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden border border-slate-200 bg-white py-0 shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">
              Department Directory
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              View and manage all academic departments.
            </p>
          </div>

          <div className="w-full overflow-x-auto">
            <Table className="min-w-[850px] text-xs">
              <TableHeader>
                <TableRow className="border-b border-slate-200 bg-slate-50 hover:bg-slate-50">
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Code</TableHead>
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Department</TableHead>
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Head of Department</TableHead>
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Students</TableHead>
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Projects</TableHead>
                  <TableHead className="h-11 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</TableHead>
                  <TableHead className="h-11 px-5 text-right text-[11px] font-bold uppercase tracking-wider text-slate-500">Actions</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filtered.map((d) => (
                  <TableRow
                    key={d.id}
                    className="border-b border-slate-100 transition-colors hover:bg-violet-50/40"
                  >
                    <TableCell className="px-5 py-4">
                      <span className="rounded-md bg-violet-50 px-2 py-1 font-mono text-[11px] font-bold text-violet-700">
                        {d.code}
                      </span>
                    </TableCell>

                    <TableCell className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{d.name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Est. {d.establishedYear}
                      </p>
                    </TableCell>

                    <TableCell className="px-5 py-4">
                      {d.hodName ? (
                        <div>
                          <p className="font-medium text-slate-800">{d.hodName}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{d.hodEmail}</p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openHodAssignment(d)}
                          className="cursor-pointer text-xs font-semibold text-amber-700 underline"
                        >
                          Assign HOD
                        </button>
                      )}
                    </TableCell>

                    <TableCell className="px-5 py-4 font-semibold text-slate-800 tabular-nums">{d.studentCount}</TableCell>
                    <TableCell className="px-5 py-4 font-semibold text-slate-800 tabular-nums">{d.projectCount}</TableCell>
                    <TableCell className="px-5 py-4"><StatusTag status={d.status} /></TableCell>

                    <TableCell className="px-5 py-4 text-right">
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => setDetailDept(d)}
                        className="h-auto p-0 text-xs font-semibold text-violet-600 hover:text-violet-800"
                      >
                        View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="border-t border-slate-200 bg-slate-50/50 px-5 py-3">
            <p className="text-[11px] text-slate-500">
              Showing <span className="font-semibold text-slate-700">{filtered.length}</span> departments
            </p>
          </div>
        </Card>
      )}

      {/* Add Department Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">
              Add Academic Department
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Register a new department and assign its HOD.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateDept} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dep-code" className="text-xs font-semibold">Department Code</Label>
                <Input
                  id="dep-code"
                  type="text"
                  value={deptForm.code}
                  onChange={(e) => setDeptForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="ROBO"
                  className="font-mono uppercase focus-visible:ring-violet-500"
                />
                {deptErrors.code && <p className="text-xs text-rose-600">{deptErrors.code}</p>}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dep-name" className="text-xs font-semibold">Department Name</Label>
                <Input
                  id="dep-name"
                  type="text"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Robotics & Autonomous Systems"
                  className="focus-visible:ring-violet-500"
                />
                {deptErrors.name && <p className="text-xs text-rose-600">{deptErrors.name}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dep-year" className="text-xs font-semibold">Established Year</Label>
                <Input
                  id="dep-year"
                  type="number"
                  value={deptForm.establishedYear}
                  onChange={(e) => setDeptForm((f) => ({ ...f, establishedYear: Number(e.target.value) }))}
                  className="tabular-nums focus-visible:ring-violet-500"
                />
                {deptErrors.establishedYear && <p className="text-xs text-rose-600">{deptErrors.establishedYear}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dep-building" className="text-xs font-semibold">Location / Block</Label>
                <Input
                  id="dep-building"
                  type="text"
                  value={deptForm.building}
                  onChange={(e) => setDeptForm((f) => ({ ...f, building: e.target.value }))}
                  placeholder="Innovation Hub, Floor 2"
                  className="focus-visible:ring-violet-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dep-hod" className="text-xs font-semibold">HOD Name</Label>
                <Input
                  id="dep-hod"
                  type="text"
                  value={deptForm.hodName}
                  onChange={(e) => setDeptForm((f) => ({ ...f, hodName: e.target.value }))}
                  placeholder="Dr. Vigneshwaran"
                  className="focus-visible:ring-violet-500"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dep-hod-email" className="text-xs font-semibold">HOD Email</Label>
                <Input
                  id="dep-hod-email"
                  type="email"
                  value={deptForm.hodEmail}
                  onChange={(e) => setDeptForm((f) => ({ ...f, hodEmail: e.target.value }))}
                  placeholder="vigneshwaran@buildx.edu"
                  className="focus-visible:ring-violet-500"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)} className="h-9 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={savingDept} className="h-9 bg-violet-700 text-xs hover:bg-violet-800">
                {savingDept ? 'Creating…' : 'Create Department'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign HOD Dialog */}
      <Dialog
        open={Boolean(hodTarget)}
        onOpenChange={(open) => !open && setHodTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">
              Assign Head of Department
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {hodTarget?.code ?? ''} · {hodTarget?.name ?? ''}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAssignHod} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="hod-name" className="text-xs font-semibold">Faculty Name</Label>
              <Input
                id="hod-name"
                type="text"
                value={hodForm.hodName}
                onChange={(e) => setHodForm((f) => ({ ...f, hodName: e.target.value }))}
                placeholder="Dr. Narayanan"
                className="h-10 text-xs focus-visible:ring-violet-500"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hod-email" className="text-xs font-semibold">Faculty Email</Label>
              <Input
                id="hod-email"
                type="email"
                value={hodForm.hodEmail}
                onChange={(e) => setHodForm((f) => ({ ...f, hodEmail: e.target.value }))}
                placeholder="narayanan@buildx.edu"
                className="h-10 text-xs focus-visible:ring-violet-500"
              />
            </div>

            {hodError && <p className="text-xs text-rose-600">{hodError}</p>}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setHodTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingHod} className="bg-violet-700 hover:bg-violet-800">
                {savingHod ? 'Saving…' : 'Save Assignment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Department Details Sheet */}
      <Sheet
        open={Boolean(detailDept)}
        onOpenChange={(open) => !open && setDetailDept(null)}
      >
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader className="border-b border-violet-100 pb-4">
            <SheetTitle className="text-lg font-bold text-slate-900">
              {detailDept?.name ?? 'Department'}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {detailDept
                ? `${detailDept.code} · Established ${detailDept.establishedYear}`
                : ''}
            </SheetDescription>
          </SheetHeader>

          {detailDept && (
            <div className="space-y-5 p-4">
              <div className="flex items-center justify-between">
                <StatusTag status={detailDept.status} />
                <span className="text-xs text-slate-500">{detailDept.building}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                  <Users className="h-5 w-5 text-violet-600" />
                  <p className="mt-3 text-xs text-slate-500">Students</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {detailDept.studentCount}
                  </p>
                </div>

                <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
                  <LayoutGrid className="h-5 w-5 text-indigo-600" />
                  <p className="mt-3 text-xs text-slate-500">Projects</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {detailDept.projectCount}
                  </p>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-violet-100 bg-white p-4">
                <div className="flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-violet-600" />
                  <h3 className="text-sm font-bold text-slate-900">HOD Information</h3>
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <p className="text-[11px] text-slate-500">Head of Department</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {detailDept.hodName ?? 'Unassigned'}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] text-slate-500">HOD Email</p>
                  <p className="mt-1 break-all text-xs font-medium text-slate-800">
                    {detailDept.hodEmail ?? '—'}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                onClick={() => {
                  const d = detailDept;
                  setDetailDept(null);
                  setHodTarget(d);
                  setHodForm({
                    hodName: d.hodName ?? '',
                    hodEmail: d.hodEmail ?? '',
                  });
                  setHodError('');
                }}
                className="h-10 w-full bg-violet-700 text-xs font-semibold hover:bg-violet-800"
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
