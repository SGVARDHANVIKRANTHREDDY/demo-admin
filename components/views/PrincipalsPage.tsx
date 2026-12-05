'use client';

import React, { useMemo, useState } from 'react';
import { MoreHorizontal, Plus, Search } from 'lucide-react';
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
import { formatDisplayDate, validatePrincipalInput } from '@/lib/analytics';
import { AvatarMonogram, EmptyState } from '@/components/common/UiPrimitives';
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

  const activeCount = state.principals.filter((p) => p.active).length;

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', email: '', institution: '', phone: '', active: true });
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

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Principal Accounts
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Create and manage principal logins for every institution on the platform.
            </p>
          </div>
          <Button type="button" onClick={openCreate} className="gap-1.5 self-start text-xs">
            <Plus className="h-3.5 w-3.5" />
            Create principal
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="shadow-none">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Principal accounts</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {state.principals.length}
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Active</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-emerald-700 tabular-nums">
              {activeCount}
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Institutions covered</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {state.principals.length} / 6
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden py-0 shadow-none">
        <div className="border-b border-slate-200 p-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              aria-label="Search principals"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search principals or institutions"
              className="h-9 bg-slate-50/70 pl-9 text-xs"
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
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:bg-slate-50/80">
                <TableHead className="px-4">Principal</TableHead>
                <TableHead className="px-4">Institution</TableHead>
                <TableHead className="px-4">Phone</TableHead>
                <TableHead className="px-4">Joined</TableHead>
                <TableHead className="px-4">Access</TableHead>
                <TableHead className="px-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <AvatarMonogram name={p.name} size="sm" tone="accent" />
                      <div>
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="text-[11px] text-slate-500">{p.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 font-medium text-slate-800">
                    {p.institution}
                  </TableCell>
                  <TableCell className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                    {p.phone}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-slate-500 tabular-nums">
                    {formatDisplayDate(p.joinedDate)}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <Switch
                        checked={p.active}
                        onCheckedChange={() => void togglePrincipalActive(p.id)}
                        aria-label={`Toggle access for ${p.name}`}
                      />
                      <span
                        className={`text-xs font-medium ${
                          p.active ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {p.active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${p.name}`}
                          />
                        }
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => openEdit(p)} className="text-xs">
                          Edit account
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => void sendPrincipalPasswordReset(p.id, p.email)}
                          className="text-xs"
                        >
                          Send password reset
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => void deletePrincipal(p.id)}
                          className="text-xs"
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
        )}
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Edit principal account' : 'Create principal account'}
            </DialogTitle>
            <DialogDescription>
              Grant institutional oversight access for a campus principal.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="pri-name" className="text-xs">
                Full name
              </Label>
              <Input
                id="pri-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Dr. Raghavendra"
              />
              {errors.name && <p className="text-xs text-rose-600">{errors.name}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pri-email" className="text-xs">
                  Email address
                </Label>
                <Input
                  id="pri-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="principal@college.edu"
                />
                {errors.email && <p className="text-xs text-rose-600">{errors.email}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pri-phone" className="text-xs">
                  Phone
                </Label>
                <Input
                  id="pri-phone"
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="+91 80 2662 4100"
                />
                {errors.phone && <p className="text-xs text-rose-600">{errors.phone}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pri-inst" className="text-xs">
                Institution
              </Label>
              <Input
                id="pri-inst"
                type="text"
                value={form.institution}
                onChange={(e) => setForm((f) => ({ ...f, institution: e.target.value }))}
                placeholder="BuildX School of Engineering"
              />
              {errors.institution && <p className="text-xs text-rose-600">{errors.institution}</p>}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create account'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
