import React, { useMemo, useState } from 'react';
import { Eye, Mail, Send, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Textarea } from '@/components/ui/textarea';
import { useBuildX } from '../../context/BuildXContext';
import { ProjectSearchPicker } from './ProjectSearchPicker';
import {
  buildRoleFormattedDispatches,
  formatFormalEmailForRecipient,
  resolveBulkEmailRecipients,
  validateBulkEmailInput,
  type BulkEmailRecipient,
} from '../../utils/analytics';
import type { EmailCampaignLog } from '../../types/buildx';

type FormatPreviewRole = 'Student' | 'HOD' | 'Principal';

export function BulkEmailPanel({
  senderName,
  senderEmail,
  smtpHost,
}: {
  senderName: string;
  senderEmail: string;
  smtpHost: string;
}) {
  const { state, sendBulkEmail } = useBuildX();

  const [includeStudents, setIncludeStudents] = useState(true);
  const [includeHods, setIncludeHods] = useState(true);
  const [includePrincipals, setIncludePrincipals] = useState(true);
  const [accountStatus, setAccountStatus] = useState<'Active' | 'All'>('Active');
  const [departmentCode, setDepartmentCode] = useState<string>('all');
  const [projectId, setProjectId] = useState<string>('all');
  const [customEmailsRaw, setCustomEmailsRaw] = useState('');

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previewRoleTab, setPreviewRoleTab] = useState<FormatPreviewRole>('Student');

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewQuery, setPreviewQuery] = useState('');
  const [inspectedRecipient, setInspectedRecipient] = useState<BulkEmailRecipient | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmPreviewRole, setConfirmPreviewRole] = useState<string>('Student');
  const [inspectedLog, setInspectedLog] = useState<EmailCampaignLog | null>(null);

  const platformName = state.settings.general.platformName;

  const resolution = useMemo(
    () =>
      resolveBulkEmailRecipients(state, {
        includeStudents,
        includeHods,
        includePrincipals,
        accountStatus,
        departmentCode,
        projectId,
        customEmailsRaw,
      }),
    [
      state,
      includeStudents,
      includeHods,
      includePrincipals,
      accountStatus,
      departmentCode,
      projectId,
      customEmailsRaw,
    ],
  );

  const isEntireCampus =
    includeStudents &&
    includeHods &&
    includePrincipals &&
    departmentCode === 'all' &&
    projectId === 'all';
  const isOnlyStudents =
    includeStudents &&
    !includeHods &&
    !includePrincipals &&
    departmentCode === 'all' &&
    projectId === 'all';
  const isOnlyHods =
    !includeStudents &&
    includeHods &&
    !includePrincipals &&
    departmentCode === 'all' &&
    projectId === 'all';
  const isOnlyPrincipals =
    !includeStudents &&
    !includeHods &&
    includePrincipals &&
    departmentCode === 'all' &&
    projectId === 'all';

  const applyPreset = (preset: 'all' | 'students' | 'hods' | 'principals') => {
    setErrors((prev) => ({ ...prev, recipients: '' }));
    if (preset === 'all') {
      setIncludeStudents(true);
      setIncludeHods(true);
      setIncludePrincipals(true);
      setDepartmentCode('all');
      setProjectId('all');
    } else if (preset === 'students') {
      setIncludeStudents(true);
      setIncludeHods(false);
      setIncludePrincipals(false);
      setPreviewRoleTab('Student');
    } else if (preset === 'hods') {
      setIncludeStudents(false);
      setIncludeHods(true);
      setIncludePrincipals(false);
      setPreviewRoleTab('HOD');
    } else {
      setIncludeStudents(false);
      setIncludeHods(false);
      setIncludePrincipals(true);
      setDepartmentCode('all');
      setProjectId('all');
      setPreviewRoleTab('Principal');
    }
  };

  const availablePreviewRoles = useMemo<FormatPreviewRole[]>(() => {
    const roles: FormatPreviewRole[] = [];
    if (resolution.counts.students > 0) roles.push('Student');
    if (resolution.counts.hods > 0) roles.push('HOD');
    if (resolution.counts.principals > 0) roles.push('Principal');
    return roles.length > 0 ? roles : ['Student', 'HOD', 'Principal'];
  }, [resolution.counts]);

  const effectivePreviewRole: FormatPreviewRole = availablePreviewRoles.includes(previewRoleTab)
    ? previewRoleTab
    : availablePreviewRoles[0];

  const sampleRecipientForRole = useMemo<BulkEmailRecipient>(() => {
    const match = resolution.recipients.find((r) => r.role === effectivePreviewRole);
    if (match) return match;

    if (effectivePreviewRole === 'Student') {
      const s = state.students[0];
      return {
        name: s?.name ?? 'Karthikeya',
        email: s?.email ?? 'karthikeya0@student.buildx.edu',
        role: 'Student',
        departmentCode: s?.departmentCode ?? 'IT',
      };
    }
    if (effectivePreviewRole === 'HOD') {
      const d = state.departments.find((dept) => dept.hodName && dept.hodEmail) ?? state.departments[0];
      return {
        name: d?.hodName ?? 'Dr. Harishankar',
        email: d?.hodEmail ?? 'harishankar@buildx.edu',
        role: 'HOD',
        departmentCode: d?.code ?? 'CSM',
        departmentName: d?.name ?? 'Artificial Intelligence & Machine Learning',
      };
    }
    const p = state.principals[0];
    return {
      name: p?.name ?? 'Dr. Raghavendra',
      email: p?.email ?? 'principal@buildx.edu',
      role: 'Principal',
      institution: p?.institution ?? 'BuildX School of Engineering',
    };
  }, [resolution.recipients, effectivePreviewRole, state.students, state.departments, state.principals]);

  const liveFormattedSample = useMemo(
    () =>
      formatFormalEmailForRecipient(sampleRecipientForRole, {
        subject,
        body,
        senderName,
        platformName,
      }),
    [sampleRecipientForRole, subject, body, senderName, platformName],
  );

  const audienceSummary = useMemo(() => {
    const groups: string[] = [];
    if (resolution.counts.students > 0) {
      groups.push(
        `${accountStatus === 'Active' ? 'Active ' : ''}Students (${resolution.counts.students})`,
      );
    }
    if (resolution.counts.hods > 0) {
      groups.push(`Department HODs (${resolution.counts.hods})`);
    }
    if (resolution.counts.principals > 0) {
      groups.push(
        `${accountStatus === 'Active' ? 'Active ' : ''}Principals (${resolution.counts.principals})`,
      );
    }
    if (resolution.counts.custom > 0) {
      groups.push(`Additional (${resolution.counts.custom})`);
    }
    const base =
      isEntireCampus &&
      resolution.counts.students > 0 &&
      resolution.counts.hods > 0 &&
      resolution.counts.principals > 0
        ? `Entire campus (${accountStatus === 'Active' ? 'Active' : 'All'} accounts)`
        : groups.join(', ') || 'No recipients';
    if (projectId !== 'all') {
      const proj = state.projects.find((p) => p.id === projectId);
      const projTag = proj ? `Project ${proj.code} (${proj.title})` : 'Selected project';
      return `${base || 'No matching recipients'} · ${projTag}`;
    }
    if (departmentCode !== 'all') {
      return `${base} · ${departmentCode} dept`;
    }
    return base;
  }, [resolution.counts, accountStatus, departmentCode, projectId, state.projects, isEntireCampus]);

  const filteredPreviewRecipients = useMemo(() => {
    const q = previewQuery.trim().toLowerCase();
    if (!q) return resolution.recipients;
    return resolution.recipients.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        (r.departmentCode ?? '').toLowerCase().includes(q),
    );
  }, [resolution.recipients, previewQuery]);

  const plannedDispatch = useMemo(
    () =>
      buildRoleFormattedDispatches(resolution.recipients, {
        subject,
        body,
        senderName,
        platformName,
      }),
    [resolution.recipients, subject, body, senderName, platformName],
  );

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateBulkEmailInput({
      subject,
      body,
      recipientCount: resolution.recipients.length,
      invalidEmails: resolution.invalidEmails,
    });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setConfirmPreviewRole(plannedDispatch.rolePreviews[0]?.role ?? 'Student');
    setConfirmOpen(true);
  };

  const handleConfirmSend = () => {
    sendBulkEmail({
      subject,
      audienceSummary,
      recipients: plannedDispatch.dispatches.map((d) => ({ name: d.name, email: d.email })),
      rolePreviews: plannedDispatch.rolePreviews,
    });
    setConfirmOpen(false);
    setSubject('');
    setBody('');
    setErrors({});
  };

  const selectedDeptLabel =
    departmentCode === 'all'
      ? 'All departments'
      : (() => {
          const dept = state.departments.find((d) => d.code === departmentCode);
          return dept ? `${dept.code} — ${dept.name}` : departmentCode;
        })();

  return (
    <>
      <Card id="bulk-email" className="shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Mail className="h-4 w-4 text-[var(--bx-accent)]" />
            Bulk Email &amp; Broadcast Management
          </CardTitle>
          <CardDescription className="text-xs">
            Send a formal email to the entire campus or specific roles. Salutations, department
            details, and college headers adapt automatically per account type.
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleRequestSend} noValidate>
          <CardContent className="space-y-5">
            {/* Quick presets */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-700">Quick audience presets</p>
              <div
                role="group"
                aria-label="Quick audience presets"
                className="flex flex-wrap gap-2"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={isEntireCampus ? 'default' : 'outline'}
                  onClick={() => applyPreset('all')}
                  className="text-xs"
                >
                  All people (Entire campus)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={isOnlyStudents ? 'default' : 'outline'}
                  onClick={() => applyPreset('students')}
                  className="text-xs"
                >
                  All students
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={isOnlyHods ? 'default' : 'outline'}
                  onClick={() => applyPreset('hods')}
                  className="text-xs"
                >
                  All HODs
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={isOnlyPrincipals ? 'default' : 'outline'}
                  onClick={() => applyPreset('principals')}
                  className="text-xs"
                >
                  All principals
                </Button>
              </div>
            </div>

            {/* Granular group checkboxes */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 transition-colors hover:bg-slate-50">
                <span className="flex items-center gap-2.5">
                  <Checkbox
                    checked={includeStudents}
                    onCheckedChange={(checked) => {
                      setIncludeStudents(Boolean(checked));
                      setErrors((prev) => ({ ...prev, recipients: '' }));
                    }}
                    aria-label="Include students"
                  />
                  <span className="text-xs font-medium text-slate-800">Students</span>
                </span>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  {resolution.counts.students}
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 transition-colors hover:bg-slate-50">
                <span className="flex items-center gap-2.5">
                  <Checkbox
                    checked={includeHods}
                    onCheckedChange={(checked) => {
                      setIncludeHods(Boolean(checked));
                      setErrors((prev) => ({ ...prev, recipients: '' }));
                    }}
                    aria-label="Include department HODs"
                  />
                  <span className="text-xs font-medium text-slate-800">Department HODs</span>
                </span>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  {resolution.counts.hods}
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 transition-colors hover:bg-slate-50">
                <span className="flex items-center gap-2.5">
                  <Checkbox
                    checked={includePrincipals}
                    onCheckedChange={(checked) => {
                      setIncludePrincipals(Boolean(checked));
                      setErrors((prev) => ({ ...prev, recipients: '' }));
                    }}
                    aria-label="Include principals"
                  />
                  <span className="text-xs font-medium text-slate-800">Principals</span>
                </span>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  {resolution.counts.principals}
                </span>
              </label>
            </div>

            {errors.recipients && (
              <p className="text-xs font-medium text-rose-600">{errors.recipients}</p>
            )}

            {/* Scope filters */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-project" className="text-xs">
                  Project scope
                </Label>
                <ProjectSearchPicker
                  id="bulk-project"
                  ariaLabel="Project scope"
                  projects={state.projects}
                  value={projectId}
                  onChange={(v) => {
                    setProjectId(v);
                    if (v !== 'all') setDepartmentCode('all');
                  }}
                  allLabel="All projects"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bulk-dept" className="text-xs">
                  Department scope
                </Label>
                <Select value={departmentCode} onValueChange={(v) => v && setDepartmentCode(v)}>
                  <SelectTrigger id="bulk-dept" className="w-full">
                    <SelectValue>{selectedDeptLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All departments</SelectItem>
                    {state.departments.map((d) => (
                      <SelectItem key={d.id} value={d.code}>
                        {d.code} — {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bulk-status" className="text-xs">
                  Account status filter
                </Label>
                <Select
                  value={accountStatus}
                  onValueChange={(v) => v && setAccountStatus(v as 'Active' | 'All')}
                >
                  <SelectTrigger id="bulk-status" className="w-full">
                    <SelectValue>
                      {accountStatus === 'Active'
                        ? 'Active accounts only'
                        : 'All accounts (incl. inactive)'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active accounts only</SelectItem>
                    <SelectItem value="All">All accounts (incl. inactive)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-custom" className="text-xs">
                Additional email addresses (optional)
              </Label>
              <Input
                id="bulk-custom"
                type="text"
                placeholder="Comma-separated emails, e.g. dean@buildx.edu, examcell@buildx.edu"
                value={customEmailsRaw}
                onChange={(e) => {
                  setCustomEmailsRaw(e.target.value);
                  setErrors((prev) => ({ ...prev, customEmails: '' }));
                }}
              />
              {errors.customEmails && (
                <p className="text-xs text-rose-600">{errors.customEmails}</p>
              )}
            </div>

            {/* Live audience summary bar */}
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--bx-accent-border)] bg-[var(--bx-surface-tint)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bx-accent)]" />
                <div>
                  <p className="text-xs font-semibold text-slate-900 tabular-nums">
                    {resolution.recipients.length}{' '}
                    {resolution.recipients.length === 1 ? 'recipient' : 'recipients'} selected
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {audienceSummary} · Personalized formal format per role
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPreviewQuery('');
                  setInspectedRecipient(resolution.recipients[0] ?? null);
                  setPreviewOpen(true);
                }}
                disabled={resolution.recipients.length === 0}
                className="gap-1.5 self-start bg-white text-xs sm:self-auto"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview recipients ({resolution.recipients.length})
              </Button>
            </div>

            {/* Formal Composer */}
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-subject" className="text-xs">
                  Subject
                </Label>
                <Input
                  id="bulk-subject"
                  type="text"
                  placeholder="Enter subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setErrors((prev) => ({ ...prev, subject: '' }));
                  }}
                />
                {errors.subject && <p className="text-xs text-rose-600">{errors.subject}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bulk-body" className="text-xs">
                  Formal message body
                </Label>
                <Textarea
                  id="bulk-body"
                  rows={5}
                  placeholder="Enter message"
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    setErrors((prev) => ({ ...prev, body: '' }));
                  }}
                />
                <p className="text-[11px] text-slate-500">
                  Do not type salutations or signatures—each account type receives its own formal
                  format automatically.
                </p>
                {errors.body && <p className="text-xs text-rose-600">{errors.body}</p>}
              </div>

              {/* Automatic Role-Based Formal Email Format Preview */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Automatic Role-Based Email Format Preview
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Previewing sample output for{' '}
                      <span className="font-medium text-slate-700">
                        {sampleRecipientForRole.name}
                      </span>{' '}
                      ({sampleRecipientForRole.role})
                    </p>
                  </div>

                  <Tabs
                    value={effectivePreviewRole}
                    onValueChange={(v) => v && setPreviewRoleTab(v as FormatPreviewRole)}
                  >
                    <TabsList className="h-auto bg-white p-0.5">
                      {availablePreviewRoles.map((roleKey) => (
                        <TabsTrigger key={roleKey} value={roleKey} className="px-2.5 py-1 text-xs">
                          {roleKey} format
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>

                <pre
                  aria-label="Formatted email preview"
                  className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3.5 font-sans text-xs leading-relaxed text-slate-800"
                >
                  {liveFormattedSample}
                </pre>
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="text-[11px] text-slate-500">
              From <span className="font-medium text-slate-700">{senderName}</span> &lt;
              <span className="font-mono">{senderEmail}</span>&gt; via{' '}
              <span className="font-mono">{smtpHost}</span>
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSubject('');
                  setBody('');
                  setErrors({});
                }}
                className="bg-white text-xs"
              >
                Clear draft
              </Button>
              <Button type="submit" className="gap-1.5 text-xs">
                <Send className="h-3.5 w-3.5" />
                Send bulk email
              </Button>
            </div>
          </CardFooter>
        </form>

        {/* Recent Dispatches */}
        <div className="border-t border-slate-200 px-6 py-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
              Recent Email Dispatches
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {state.emailLogs.length} {state.emailLogs.length === 1 ? 'campaign' : 'campaigns'}
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/70">
                  <TableHead className="text-xs">Subject</TableHead>
                  <TableHead className="text-xs">Audience</TableHead>
                  <TableHead className="text-right text-xs">Recipients</TableHead>
                  <TableHead className="text-xs">Sent at</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-right text-xs">Formats</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.emailLogs.slice(0, 6).map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="max-w-[240px] truncate text-xs font-medium text-slate-900">
                      {log.subject}
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate text-xs text-slate-600">
                      {log.audienceSummary}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums text-slate-800">
                      {log.recipientCount}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] text-slate-500">
                      {log.sentAt}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                        {log.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {log.rolePreviews && log.rolePreviews.length > 0 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setInspectedLog(log)}
                          className="h-7 px-2 text-xs text-[var(--bx-accent-soft-text)]"
                        >
                          View formats
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </Card>

      {/* Preview recipients modal with per-recipient personalized email preview */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Recipient Preview ({resolution.recipients.length})</DialogTitle>
            <DialogDescription>
              Select any recipient to inspect the exact formal email generated for their account
              type.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Input
                type="search"
                placeholder="Filter by name, role, dept, or email..."
                value={previewQuery}
                onChange={(e) => setPreviewQuery(e.target.value)}
              />
              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80">
                      <TableHead className="text-xs">Name</TableHead>
                      <TableHead className="text-xs">Role</TableHead>
                      <TableHead className="text-xs">Dept / Unit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPreviewRecipients.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="py-6 text-center text-xs text-slate-500">
                          No matching recipients.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredPreviewRecipients.map((r) => {
                        const isSelected = inspectedRecipient?.email === r.email;
                        return (
                          <TableRow
                            key={r.email}
                            onClick={() => setInspectedRecipient(r)}
                            className={`cursor-pointer ${
                              isSelected ? 'bg-[var(--bx-accent-soft)]' : 'hover:bg-slate-50'
                            }`}
                          >
                            <TableCell className="text-xs font-medium text-slate-900">
                              <div>{r.name}</div>
                              <div className="font-mono text-[11px] font-normal text-slate-500">
                                {r.email}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-slate-700">{r.role}</TableCell>
                            <TableCell className="text-xs text-slate-600">
                              {r.departmentCode ?? r.institution ?? '—'}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-xs font-semibold text-slate-900">
                Personalized Email Preview
              </p>
              {inspectedRecipient ? (
                <>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    To: <span className="font-mono">{inspectedRecipient.email}</span> ·{' '}
                    {inspectedRecipient.role} format
                  </p>
                  <pre className="mt-2.5 flex-1 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
                    {formatFormalEmailForRecipient(inspectedRecipient, {
                      subject,
                      body,
                      senderName,
                      platformName,
                    })}
                  </pre>
                </>
              ) : (
                <p className="mt-4 text-xs text-slate-500">
                  Select a recipient on the left to inspect their formatted message.
                </p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPreviewOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm bulk dispatch modal */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Confirm bulk email dispatch</DialogTitle>
            <DialogDescription>
              Each recipient will automatically receive the formal format for their role via{' '}
              <span className="font-mono">{smtpHost}</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div>
                <span className="font-medium text-slate-500">Total recipients: </span>
                <span className="font-semibold text-slate-900">
                  {plannedDispatch.dispatches.length}
                </span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Role formats applied: </span>
                <span className="text-slate-900">
                  {[
                    resolution.counts.students > 0 &&
                      `${resolution.counts.students} Students (Hello Name)`,
                    resolution.counts.hods > 0 &&
                      `${resolution.counts.hods} HODs (Department Formal Letter)`,
                    resolution.counts.principals > 0 &&
                      `${resolution.counts.principals} Principals (College Formal Letter)`,
                    resolution.counts.custom > 0 &&
                      `${resolution.counts.custom} Custom (Formal Letter)`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Subject: </span>
                <span className="font-medium text-slate-900">
                  {subject.trim() || 'Enter subject'}
                </span>
              </div>
              <div>
                <span className="font-medium text-slate-500">Sender: </span>
                <span className="font-mono text-slate-700">{senderEmail}</span>
              </div>
            </div>

            {plannedDispatch.rolePreviews.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">
                    Outgoing Format Verification by Account Type
                  </p>
                  <Tabs
                    value={confirmPreviewRole}
                    onValueChange={(v) => v && setConfirmPreviewRole(v)}
                  >
                    <TabsList className="h-auto bg-slate-100 p-0.5">
                      {plannedDispatch.rolePreviews.map((rp) => (
                        <TabsTrigger
                          key={rp.role}
                          value={rp.role}
                          className="px-2.5 py-1 text-xs"
                        >
                          {rp.role}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>
                {(() => {
                  const activeSample =
                    plannedDispatch.rolePreviews.find((rp) => rp.role === confirmPreviewRole) ??
                    plannedDispatch.rolePreviews[0];
                  return (
                    <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
                      {activeSample.formattedEmail}
                    </pre>
                  );
                })()}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleConfirmSend} className="gap-1.5">
              <Send className="h-3.5 w-3.5" />
              Confirm &amp; send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sent campaign role-formats inspection modal */}
      <Dialog open={Boolean(inspectedLog)} onOpenChange={(open) => !open && setInspectedLog(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{inspectedLog?.subject}</DialogTitle>
            <DialogDescription>
              Role-specific formal emails dispatched to {inspectedLog?.recipientCount} recipients on{' '}
              {inspectedLog?.sentAt}.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {inspectedLog?.rolePreviews?.map((rp) => (
              <div
                key={rp.role}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <p className="text-xs font-semibold text-slate-900">
                  {rp.role} format{' '}
                  <span className="font-mono text-[11px] font-normal text-slate-500">
                    (e.g. {rp.recipientEmail})
                  </span>
                </p>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
                  {rp.formattedEmail}
                </pre>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setInspectedLog(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

