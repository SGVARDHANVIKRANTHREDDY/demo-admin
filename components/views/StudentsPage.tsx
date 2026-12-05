
'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  Download,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Check,
  Minus,
  Ban,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/controls';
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input, Label } from '@/components/ui/input-primitives';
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
import {
  countStudentStatuses,
  filterStudents,
  formatDisplayDate,
  validateStudentInput,
} from '@/lib/analytics';
import {
  AvatarMonogram,
  EmptyState,
  Pagination,
  StatusTag,
} from '@/components/common/UiPrimitives';
import type { AccountStatus, Student } from '@/types/buildx';

const PAGE_SIZE = 10;

export function StudentsPage() {
  const {
    state,
    addStudent,
    updateStudent,
    setStudentStatus,
    bulkUpdateStudentStatus,
    deleteStudents,
    showToast,
    pendingCreateModal,
    setPendingCreateModal,
  } = useBuildX();

  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [drawerStudent, setDrawerStudent] = useState<Student | null>(null);
  const [saving, setSaving] = useState(false);

  const [formState, setFormState] = useState({
    name: '',
    email: '',
    studentId: '',
    departmentCode: 'CSE',
    year: 1 as 1 | 2 | 3 | 4,
    status: 'Active' as AccountStatus,
    phone: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const statusCounts = useMemo(
    () => countStudentStatuses(state.students),
    [state.students],
  );

  const filtered = useMemo(
    () => filterStudents(state.students, query, deptFilter, yearFilter, statusFilter),
    [state.students, query, deptFilter, yearFilter, statusFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const allOnPageSelected =
    paginated.length > 0 &&
    paginated.every((s) => selectedIds.includes(s.id));

  const toggleSelectAllPage = () => {
    if (allOnPageSelected) {
      const pageSet = new Set(paginated.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...paginated.map((s) => s.id)])),
      );
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id],
    );
  };

  const effectiveAddModalOpen =
    addModalOpen || pendingCreateModal === 'student';

  const closeAddModal = () => {
    setAddModalOpen(false);
    if (pendingCreateModal === 'student') {
      setPendingCreateModal(null);
    }
  };

  const openAddModal = useCallback(() => {
    setEditingStudent(null);
    setFormState({
      name: '',
      email: '',
      studentId: `BX2026CS${String(100 + state.students.length).slice(-3)}`,
      departmentCode: 'CSE',
      year: 1,
      status: 'Active',
      phone: '',
    });
    setFormErrors({});
    setAddModalOpen(true);
  }, [state.students.length]);

  const openEditModal = (stu: Student) => {
    setEditingStudent(stu);
    setFormState({
      name: stu.name,
      email: stu.email,
      studentId: stu.studentId,
      departmentCode: stu.departmentCode,
      year: stu.year,
      status: stu.status,
      phone: stu.phone ?? '',
    });
    setFormErrors({});
    setAddModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = validateStudentInput(formState);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }

    setSaving(true);
    let ok = false;

    if (editingStudent) {
      ok = await updateStudent(editingStudent.id, {
        name: formState.name.trim(),
        email: formState.email.trim(),
        studentId: formState.studentId.trim().toUpperCase(),
        departmentCode: formState.departmentCode,
        year: formState.year,
        status: formState.status,
        phone: formState.phone.trim() || undefined,
      });
    } else {
      ok = await addStudent({
        name: formState.name.trim(),
        email: formState.email.trim(),
        studentId: formState.studentId.trim().toUpperCase(),
        departmentCode: formState.departmentCode,
        year: formState.year,
        status: formState.status,
        phone: formState.phone.trim() || undefined,
        gpa: '8.5',
      });

      if (ok) setPage(1);
    }

    setSaving(false);

    if (ok) {
      closeAddModal();
    }
  };

  const handleExportCsv = () => {
    const params = new URLSearchParams({
      q: query,
      dept: deptFilter,
      year: yearFilter,
      status: statusFilter,
    });

    const a = document.createElement('a');
    a.href = `/api/students/export?${params.toString()}`;
    a.download = 'buildx-students.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();

    showToast(`Exported ${filtered.length} student records to CSV.`);
  };

  return (
    <div className="space-y-6">

      {/* Page Header - Green Theme */}
      <Card className="overflow-hidden border border-emerald-200/80 bg-gradient-to-r from-emerald-50 via-white to-green-50 shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-emerald-900">
              Students &amp; Accounts
            </h1>
            <p className="mt-1 text-sm text-emerald-700/80">
              Manage student portal enrollment, account access, and status controls.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleExportCsv}
              className="gap-2 border-emerald-200 bg-white text-xs text-emerald-800 hover:bg-emerald-50"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>

            <Button
              type="button"
              onClick={openAddModal}
              className="gap-2 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Add student
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Statistics Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

        {/* Total Students */}
        <Card className="border-emerald-100 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-sm font-medium text-slate-500">
                Total Students
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {state.students.length}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Registered accounts
              </p>
            </div>

            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Users className="h-6 w-6" strokeWidth={1.8} />
            </div>
          </CardContent>
        </Card>

        {/* Active */}
        <Card className="border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-sm font-medium text-slate-500">Active</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
                {statusCounts.Active}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Accounts enabled
              </p>
            </div>

            <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Users className="h-6 w-6" strokeWidth={1.8} />
              <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Inactive */}
        <Card className="border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-sm font-medium text-slate-500">Inactive</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-700 tabular-nums">
                {statusCounts.Inactive}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Accounts not active
              </p>
            </div>

            <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <Users className="h-6 w-6" strokeWidth={1.8} />
              <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-slate-500 text-white">
                <Minus className="h-3 w-3" strokeWidth={3} />
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Suspended */}
        <Card className="border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-sm font-medium text-slate-500">Suspended</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-rose-700 tabular-nums">
                {statusCounts.Suspended}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Access restricted
              </p>
            </div>

            <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Users className="h-6 w-6" strokeWidth={1.8} />
              <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 text-white">
                <Ban className="h-3 w-3" strokeWidth={2.5} />
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Student Table and Filters */}
      <Card className="overflow-hidden border border-emerald-100 py-0 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />

            <Input
              type="text"
              aria-label="Search students"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name, email, or student ID"
              className="h-10 bg-slate-50/70 pl-9 text-xs focus-visible:ring-emerald-500"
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
              <SelectTrigger aria-label="Filter by department" className="h-10 w-40 bg-white text-xs">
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
              value={yearFilter}
              onValueChange={(v) => {
                if (v) {
                  setYearFilter(v);
                  setPage(1);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by year" className="h-10 w-32 bg-white text-xs">
                <SelectValue>
                  {yearFilter === 'all' ? 'All years' : `Year ${yearFilter}`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All years</SelectItem>
                <SelectItem value="1">Year 1</SelectItem>
                <SelectItem value="2">Year 2</SelectItem>
                <SelectItem value="3">Year 3</SelectItem>
                <SelectItem value="4">Year 4</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(v) => {
                if (v) {
                  setStatusFilter(v);
                  setPage(1);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by status" className="h-10 w-36 bg-white text-xs">
                <SelectValue>
                  {statusFilter === 'all' ? 'All status' : statusFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
                <SelectItem value="Suspended">Suspended</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs">
            <span className="font-medium text-emerald-800 tabular-nums">
              {selectedIds.length} student(s) selected
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const ok = await bulkUpdateStudentStatus(selectedIds, 'Active');
                  if (ok) setSelectedIds([]);
                }}
                className="gap-1 bg-white text-emerald-700 hover:bg-emerald-50"
              >
                <UserCheck className="h-3.5 w-3.5" />
                Activate
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const ok = await bulkUpdateStudentStatus(selectedIds, 'Suspended');
                  if (ok) setSelectedIds([]);
                }}
                className="gap-1 bg-white text-amber-800 hover:bg-amber-50"
              >
                <UserX className="h-3.5 w-3.5" />
                Suspend
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const ok = await deleteStudents(selectedIds);
                  if (ok) setSelectedIds([]);
                }}
                className="gap-1 bg-white text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </Button>
            </div>
          </div>
        )}

        {paginated.length === 0 ? (
          <EmptyState
            title="No matching students"
            description="Adjust your search query or clear the active department, year, or status filters."
            actionLabel="Reset filters"
            onAction={() => {
              setQuery('');
              setDeptFilter('all');
              setYearFilter('all');
              setStatusFilter('all');
            }}
          />
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-xs font-semibold text-slate-600 hover:bg-slate-50/80">
                <TableHead className="w-10 px-4">
                  <Checkbox
                    aria-label="Select all students on page"
                    checked={allOnPageSelected}
                    onCheckedChange={() => toggleSelectAllPage()}
                  />
                </TableHead>
                <TableHead className="px-4">Student</TableHead>
                <TableHead className="px-4">Student ID</TableHead>
                <TableHead className="px-4">Department</TableHead>
                <TableHead className="px-4">Year</TableHead>
                <TableHead className="px-4">Status</TableHead>
                <TableHead className="px-4">Joined</TableHead>
                <TableHead className="px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {paginated.map((s) => (
                <TableRow key={s.id} className="transition-colors hover:bg-emerald-50/40">
                  <TableCell className="px-4 py-3">
                    <Checkbox
                      aria-label={`Select ${s.name}`}
                      checked={selectedIds.includes(s.id)}
                      onCheckedChange={() => toggleRow(s.id)}
                    />
                  </TableCell>

                  <TableCell className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setDrawerStudent(s)}
                      className="group flex cursor-pointer items-center gap-3 text-left"
                    >
                      <AvatarMonogram name={s.name} size="sm" tone="slate" />
                      <div>
                        <p className="font-semibold text-slate-900 transition-colors group-hover:text-emerald-700">
                          {s.name}
                        </p>
                        <p className="text-[11px] text-slate-500">{s.email}</p>
                      </div>
                    </button>
                  </TableCell>

                  <TableCell className="px-4 py-3 font-mono text-slate-700">
                    {s.studentId}
                  </TableCell>

                  <TableCell className="px-4 py-3 font-medium text-slate-700">
                    {s.departmentCode}
                  </TableCell>

                  <TableCell className="px-4 py-3 text-slate-600 tabular-nums">
                    Year {s.year}
                  </TableCell>

                  <TableCell className="px-4 py-3">
                    <StatusTag status={s.status} />
                  </TableCell>

                  <TableCell className="px-4 py-3 text-slate-500 tabular-nums">
                    {formatDisplayDate(s.joinedDate)}
                  </TableCell>

                  <TableCell className="px-4 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${s.name}`}
                          />
                        }
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </DropdownMenuTrigger>

                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem
                          onClick={() => setDrawerStudent(s)}
                          className="text-xs"
                        >
                          View profile
                        </DropdownMenuItem>

                        <DropdownMenuItem
                          onClick={() => openEditModal(s)}
                          className="text-xs"
                        >
                          Edit details
                        </DropdownMenuItem>

                        {s.status !== 'Active' && (
                          <DropdownMenuItem
                            onClick={() => void setStudentStatus(s.id, 'Active')}
                            className="text-xs text-emerald-700"
                          >
                            Activate account
                          </DropdownMenuItem>
                        )}

                        {s.status !== 'Suspended' && (
                          <DropdownMenuItem
                            onClick={() => void setStudentStatus(s.id, 'Suspended')}
                            className="text-xs text-amber-700"
                          >
                            Suspend account
                          </DropdownMenuItem>
                        )}

                        <DropdownMenuSeparator />

                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => void deleteStudents([s.id])}
                          className="text-xs"
                        >
                          Delete student
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <Pagination
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          itemLabel="students"
          onPageChange={setPage}
        />
      </Card>

      {/* Add / Edit Student Dialog */}
      <Dialog
        open={effectiveAddModalOpen}
        onOpenChange={(open) => {
          if (!open) closeAddModal();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingStudent ? 'Edit student account' : 'Add student account'}
            </DialogTitle>
            <DialogDescription>
              Provision institutional portal credentials and department enrollment.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveStudent} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="stu-name" className="text-xs">Full name</Label>
              <Input
                id="stu-name"
                type="text"
                value={formState.name}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="e.g. Karthikeya"
              />
              {formErrors.name && (
                <p className="text-xs text-rose-600">{formErrors.name}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="stu-email" className="text-xs">
                  Institutional email
                </Label>
                <Input
                  id="stu-email"
                  type="email"
                  value={formState.email}
                  onChange={(e) =>
                    setFormState((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="name@student.buildx.edu"
                />
                {formErrors.email && (
                  <p className="text-xs text-rose-600">{formErrors.email}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="stu-id" className="text-xs">Student ID</Label>
                <Input
                  id="stu-id"
                  type="text"
                  value={formState.studentId}
                  onChange={(e) =>
                    setFormState((f) => ({ ...f, studentId: e.target.value }))
                  }
                  placeholder="BX2026CS101"
                  className="font-mono"
                />
                {formErrors.studentId && (
                  <p className="text-xs text-rose-600">{formErrors.studentId}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="stu-dept" className="text-xs">Department</Label>
                <Select
                  value={formState.departmentCode}
                  onValueChange={(v) =>
                    v && setFormState((f) => ({ ...f, departmentCode: v }))
                  }
                >
                  <SelectTrigger id="stu-dept" className="w-full">
                    <SelectValue>{formState.departmentCode}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {state.departments.map((d) => (
                      <SelectItem key={d.id} value={d.code}>
                        {d.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="stu-year" className="text-xs">Academic year</Label>
                <Select
                  value={String(formState.year)}
                  onValueChange={(v) =>
                    v && setFormState((f) => ({
                      ...f,
                      year: Number(v) as 1 | 2 | 3 | 4,
                    }))
                  }
                >
                  <SelectTrigger id="stu-year" className="w-full">
                    <SelectValue>{`Year ${formState.year}`}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Year 1</SelectItem>
                    <SelectItem value="2">Year 2</SelectItem>
                    <SelectItem value="3">Year 3</SelectItem>
                    <SelectItem value="4">Year 4</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="stu-status" className="text-xs">Status</Label>
                <Select
                  value={formState.status}
                  onValueChange={(v) =>
                    v && setFormState((f) => ({
                      ...f,
                      status: v as AccountStatus,
                    }))
                  }
                >
                  <SelectTrigger id="stu-status" className="w-full">
                    <SelectValue>{formState.status}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                    <SelectItem value="Suspended">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stu-phone" className="text-xs">
                Phone (optional)
              </Label>
              <Input
                id="stu-phone"
                type="text"
                value={formState.phone}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, phone: e.target.value }))
                }
                placeholder="+91 98450 00000"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeAddModal}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {saving
                  ? 'Saving…'
                  : editingStudent
                    ? 'Save changes'
                    : 'Create student'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Student Profile Drawer */}
      <Sheet
        open={Boolean(drawerStudent)}
        onOpenChange={(open) => !open && setDrawerStudent(null)}
      >
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader className="border-b border-slate-100 pb-4">
            <SheetTitle>{drawerStudent?.name ?? 'Student profile'}</SheetTitle>
            <SheetDescription className="font-mono text-xs">
              {drawerStudent?.studentId}
            </SheetDescription>
          </SheetHeader>

          {drawerStudent && (
            <div className="space-y-6 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <AvatarMonogram
                    name={drawerStudent.name}
                    size="lg"
                    tone="accent"
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {drawerStudent.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {drawerStudent.email}
                    </p>
                  </div>
                </div>
                <StatusTag status={drawerStudent.status} />
              </div>

              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50 text-xs">
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Student ID</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {drawerStudent.studentId}
                  </dd>
                </div>

                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Department</dt>
                  <dd className="font-medium text-slate-900">
                    {drawerStudent.departmentCode}
                  </dd>
                </div>

                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Enrollment Year</dt>
                  <dd className="font-medium text-slate-900">
                    Year {drawerStudent.year}
                  </dd>
                </div>

                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Current CGPA</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {drawerStudent.gpa ?? '8.5'}
                  </dd>
                </div>

                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Submitted Projects</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {drawerStudent.projectsCount}
                  </dd>
                </div>

                <div className="flex justify-between px-4 py-3">
                  <dt className="text-slate-500">Joined</dt>
                  <dd className="font-medium text-slate-900">
                    {formatDisplayDate(drawerStudent.joinedDate)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const s = drawerStudent;
                    setDrawerStudent(null);
                    openEditModal(s);
                  }}
                  className="flex-1 text-xs"
                >
                  Edit profile
                </Button>

                <Button
                  type="button"
                  onClick={async () => {
                    const next: AccountStatus =
                      drawerStudent.status === 'Active'
                        ? 'Suspended'
                        : 'Active';

                    const ok = await setStudentStatus(drawerStudent.id, next);

                    if (ok) {
                      setDrawerStudent({ ...drawerStudent, status: next });
                    }
                  }}
                  className="flex-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                >
                  {drawerStudent.status === 'Active'
                    ? 'Suspend account'
                    : 'Activate account'}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
