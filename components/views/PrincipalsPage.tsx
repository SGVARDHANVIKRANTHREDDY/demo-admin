
'use client';

import React, { useMemo, useState } from 'react';
import {
  MoreHorizontal,
  Plus,
  Search,
  Users,
  UserCheck,
  UserX,
  Building2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/controls';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { useBuildX } from '@/context/BuildXContext';
import {
  computeDashboardMetrics,
  formatDisplayDate,
  validatePrincipalInput,
} from '@/lib/analytics';
import { AvatarMonogram, EmptyState, StatusTag } from '@/components/common/UiPrimitives';
import type { Principal } from '@/types/buildx';

export function PrincipalsPage() {
  const {
    state,
    addPrincipal,
    updatePrincipal,
    togglePrincipalActive,
    sendPrincipalPasswordReset,
    deletePrincipal,
  } = useBuildX();

  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Principal | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    institution: '',
    phone: '',
    active: true,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (!q) return state.principals;

    return state.principals.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.institution.toLowerCase().includes(q),
    );
  }, [state.principals, query]);

  const totalCount = state.principals.length;
  const activeCount = state.principals.filter((p) => p.active).length;
  const inactiveCount = totalCount - activeCount;
  const institutionsCovered = useMemo(
    () => computeDashboardMetrics(state).institutionsCovered,
    [state],
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      email: '',
      institution: '',
      phone: '',
      active: true,
    });
    setErrors({});
    setModalOpen(true);
  };

  const openEdit = (p: Principal) => {
    setEditing(p);

    setForm({
      name: p.name,
      email: p.email,
      institution: p.institution,
      phone: p.phone,
      active: p.active,
    });

    setErrors({});
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const val = validatePrincipalInput(form);

    if (!val.valid) {
      setErrors(val.errors);
      return;
    }

    setSaving(true);

    let ok = false;

    if (editing) {
      ok = await updatePrincipal(editing.id, {
        name: form.name.trim(),
        email: form.email.trim(),
        institution: form.institution.trim(),
        phone: form.phone.trim(),
        active: form.active,
      });
    } else {
      ok = await addPrincipal({
        name: form.name.trim(),
        email: form.email.trim(),
        institution: form.institution.trim(),
        phone: form.phone.trim(),
        active: form.active,
      });
    }

    setSaving(false);

    if (ok) {
      setModalOpen(false);
    }
  };

  const statCards = [
    {
      title: 'Total Principals',
      value: totalCount,
      subtitle: 'Registered accounts',
      icon: Users,
      iconClass: 'bx-accent-icon border',
      valueColor: 'text-slate-900',
    },
    {
      title: 'Active',
      value: activeCount,
      subtitle: 'Currently enabled',
      icon: UserCheck,
      iconClass: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
      valueColor: 'text-emerald-700',
    },
    {
      title: 'Inactive',
      value: inactiveCount,
      subtitle: 'Currently disabled',
      icon: UserX,
      iconClass: 'border border-slate-200 bg-slate-100 text-slate-600',
      valueColor: 'text-slate-600',
    },
    {
      title: 'Institutions Covered',
      value: institutionsCovered,
      subtitle: 'Unique campuses',
      icon: Building2,
      iconClass: 'bx-accent-icon border',
      valueColor: 'text-slate-900',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <Card className="bx-page-banner overflow-hidden border py-0 shadow-none">
        <CardContent className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Principal Accounts
            </h1>

            <p className="mt-1 text-sm text-slate-600">
              Create and manage principal logins for every institution on the platform.
            </p>
          </div>

          <Button
            type="button"
            onClick={openCreate}
            className="bx-accent-btn h-10 gap-2 self-start rounded-lg px-4 text-xs font-semibold sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            Create Principal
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
              className="border border-slate-200 bg-white py-0 shadow-none transition-colors hover:border-[var(--bx-accent-border)]"
            >
              <CardContent className="flex items-center justify-between p-5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">
                    {item.title}
                  </p>

                  <p className={`mt-2 font-display text-2xl font-bold tabular-nums ${item.valueColor}`}>
                    {item.value}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {item.subtitle}
                  </p>
                </div>

                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.iconClass}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Principals Table */}
      <Card className="overflow-hidden border border-slate-200 bg-white py-0 shadow-none">
        {/* Search Header */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              All Principal Accounts
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Manage institutional access and account details.
            </p>
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />

            <Input
              type="text"
              aria-label="Search principals"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search principals or institutions..."
              className="h-10 rounded-lg border-slate-200 bg-slate-50 pl-9 text-xs"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No principal accounts found"
            description="No principals matched your search criteria."
            actionLabel="Clear search"
            onAction={() => setQuery('')}
          />
        ) : (
          <div className="w-full overflow-x-auto">
            <Table className="min-w-[850px] text-xs">
              <TableHeader>
                <TableRow className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 hover:bg-slate-50/80">
                  <TableHead className="h-10 px-5">Principal</TableHead>
                  <TableHead className="h-10 px-5">Institution</TableHead>
                  <TableHead className="h-10 px-5">Phone</TableHead>
                  <TableHead className="h-10 px-5">Joined</TableHead>
                  <TableHead className="h-10 px-5">Access Status</TableHead>
                  <TableHead className="h-10 px-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filtered.map((p) => (
                  <TableRow
                    key={p.id}
                    className="border-b border-slate-100 transition-colors hover:bg-[var(--bx-surface-tint)]"
                  >
                    <TableCell className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <AvatarMonogram
                          name={p.name}
                          size="sm"
                          tone="accent"
                        />

                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">
                            {p.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {p.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="px-5 py-3.5 font-medium text-slate-700">
                      {p.institution}
                    </TableCell>

                    <TableCell className="px-5 py-3.5 font-mono text-slate-600 tabular-nums">
                      {p.phone}
                    </TableCell>

                    <TableCell className="px-5 py-3.5 text-slate-500 tabular-nums">
                      {formatDisplayDate(p.joinedDate)}
                    </TableCell>

                    <TableCell className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <Switch
                          checked={p.active}
                          onCheckedChange={() => void togglePrincipalActive(p.id)}
                          aria-label={`Toggle access for ${p.name}`}
                        />

                        <StatusTag status={p.active ? 'Active' : 'Inactive'} />
                      </div>
                    </TableCell>

                    <TableCell className="px-5 py-3.5 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${p.name}`}
                              className="rounded-lg text-slate-500 hover:bg-[var(--bx-accent-soft)] hover:text-[var(--bx-accent-soft-text)]"
                            />
                          }
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem
                            onClick={() => openEdit(p)}
                            className="cursor-pointer text-xs"
                          >
                            Edit account
                          </DropdownMenuItem>

                          <DropdownMenuItem
                            onClick={() =>
                              void sendPrincipalPasswordReset(p.id, p.email)
                            }
                            className="cursor-pointer text-xs"
                          >
                            Send password reset
                          </DropdownMenuItem>

                          <DropdownMenuSeparator />

                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => void deletePrincipal(p.id)}
                            className="cursor-pointer text-xs"
                          >
                            Remove account
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {filtered.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50/50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-slate-500">
              Showing <span className="font-semibold text-slate-700">{filtered.length}</span> principal accounts
            </p>

            <p className="text-[11px] text-slate-400">
              BuildX Administration
            </p>
          </div>
        )}
      </Card>

      {/* Create / Edit Principal Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">
              {editing ? 'Edit Principal Account' : 'Create Principal Account'}
            </DialogTitle>

            <DialogDescription className="text-xs text-slate-500">
              Grant institutional oversight access for a campus principal.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="pri-name" className="text-xs font-semibold text-slate-700">
                Full Name
              </Label>

              <Input
                id="pri-name"
                type="text"
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="Dr. Raghavendra"
                className="h-10 text-xs focus-visible:ring-indigo-500"
              />

              {errors.name && (
                <p className="text-xs text-rose-600">{errors.name}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pri-email" className="text-xs font-semibold text-slate-700">
                  Email Address
                </Label>

                <Input
                  id="pri-email"
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="principal@college.edu"
                  className="h-10 text-xs focus-visible:ring-indigo-500"
                />

                {errors.email && (
                  <p className="text-xs text-rose-600">{errors.email}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pri-phone" className="text-xs font-semibold text-slate-700">
                  Phone
                </Label>

                <Input
                  id="pri-phone"
                  type="text"
                  value={form.phone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  placeholder="+91 80 2662 4100"
                  className="h-10 text-xs focus-visible:ring-indigo-500"
                />

                {errors.phone && (
                  <p className="text-xs text-rose-600">{errors.phone}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pri-inst" className="text-xs font-semibold text-slate-700">
                Institution
              </Label>

              <Input
                id="pri-inst"
                type="text"
                value={form.institution}
                onChange={(e) =>
                  setForm((f) => ({ ...f, institution: e.target.value }))
                }
                placeholder="BuildX School of Engineering"
                className="h-10 text-xs focus-visible:ring-indigo-500"
              />

              {errors.institution && (
                <p className="text-xs text-rose-600">{errors.institution}</p>
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="h-9 text-xs"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                disabled={saving}
                className="bx-accent-btn h-9 text-xs"
              >
                {saving
                  ? 'Saving…'
                  : editing
                    ? 'Save Changes'
                    : 'Create Account'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
