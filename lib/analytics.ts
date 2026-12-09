import {
  PERMISSION_SCOPES,
  type AccountStatus,
  type AuditActionType,
  type AuditActorRole,
  type AuditLogEntry,
  type AuditLogScope,
  type BuildXState,
  type CampusEvent,
  type CampusEventLifecycle,
  type CampusEventStatus,
  type EventFacilitator,
  type MailFolder,
  type MailMessage,
  type MailRecipientRef,
  type PermissionScope,
  type ProjectStatus,
  type ProjectSubmission,
  type Student,
} from '@/types/buildx';

export { PERMISSION_SCOPES };

export function hasPermissionScope(
  scopes: readonly PermissionScope[],
  required: PermissionScope,
): boolean {
  return scopes.includes(required);
}

export interface DashboardMetrics {
  totalStudentsDisplay: number;
  activeDepartments: number;
  totalDepartments: number;
  assignedHods: number;
  vacantHods: number;
  activePrincipals: number;
  totalPrincipals: number;
  institutionsCovered: number;
  totalProjectsDisplay: number;
  pendingApprovals: number;
  pipeline: Record<ProjectStatus, number>;
  approvalRatePercent: number;
  latestMonthlyRegistrations: number;
}

export function computeDashboardMetrics(state: BuildXState): DashboardMetrics {
  const totalStudentsDisplay = state.departments.reduce((sum, d) => sum + d.studentCount, 0);
  const activeDepartments = state.departments.filter((d) => d.status === 'Active').length;
  const assignedHods = state.departments.filter((d) => Boolean(d.hodName && d.hodName.trim())).length;
  const vacantHods = state.departments.length - assignedHods;
  const activePrincipals = state.principals.filter((p) => p.active).length;
  const institutionsCovered = new Set(
    state.principals.map((p) => p.institution.trim().toLowerCase()).filter(Boolean),
  ).size;
  const totalProjectsDisplay = state.departments.reduce((sum, d) => sum + d.projectCount, 0);

  const pipeline: Record<ProjectStatus, number> = {
    Pending: 0,
    'Under Review': 0,
    'Revision Required': 0,
    Approved: 0,
    Rejected: 0,
  };

  for (const project of state.projects) {
    pipeline[project.status] += 1;
  }

  const decidedCount = pipeline.Approved + pipeline.Rejected;
  const approvalRatePercent =
    decidedCount > 0 ? Math.round((pipeline.Approved / decidedCount) * 100) : 0;
  const latestMonthlyRegistrations =
    state.monthlyMetrics.length > 0
      ? state.monthlyMetrics[state.monthlyMetrics.length - 1].registrations
      : state.students.length;

  return {
    totalStudentsDisplay,
    activeDepartments,
    totalDepartments: state.departments.length,
    assignedHods,
    vacantHods,
    activePrincipals,
    totalPrincipals: state.principals.length,
    institutionsCovered,
    totalProjectsDisplay,
    pendingApprovals: pipeline.Pending,
    pipeline,
    approvalRatePercent,
    latestMonthlyRegistrations,
  };
}

export function filterStudents(
  students: Student[],
  query: string,
  department: string,
  year: string,
  status: string,
): Student[] {
  const q = query.trim().toLowerCase();
  return students.filter((s) => {
    if (
      q &&
      !s.name.toLowerCase().includes(q) &&
      !s.email.toLowerCase().includes(q) &&
      !s.studentId.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (department !== 'all' && s.departmentCode !== department) {
      return false;
    }
    if (year !== 'all' && String(s.year) !== year) {
      return false;
    }
    if (status !== 'all' && s.status !== status) {
      return false;
    }
    return true;
  });
}

export function countStudentStatuses(students: Student[]): Record<AccountStatus, number> {
  const counts: Record<AccountStatus, number> = {
    Active: 0,
    Inactive: 0,
    Suspended: 0,
  };
  for (const s of students) {
    counts[s.status] += 1;
  }
  return counts;
}

export function filterProjects(
  projects: ProjectSubmission[],
  statusTab: 'All' | ProjectStatus,
  query: string,
  department: string,
  category: string,
): ProjectSubmission[] {
  const q = query.trim().toLowerCase();
  return projects.filter((p) => {
    if (statusTab !== 'All' && p.status !== statusTab) {
      return false;
    }
    if (
      q &&
      !p.title.toLowerCase().includes(q) &&
      !p.studentName.toLowerCase().includes(q) &&
      !p.studentId.toLowerCase().includes(q) &&
      !p.code.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (department !== 'all' && p.departmentCode !== department) {
      return false;
    }
    if (category !== 'all' && p.category !== category) {
      return false;
    }
    return true;
  });
}

export function filterProjectsByQuery(
  projects: ProjectSubmission[],
  query: string,
): ProjectSubmission[] {
  const q = query.trim().toLowerCase();
  if (!q) return projects;
  return projects.filter(
    (p) =>
      p.code.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q) ||
      p.departmentCode.toLowerCase().includes(q) ||
      p.departmentName.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.studentName.toLowerCase().includes(q) ||
      p.supervisor.toLowerCase().includes(q),
  );
}

export function formatCsv(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (cell: string | number): string => {
    const str = String(cell);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join(
    '\n',
  );
}

export function getInitials(name: string): string {
  const parts = name
    .replace(/^(Dr\.|Prof\.|Mr\.|Ms\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'BX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDisplayDate(isoDate: string): string {
  const parsed = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateStudentInput(input: {
  name: string;
  email: string;
  studentId: string;
  departmentCode: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) {
    errors.name = 'Full name is required.';
  }
  if (!input.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid institutional email address.';
  }
  if (!input.studentId.trim() || input.studentId.trim().length < 5) {
    errors.studentId = 'Student ID must be at least 5 characters.';
  }
  if (!input.departmentCode.trim()) {
    errors.departmentCode = 'Select a department.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateDepartmentInput(input: {
  code: string;
  name: string;
  establishedYear: number;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.code.trim() || input.code.trim().length < 2) {
    errors.code = 'Department code is required (e.g. CSE).';
  }
  if (!input.name.trim()) {
    errors.name = 'Department name is required.';
  }
  if (!Number.isFinite(input.establishedYear) || input.establishedYear < 1900 || input.establishedYear > 2030) {
    errors.establishedYear = 'Enter a valid establishment year.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePrincipalInput(input: {
  name: string;
  email: string;
  institution: string;
  phone: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) {
    errors.name = 'Principal name is required.';
  }
  if (!input.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (!input.institution.trim()) {
    errors.institution = 'Institution name is required.';
  }
  if (!input.phone.trim()) {
    errors.phone = 'Contact phone is required.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSmtpSettingsInput(input: {
  smtpHost: string;
  port: number;
  senderName: string;
  senderEmail: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.smtpHost.trim()) {
    errors.smtpHost = 'SMTP host is required.';
  }
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    errors.port = 'Port must be a number between 1 and 65535.';
  }
  if (!input.senderName.trim()) {
    errors.senderName = 'Sender name is required.';
  }
  if (!input.senderEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.senderEmail.trim())) {
    errors.senderEmail = 'Enter a valid sender email address.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export interface BulkEmailRecipient {
  name: string;
  email: string;
  role: 'Student' | 'HOD' | 'Principal' | 'Custom';
  departmentCode?: string;
  departmentName?: string;
  institution?: string;
}

export interface BulkEmailAudienceOptions {
  includeStudents: boolean;
  includeHods: boolean;
  includePrincipals: boolean;
  accountStatus: 'Active' | 'All';
  departmentCode: string;
  projectId?: string;
  customEmailsRaw?: string;
}

export interface BulkEmailResolution {
  recipients: BulkEmailRecipient[];
  invalidEmails: string[];
  counts: {
    students: number;
    hods: number;
    principals: number;
    custom: number;
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function resolveBulkEmailRecipients(
  state: BuildXState,
  options: BulkEmailAudienceOptions,
): BulkEmailResolution {
  const seen = new Set<string>();
  const recipients: BulkEmailRecipient[] = [];
  const invalidEmails: string[] = [];
  const counts = { students: 0, hods: 0, principals: 0, custom: 0 };

  const deptNameByCode = new Map(state.departments.map((d) => [d.code, d.name]));

  const addRecipient = (entry: BulkEmailRecipient) => {
    const normalized = entry.email.trim().toLowerCase();
    if (!normalized || !EMAIL_REGEX.test(normalized)) return;
    if (seen.has(normalized)) return;
    seen.add(normalized);
    recipients.push({ ...entry, email: entry.email.trim() });
    if (entry.role === 'Student') counts.students += 1;
    else if (entry.role === 'HOD') counts.hods += 1;
    else if (entry.role === 'Principal') counts.principals += 1;
    else counts.custom += 1;
  };

  if (options.projectId && options.projectId !== 'all') {
    const projectPeople = getProjectAssociatedRecipients(state, options.projectId);
    for (const person of projectPeople) {
      if (options.accountStatus === 'Active' && person.statusLabel !== 'Active') continue;
      if (
        options.departmentCode !== 'all' &&
        person.departmentCode &&
        person.departmentCode !== options.departmentCode
      ) {
        continue;
      }
      if (person.role === 'Student' && options.includeStudents) {
        addRecipient(person);
      } else if (person.role === 'HOD' && options.includeHods) {
        addRecipient(person);
      } else if (person.role === 'Principal' && options.includePrincipals) {
        addRecipient(person);
      }
    }
  } else {
    if (options.includeStudents) {
      for (const student of state.students) {
        if (options.accountStatus === 'Active' && student.status !== 'Active') continue;
        if (options.departmentCode !== 'all' && student.departmentCode !== options.departmentCode) {
          continue;
        }
        addRecipient({
          name: student.name,
          email: student.email,
          role: 'Student',
          departmentCode: student.departmentCode,
          departmentName: deptNameByCode.get(student.departmentCode),
        });
      }
    }

    if (options.includeHods) {
      for (const dept of state.departments) {
        if (!dept.hodEmail || !dept.hodName) continue;
        if (options.accountStatus === 'Active' && dept.status !== 'Active') continue;
        if (options.departmentCode !== 'all' && dept.code !== options.departmentCode) continue;
        addRecipient({
          name: dept.hodName,
          email: dept.hodEmail,
          role: 'HOD',
          departmentCode: dept.code,
          departmentName: dept.name,
        });
      }
    }

    if (options.includePrincipals) {
      for (const principal of state.principals) {
        if (options.accountStatus === 'Active' && !principal.active) continue;
        addRecipient({
          name: principal.name,
          email: principal.email,
          role: 'Principal',
          institution: principal.institution,
        });
      }
    }
  }

  if (options.customEmailsRaw && options.customEmailsRaw.trim()) {
    const tokens = options.customEmailsRaw
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      if (!EMAIL_REGEX.test(token)) {
        invalidEmails.push(token);
      } else {
        addRecipient({
          name: token.split('@')[0] || token,
          email: token,
          role: 'Custom',
        });
      }
    }
  }

  return { recipients, invalidEmails, counts };
}

export function formatFormalEmailForRecipient(
  recipient: BulkEmailRecipient,
  options: {
    subject: string;
    body: string;
    senderName: string;
    platformName: string;
  },
): string {
  const cleanSubject = options.subject.trim() || '[Enter subject]';
  const cleanBody = options.body.trim() || '[Enter message]';
  const cleanSender = options.senderName.trim() || options.platformName;
  const cleanPlatform = options.platformName.trim() || 'BuildX';

  if (recipient.role === 'Student') {
    return [
      `From: ${cleanSender} (${cleanPlatform})`,
      `To: ${recipient.name} <${recipient.email}>`,
      `Subject: ${cleanSubject}`,
      '',
      `Hello ${recipient.name},`,
      '',
      cleanBody,
      '',
      'Best regards,',
      cleanSender,
    ].join('\n');
  }

  if (recipient.role === 'HOD') {
    const deptCodeLabel = recipient.departmentCode || 'Department';
    return [
      `From: ${cleanSender} (${cleanPlatform})`,
      `To: The HOD (${recipient.name}),`,
      `Head of Department (${deptCodeLabel})`,
      '',
      `Subject: ${cleanSubject}`,
      '',
      'Respected Sir/Madam,',
      '',
      cleanBody,
      '',
      'Regards,',
      cleanSender,
    ].join('\n');
  }

  if (recipient.role === 'Principal') {
    const collegeLabel = recipient.institution || cleanPlatform;
    return [
      `From: ${cleanSender} (${cleanPlatform})`,
      `To: The Principal (${recipient.name}),`,
      collegeLabel,
      '',
      `Subject: ${cleanSubject}`,
      '',
      'Respected Sir/Madam,',
      '',
      cleanBody,
      '',
      'Regards,',
      cleanSender,
    ].join('\n');
  }

  const toHeader =
    recipient.name && recipient.name.toLowerCase() !== recipient.email.toLowerCase()
      ? `${recipient.name} <${recipient.email}>`
      : recipient.email;

  return [
    `From: ${cleanSender} (${cleanPlatform})`,
    `To: ${toHeader}`,
    '',
    `Subject: ${cleanSubject}`,
    '',
    'Respected Sir/Madam,',
    '',
    cleanBody,
    '',
    'Regards,',
    cleanSender,
  ].join('\n');
}

export interface DispatchedFormalEmail {
  name: string;
  email: string;
  role: BulkEmailRecipient['role'];
  formattedEmail: string;
}

export interface RoleFormatSample {
  role: BulkEmailRecipient['role'];
  recipientEmail: string;
  formattedEmail: string;
}

export function buildRoleFormattedDispatches(
  recipients: BulkEmailRecipient[],
  options: {
    subject: string;
    body: string;
    senderName: string;
    platformName: string;
  },
): {
  dispatches: DispatchedFormalEmail[];
  rolePreviews: RoleFormatSample[];
} {
  const dispatches: DispatchedFormalEmail[] = [];
  const rolePreviews: RoleFormatSample[] = [];
  const seenRoles = new Set<BulkEmailRecipient['role']>();

  for (const recipient of recipients) {
    const formattedEmail = formatFormalEmailForRecipient(recipient, options);
    dispatches.push({
      name: recipient.name,
      email: recipient.email,
      role: recipient.role,
      formattedEmail,
    });
    if (!seenRoles.has(recipient.role)) {
      seenRoles.add(recipient.role);
      rolePreviews.push({
        role: recipient.role,
        recipientEmail: recipient.email,
        formattedEmail,
      });
    }
  }

  return { dispatches, rolePreviews };
}

export function validateBulkEmailInput(input: {
  subject: string;
  body: string;
  recipientCount: number;
  invalidEmails?: string[];
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.recipientCount <= 0) {
    errors.recipients = 'Select at least one recipient group or valid email address.';
  }
  if (input.invalidEmails && input.invalidEmails.length > 0) {
    errors.customEmails = `Invalid email format: ${input.invalidEmails.join(', ')}`;
  }
  if (!input.subject.trim()) {
    errors.subject = 'Email subject is required.';
  }
  if (!input.body.trim()) {
    errors.body = 'Message body is required.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export interface DirectoryRecipient extends BulkEmailRecipient {
  id: string;
  statusLabel: string;
  unitLabel: string;
  projectRoleLabel?: string;
}

export function getAllDirectoryRecipients(state: BuildXState): DirectoryRecipient[] {
  const seen = new Set<string>();
  const list: DirectoryRecipient[] = [];
  const deptNameByCode = new Map(state.departments.map((d) => [d.code, d.name]));

  for (const principal of state.principals) {
    const key = principal.email.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      id: `pri-${principal.id}`,
      name: principal.name,
      email: principal.email.trim(),
      role: 'Principal',
      institution: principal.institution,
      statusLabel: principal.active ? 'Active' : 'Paused',
      unitLabel: principal.institution,
    });
  }

  for (const dept of state.departments) {
    if (!dept.hodName || !dept.hodEmail) continue;
    const key = dept.hodEmail.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      id: `hod-${dept.id}`,
      name: dept.hodName,
      email: dept.hodEmail.trim(),
      role: 'HOD',
      departmentCode: dept.code,
      departmentName: dept.name,
      statusLabel: dept.status,
      unitLabel: `${dept.code} — ${dept.name}`,
    });
  }

  for (const student of state.students) {
    const key = student.email.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const deptName = deptNameByCode.get(student.departmentCode);
    list.push({
      id: `stu-${student.id}`,
      name: student.name,
      email: student.email.trim(),
      role: 'Student',
      departmentCode: student.departmentCode,
      departmentName: deptName,
      statusLabel: student.status,
      unitLabel: `${student.studentId} · ${student.departmentCode}`,
    });
  }

  return list;
}

export function getProjectAssociatedRecipients(
  state: BuildXState,
  projectId: string,
): DirectoryRecipient[] {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return [];

  const deptNameByCode = new Map(state.departments.map((d) => [d.code, d.name]));
  const seenEmails = new Set<string>();
  const list: DirectoryRecipient[] = [];

  const findStudent = (name: string, studentId?: string): Student | undefined => {
    if (studentId) {
      const byId = state.students.find(
        (s) => s.studentId.toLowerCase() === studentId.toLowerCase(),
      );
      if (byId) return byId;
    }
    const cleanName = name.trim().toLowerCase();
    return state.students.find((s) => s.name.trim().toLowerCase() === cleanName);
  };

  const pushStudent = (
    name: string,
    studentId: string | undefined,
    fallbackEmail: string | undefined,
    projectRoleLabel: string,
  ) => {
    const matched = findStudent(name, studentId);
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '.') || 'student';
    const email = (matched?.email ?? fallbackEmail ?? `${slug}@student.buildx.edu`).trim();
    const key = email.toLowerCase();
    if (!key || seenEmails.has(key)) return;
    seenEmails.add(key);

    const deptCode = matched?.departmentCode ?? project.departmentCode;
    const roll = matched?.studentId ?? studentId ?? project.code;
    list.push({
      id: matched ? `stu-${matched.id}` : `proj-stu-${project.id}-${slug}`,
      name: matched?.name ?? name,
      email,
      role: 'Student',
      departmentCode: deptCode,
      departmentName: deptNameByCode.get(deptCode) ?? project.departmentName,
      statusLabel: matched?.status ?? 'Active',
      unitLabel: `${roll} · ${deptCode}`,
      projectRoleLabel,
    });
  };

  pushStudent(project.studentName, project.studentId, undefined, 'Creator');

  for (const contributor of project.contributors ?? []) {
    const label = contributor.role ? `Contributor · ${contributor.role}` : 'Contributor';
    pushStudent(contributor.name, contributor.studentId, contributor.email, label);
  }

  if (project.supervisor && project.supervisor.trim()) {
    const supName = project.supervisor.trim().toLowerCase();
    const matchedDept =
      state.departments.find((d) => d.hodName?.trim().toLowerCase() === supName) ??
      state.departments.find((d) => d.code === project.departmentCode);
    if (matchedDept && matchedDept.hodEmail && matchedDept.hodName) {
      const key = matchedDept.hodEmail.trim().toLowerCase();
      if (!seenEmails.has(key)) {
        seenEmails.add(key);
        list.push({
          id: `hod-${matchedDept.id}`,
          name: matchedDept.hodName,
          email: matchedDept.hodEmail.trim(),
          role: 'HOD',
          departmentCode: matchedDept.code,
          departmentName: matchedDept.name,
          statusLabel: matchedDept.status,
          unitLabel: `${matchedDept.code} — ${matchedDept.name}`,
          projectRoleLabel: 'Supervisor',
        });
      }
    }
  }

  return list;
}

export function buildProjectDecisionEmail(input: {
  projectTitle: string;
  projectCode: string;
  status: ProjectStatus;
  note?: string;
}): { subject: string; body: string } {
  const cleanNote = input.note?.trim() ?? '';
  const titleLabel = `"${input.projectTitle}" (${input.projectCode})`;

  if (input.status === 'Approved') {
    return {
      subject: `Project Approved: ${input.projectTitle} (${input.projectCode})`,
      body: cleanNote
        ? `Your project ${titleLabel} has been approved.\n\nReviewer notes:\n${cleanNote}`
        : `Your project ${titleLabel} has been approved.`,
    };
  }
  if (input.status === 'Rejected') {
    return {
      subject: `Project Rejected: ${input.projectTitle} (${input.projectCode})`,
      body: cleanNote
        ? `Your project ${titleLabel} was rejected.\n\nReason for rejection:\n${cleanNote}`
        : `Your project ${titleLabel} was rejected.`,
    };
  }
  if (input.status === 'Revision Required') {
    return {
      subject: `Revision Required: ${input.projectTitle} (${input.projectCode})`,
      body: cleanNote
        ? `Revisions are required for your project ${titleLabel} before approval.\n\nRequested revisions:\n${cleanNote}`
        : `Revisions are required for your project ${titleLabel} before approval.`,
    };
  }
  if (input.status === 'Under Review') {
    return {
      subject: `Project Under Review: ${input.projectTitle} (${input.projectCode})`,
      body: cleanNote
        ? `Your project ${titleLabel} is currently under review.\n\nReviewer note:\n${cleanNote}`
        : `Your project ${titleLabel} is currently under review.`,
    };
  }
  return {
    subject: `Project Status Update: ${input.projectTitle} (${input.projectCode})`,
    body: cleanNote
      ? `Your project ${titleLabel} status was updated to ${input.status}.\n\nNote:\n${cleanNote}`
      : `Your project ${titleLabel} status was updated to ${input.status}.`,
  };
}

export function filterDirectoryRecipients(
  directory: DirectoryRecipient[],
  query: string,
  roleFilter: 'All' | 'Student' | 'HOD' | 'Principal',
): DirectoryRecipient[] {
  const q = query.trim().toLowerCase();
  return directory.filter((item) => {
    if (roleFilter !== 'All' && item.role !== roleFilter) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.email.toLowerCase().includes(q) ||
      item.unitLabel.toLowerCase().includes(q) ||
      (item.projectRoleLabel ?? '').toLowerCase().includes(q) ||
      (item.departmentCode ?? '').toLowerCase().includes(q) ||
      (item.departmentName ?? '').toLowerCase().includes(q) ||
      (item.institution ?? '').toLowerCase().includes(q)
    );
  });
}

export function validateChangePasswordInput(input: {
  newPassword: string;
  confirmPassword: string;
  minLength: number;
  requireSpecialChars: boolean;
}): ValidationResult {
  const errors: Record<string, string> = {};
  const minLen = Math.max(1, input.minLength);

  if (!input.newPassword) {
    errors.newPassword = 'Enter a new password.';
  } else if (input.newPassword.length < minLen) {
    errors.newPassword = `Password must be at least ${minLen} characters.`;
  } else if (
    input.requireSpecialChars &&
    (!/[0-9]/.test(input.newPassword) || !/[^A-Za-z0-9]/.test(input.newPassword))
  ) {
    errors.newPassword = 'Include at least one number and one special character.';
  }

  if (!input.confirmPassword) {
    errors.confirmPassword = 'Confirm your new password.';
  } else if (input.newPassword !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export type AuditTimelinePreset = 'all' | '24h' | '7d' | '30d' | 'custom';

export interface AuditLogFilterOptions {
  scope: 'all' | AuditLogScope;
  leadershipRole?: 'all' | 'Principal' | 'HOD';
  query: string;
  action: 'all' | AuditActionType;
  projectId: string;
  departmentCode: string;
  timelinePreset: AuditTimelinePreset;
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  sortOrder: 'newest' | 'oldest';
}

export function parseAuditTimestampMs(timestamp: string): number {
  const normalized = timestamp.trim().replace(' ', 'T');
  const parsed = new Date(normalized.length === 16 ? `${normalized}:00` : normalized);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

export function extractAuditTimePart(timestamp: string): string {
  const parts = timestamp.trim().split(/\s+/);
  return parts[1]?.slice(0, 5) ?? '00:00';
}

export function filterAuditLogs(
  logs: AuditLogEntry[],
  opts: AuditLogFilterOptions,
  referenceNow: Date = new Date(),
): AuditLogEntry[] {
  const q = opts.query.trim().toLowerCase();
  const refMs = referenceNow.getTime();
  const presetWindowMs =
    opts.timelinePreset === '24h'
      ? 24 * 60 * 60 * 1000
      : opts.timelinePreset === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : opts.timelinePreset === '30d'
          ? 30 * 24 * 60 * 60 * 1000
          : null;

  const hasDateBound = Boolean(opts.fromDate.trim() || opts.toDate.trim());
  const fromBoundStr = opts.fromDate.trim()
    ? `${opts.fromDate.trim()} ${opts.fromTime.trim() || '00:00'}`
    : '';
  const toBoundStr = opts.toDate.trim()
    ? `${opts.toDate.trim()} ${opts.toTime.trim() || '23:59'}`
    : '';
  const onlyTimeWindow =
    !hasDateBound && Boolean(opts.fromTime.trim() || opts.toTime.trim());

  const filtered = logs.filter((entry) => {
    if (opts.scope !== 'all' && entry.scope !== opts.scope) {
      return false;
    }
    if (
      opts.scope === 'principal_hod' &&
      opts.leadershipRole &&
      opts.leadershipRole !== 'all' &&
      entry.actorRole !== opts.leadershipRole
    ) {
      return false;
    }
    if (opts.action !== 'all' && entry.action !== opts.action) {
      return false;
    }
    if (opts.projectId !== 'all' && entry.projectId !== opts.projectId) {
      return false;
    }
    if (opts.departmentCode !== 'all' && entry.departmentCode !== opts.departmentCode) {
      return false;
    }
    if (presetWindowMs !== null) {
      const entryMs = parseAuditTimestampMs(entry.timestamp);
      if (entryMs < refMs - presetWindowMs || entryMs > refMs) {
        return false;
      }
    }
    if (hasDateBound) {
      if (fromBoundStr && entry.timestamp < fromBoundStr) {
        return false;
      }
      if (toBoundStr && entry.timestamp > toBoundStr) {
        return false;
      }
    } else if (onlyTimeWindow) {
      const timePart = extractAuditTimePart(entry.timestamp);
      if (opts.fromTime.trim() && timePart < opts.fromTime.trim()) {
        return false;
      }
      if (opts.toTime.trim() && timePart > opts.toTime.trim()) {
        return false;
      }
    }

    if (q) {
      const haystack = [
        entry.id,
        entry.actor,
        entry.actorRole,
        entry.action,
        entry.summary,
        entry.projectCode ?? '',
        entry.projectTitle ?? '',
        entry.departmentCode ?? '',
        entry.reasonOrNote ?? '',
        entry.affectedEntity ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    const cmp = a.timestamp.localeCompare(b.timestamp);
    if (cmp !== 0) {
      return opts.sortOrder === 'oldest' ? cmp : -cmp;
    }
    return opts.sortOrder === 'oldest'
      ? a.id.localeCompare(b.id)
      : b.id.localeCompare(a.id);
  });
}

export interface AuditSelectedEntity {
  kind: 'person' | 'project';
  key: string;
  label: string;
}

export interface AuditEntitySummary {
  kind: 'person' | 'project';
  key: string;
  label: string;
  secondaryLabel: string;
  scope: AuditLogScope;
  actorRole?: AuditActorRole;
  projectId?: string;
  projectCode?: string;
  departmentCode?: string;
  lastLog: AuditLogEntry;
  totalEvents: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(text: string | undefined, phrase: string): boolean {
  if (!text) return false;
  const trimmed = phrase.trim();
  if (!trimmed) return false;
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(trimmed)}($|[^a-z0-9])`, 'i');
  return pattern.test(text);
}

function isNewerAuditEntry(candidate: AuditLogEntry, current: AuditLogEntry): boolean {
  const cmp = candidate.timestamp.localeCompare(current.timestamp);
  if (cmp !== 0) return cmp > 0;
  return candidate.id.localeCompare(current.id) > 0;
}

function formatAuditScopeTitle(scope: AuditLogScope): string {
  if (scope === 'student') return 'Student Logs';
  if (scope === 'admin') return 'Admin Logs';
  return 'Principal & HOD Logs';
}

export function matchesAuditEntity(entry: AuditLogEntry, entity: AuditSelectedEntity): boolean {
  const key = entity.key.trim().toLowerCase();
  if (!key) return false;
  if (entity.kind === 'project') {
    return (
      (entry.projectId ?? '').trim().toLowerCase() === key ||
      (entry.projectCode ?? '').trim().toLowerCase() === key
    );
  }
  return (
    entry.actor.trim().toLowerCase() === key ||
    containsWholePhrase(entry.affectedEntity, key) ||
    containsWholePhrase(entry.summary, key)
  );
}

export function filterAuditLogsForEntity(
  logs: AuditLogEntry[],
  entity: AuditSelectedEntity,
  opts: AuditLogFilterOptions,
  referenceNow: Date = new Date(),
): AuditLogEntry[] {
  const structural = filterAuditLogs(logs, { ...opts, query: '' }, referenceNow);
  return structural.filter((entry) => matchesAuditEntity(entry, entity));
}

export function groupAuditSearchEntities(
  logs: AuditLogEntry[],
  opts: AuditLogFilterOptions,
  referenceNow: Date = new Date(),
): AuditEntitySummary[] {
  const q = opts.query.trim().toLowerCase();
  if (!q) return [];

  const structuralLogs = filterAuditLogs(logs, { ...opts, query: '' }, referenceNow);
  const personBuckets = new Map<string, AuditLogEntry[]>();
  const projectBuckets = new Map<string, AuditLogEntry[]>();

  for (const entry of structuralLogs) {
    if (entry.actor.toLowerCase().includes(q)) {
      const key = entry.actor.trim().toLowerCase();
      const bucket = personBuckets.get(key) ?? [];
      bucket.push(entry);
      personBuckets.set(key, bucket);
    }
    const matchesProject =
      (entry.projectCode ?? '').toLowerCase().includes(q) ||
      (entry.projectTitle ?? '').toLowerCase().includes(q);
    if (matchesProject && (entry.projectId || entry.projectCode || entry.projectTitle)) {
      const projKey = (entry.projectId || entry.projectCode || entry.projectTitle || '')
        .trim()
        .toLowerCase();
      if (projKey) {
        const bucket = projectBuckets.get(projKey) ?? [];
        bucket.push(entry);
        projectBuckets.set(projKey, bucket);
      }
    }
  }

  // Fallback for general keyword searches (action, summary, log ID, department, reason)
  if (personBuckets.size === 0 && projectBuckets.size === 0) {
    const fullMatches = filterAuditLogs(structuralLogs, opts, referenceNow);
    for (const entry of fullMatches) {
      const key = entry.actor.trim().toLowerCase();
      const bucket = personBuckets.get(key) ?? [];
      bucket.push(entry);
      personBuckets.set(key, bucket);
    }
  }

  const summaries: AuditEntitySummary[] = [];

  for (const [key, bucket] of personBuckets.entries()) {
    let lastLog = bucket[0];
    for (const item of bucket) {
      if (isNewerAuditEntry(item, lastLog)) {
        lastLog = item;
      }
    }
    const entityRef: AuditSelectedEntity = { kind: 'person', key, label: lastLog.actor };
    const totalRelated = structuralLogs.filter((entry) =>
      matchesAuditEntity(entry, entityRef),
    ).length;

    summaries.push({
      kind: 'person',
      key,
      label: lastLog.actor,
      secondaryLabel: `${lastLog.actorRole} · ${formatAuditScopeTitle(lastLog.scope)}`,
      scope: lastLog.scope,
      actorRole: lastLog.actorRole,
      departmentCode: lastLog.departmentCode,
      lastLog,
      totalEvents: Math.max(bucket.length, totalRelated),
    });
  }

  for (const [key, bucket] of projectBuckets.entries()) {
    let lastLog = bucket[0];
    for (const item of bucket) {
      if (isNewerAuditEntry(item, lastLog)) {
        lastLog = item;
      }
    }
    const code = lastLog.projectCode ?? '';
    const title = lastLog.projectTitle ?? '';
    const label = code && title ? `${code} — ${title}` : title || code || 'Project';
    summaries.push({
      kind: 'project',
      key,
      label,
      secondaryLabel: `${lastLog.departmentCode ?? 'Campus'} · Project Audit Trail`,
      scope: lastLog.scope,
      projectId: lastLog.projectId,
      projectCode: lastLog.projectCode,
      departmentCode: lastLog.departmentCode,
      lastLog,
      totalEvents: bucket.length,
    });
  }

  return summaries.sort((a, b) => {
    const cmp = a.lastLog.timestamp.localeCompare(b.lastLog.timestamp);
    if (cmp !== 0) {
      return opts.sortOrder === 'oldest' ? cmp : -cmp;
    }
    return a.label.localeCompare(b.label);
  });
}

export function countAuditLogScopes(logs: AuditLogEntry[]): {
  all: number;
  student: number;
  admin: number;
  principal_hod: number;
  approvals: number;
  rejections: number;
} {
  let student = 0;
  let admin = 0;
  let principal_hod = 0;
  let approvals = 0;
  let rejections = 0;

  for (const log of logs) {
    if (log.scope === 'student') student += 1;
    else if (log.scope === 'admin') admin += 1;
    else if (log.scope === 'principal_hod') principal_hod += 1;
    if (log.action === 'Approved') approvals += 1;
    if (log.action === 'Rejected') rejections += 1;
  }

  return {
    all: logs.length,
    student,
    admin,
    principal_hod,
    approvals,
    rejections,
  };
}

export function exportAuditLogsCsv(logs: AuditLogEntry[]): string {
  return formatCsv(
    [
      'Log ID',
      'Timestamp',
      'Section',
      'Actor',
      'Role',
      'Action',
      'Project Code',
      'Project Title',
      'Department',
      'Summary',
      'Reason or Note',
    ],
    logs.map((entry) => [
      entry.id,
      entry.timestamp,
      entry.scope === 'student'
        ? 'Student Logs'
        : entry.scope === 'admin'
          ? 'Admin Logs'
          : 'Principal & HOD Logs',
      entry.actor,
      entry.actorRole,
      entry.action,
      entry.projectCode ?? '—',
      entry.projectTitle ?? entry.affectedEntity ?? '—',
      entry.departmentCode ?? '—',
      entry.summary,
      entry.reasonOrNote ?? '',
    ]),
  );
}

export interface MailboxFolderCounts {
  inboxTotal: number;
  inboxUnread: number;
  sentTotal: number;
  draftsTotal: number;
  trashTotal: number;
  starredTotal: number;
}

export function countMailboxFolders(mailbox: MailMessage[]): MailboxFolderCounts {
  let inboxTotal = 0;
  let inboxUnread = 0;
  let sentTotal = 0;
  let draftsTotal = 0;
  let trashTotal = 0;
  let starredTotal = 0;

  for (const msg of mailbox) {
    if (msg.starred && msg.folder !== 'trash') starredTotal += 1;
    if (msg.folder === 'inbox') {
      inboxTotal += 1;
      if (!msg.read) inboxUnread += 1;
    } else if (msg.folder === 'sent') {
      sentTotal += 1;
    } else if (msg.folder === 'drafts') {
      draftsTotal += 1;
    } else if (msg.folder === 'trash') {
      trashTotal += 1;
    }
  }

  return {
    inboxTotal,
    inboxUnread,
    sentTotal,
    draftsTotal,
    trashTotal,
    starredTotal,
  };
}

export function buildMailSnippet(body: string, maxLen = 110): string {
  const collapsed = body.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '(No message body)';
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 1).trimEnd()}…`;
}

export function filterMailMessages(
  mailbox: MailMessage[],
  options: {
    folder: MailFolder;
    query?: string;
    filter?: 'all' | 'unread' | 'starred';
  },
): MailMessage[] {
  const q = (options.query ?? '').trim().toLowerCase();
  const mode = options.filter ?? 'all';

  return mailbox
    .filter((msg) => {
      if (msg.folder !== options.folder) return false;
      if (mode === 'unread' && msg.read) return false;
      if (mode === 'starred' && !msg.starred) return false;
      if (!q) return true;
      const recipientsText = msg.to.map((t) => `${t.name} ${t.email}`).join(' ');
      const haystack = [
        msg.fromName,
        msg.fromEmail,
        msg.fromRole ?? '',
        recipientsText,
        msg.subject,
        msg.body,
        msg.category ?? '',
        msg.projectCode ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const cmp = b.timestamp.localeCompare(a.timestamp);
      return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
    });
}

export function parseRecipientInputList(raw: string): {
  recipients: MailRecipientRef[];
  invalidEmails: string[];
} {
  const tokens = raw
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const recipients: MailRecipientRef[] = [];
  const invalidEmails: string[] = [];

  for (const token of tokens) {
    const bracketMatch = token.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/);
    const email = (bracketMatch ? bracketMatch[2] : token).trim();
    const label = bracketMatch ? bracketMatch[1].trim() : '';

    if (!EMAIL_REGEX.test(email)) {
      invalidEmails.push(token);
      continue;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push({
      name: label || email.split('@')[0] || email,
      email,
      role: 'Custom',
    });
  }

  return { recipients, invalidEmails };
}

export function validateComposeMailInput(input: {
  recipients: MailRecipientRef[];
  invalidEmails?: string[];
  subject: string;
  body: string;
  isDraft?: boolean;
}): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.invalidEmails && input.invalidEmails.length > 0) {
    errors.to = `Invalid email address: ${input.invalidEmails.join(', ')}`;
  }

  if (input.isDraft) {
    if (
      input.recipients.length === 0 &&
      !input.subject.trim() &&
      !input.body.trim()
    ) {
      errors.subject = 'Add a recipient, subject, or message before saving a draft.';
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  if (input.recipients.length === 0) {
    errors.to = 'Add at least one valid recipient email address.';
  }
  if (!input.subject.trim()) {
    errors.subject = 'Email subject is required.';
  }
  if (!input.body.trim()) {
    errors.body = 'Message body is required.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export interface ProjectVerificationRecord {
  project: ProjectSubmission;
  verifierName: string;
  verifierRole: AuditActorRole;
  verifiedAt: string;
  decision: Exclude<ProjectStatus, 'Pending'>;
  note?: string;
}

function inferAdminVerifierRole(actorName: string): AuditActorRole {
  const normalized = actorName.trim().toLowerCase();
  if (normalized === 'surya' || normalized === 'super admin') return 'Super Admin';
  return 'Admin';
}

export function getProjectVerificationRecords(
  projects: ProjectSubmission[],
): ProjectVerificationRecord[] {
  const records: ProjectVerificationRecord[] = [];

  for (const project of projects) {
    if (project.status === 'Pending') continue;

    const matchingHistory = [...project.history]
      .reverse()
      .find(
        (h) =>
          h.action === project.status ||
          (project.status === 'Under Review' && h.action === 'Moved to Under Review') ||
          h.action === 'Approved' ||
          h.action === 'Rejected' ||
          h.action === 'Revision Required',
      );

    const rawVerifierName = project.verifiedBy || matchingHistory?.actor || 'Surya';
    const verifierName =
      project.verifiedByRole === 'HOD' && !project.verifiedBy
        ? 'Surya'
        : rawVerifierName;
    const rawRole = project.verifiedByRole;
    const verifierRole: AuditActorRole =
      rawRole === 'Super Admin'
        ? 'Super Admin'
        : rawRole === 'Admin'
          ? 'Admin'
          : inferAdminVerifierRole(verifierName);
    const verifiedAt = project.verifiedAt || matchingHistory?.timestamp || `${project.submittedDate} 12:00`;
    const note = project.verificationNote ?? matchingHistory?.note ?? project.comments[0]?.text;

    records.push({
      project,
      verifierName,
      verifierRole,
      verifiedAt,
      decision: project.status,
      note,
    });
  }

  return records.sort((a, b) => {
    const cmp = b.verifiedAt.localeCompare(a.verifiedAt);
    return cmp !== 0 ? cmp : b.project.code.localeCompare(a.project.code);
  });
}

export function filterVerifiedProjects(
  records: ProjectVerificationRecord[],
  decisionFilter: 'All' | Exclude<ProjectStatus, 'Pending'>,
  query: string,
): ProjectVerificationRecord[] {
  const q = query.trim().toLowerCase();
  return records.filter((rec) => {
    if (decisionFilter !== 'All' && rec.decision !== decisionFilter) return false;
    if (!q) return true;
    return (
      rec.project.title.toLowerCase().includes(q) ||
      rec.project.code.toLowerCase().includes(q) ||
      rec.project.studentName.toLowerCase().includes(q) ||
      rec.project.departmentCode.toLowerCase().includes(q) ||
      rec.verifierName.toLowerCase().includes(q) ||
      rec.verifierRole.toLowerCase().includes(q) ||
      (rec.note ?? '').toLowerCase().includes(q)
    );
  });
}

export const EMAIL_TEMPLATE_CATEGORIES = [
  'Academic Notice',
  'Project Review',
  'Event Invitation',
  'Compliance',
  'External Outreach',
  'General',
] as const;

export function validateEmailTemplateInput(input: {
  title: string;
  category: string;
  subject: string;
  body: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.title.trim()) {
    errors.title = 'Template name is required.';
  } else if (input.title.trim().length > 100) {
    errors.title = 'Template name must be 100 characters or fewer.';
  }
  if (!EMAIL_TEMPLATE_CATEGORIES.includes(input.category as (typeof EMAIL_TEMPLATE_CATEGORIES)[number])) {
    errors.category = 'Select a valid template category.';
  }
  if (!input.subject.trim()) {
    errors.subject = 'Email subject is required.';
  }
  if (!input.body.trim()) {
    errors.body = 'Message body is required.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function filterEmailTemplates<
  T extends {
    title: string;
    category: string;
    description: string;
    subject: string;
    body: string;
  },
>(templates: T[], query: string, category: string): T[] {
  const q = query.trim().toLowerCase();
  return templates.filter((tpl) => {
    if (category !== 'All' && tpl.category !== category) return false;
    if (!q) return true;
    return (
      tpl.title.toLowerCase().includes(q) ||
      tpl.description.toLowerCase().includes(q) ||
      tpl.subject.toLowerCase().includes(q) ||
      tpl.body.toLowerCase().includes(q) ||
      tpl.category.toLowerCase().includes(q)
    );
  });
}

export const EMAIL_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const EMAIL_ATTACHMENT_MAX_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB total (Gmail parity)
export const EMAIL_ATTACHMENT_MAX_COUNT = 10;

const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.scr',
  '.pif',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.sh',
  '.ps1',
  '.dll',
]);

export function sanitizeAttachmentFileName(rawName: string): string {
  const normalized = rawName.replace(/\\/g, '/').split('/').pop() ?? 'attachment';
  const stripped = normalized
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .trim();
  const safe = stripped.replace(/^\.+/, '');
  return (safe || 'attachment').slice(0, 140);
}

export function getAttachmentExtension(fileName: string): string {
  const clean = sanitizeAttachmentFileName(fileName).toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx > 0 ? clean.slice(idx) : '';
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateAttachmentMetadata(input: {
  fileName: string;
  sizeBytes: number;
}): { valid: boolean; error?: string } {
  const cleanName = sanitizeAttachmentFileName(input.fileName);
  if (!cleanName) {
    return { valid: false, error: 'Attachment filename is invalid.' };
  }
  const ext = getAttachmentExtension(cleanName);
  if (ext && BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `For security reasons, executable file "${cleanName}" (${ext}) cannot be attached.`,
    };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { valid: false, error: `File "${cleanName}" is empty.` };
  }
  if (input.sizeBytes > EMAIL_ATTACHMENT_MAX_FILE_BYTES) {
    return {
      valid: false,
      error: `File "${cleanName}" exceeds the 10 MB per-file limit.`,
    };
  }
  return { valid: true };
}

export const EVENT_CATEGORIES = [
  'Technical Symposium',
  'Hackathon',
  'Workshop',
  'Design & Project Expo',
  'Seminar & Keynote',
  'Inter-Club Summit',
] as const;

export const EVENT_BANNER_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_EVENT_BANNER_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);
export const ALLOWED_EVENT_BANNER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export function validateEventBannerFile(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): { valid: boolean; error?: string } {
  const cleanName = sanitizeAttachmentFileName(input.fileName);
  const ext = getAttachmentExtension(cleanName);
  if (!ext || !ALLOWED_EVENT_BANNER_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: 'Upload a PNG, JPG, WEBP, or GIF image for the event banner.',
    };
  }
  const normalizedMime = input.mimeType.trim().toLowerCase();
  if (normalizedMime && !ALLOWED_EVENT_BANNER_MIMES.has(normalizedMime)) {
    return {
      valid: false,
      error: 'Unsupported image MIME type. Use PNG, JPG, WEBP, or GIF.',
    };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { valid: false, error: 'Uploaded image file is empty.' };
  }
  if (input.sizeBytes > EVENT_BANNER_MAX_FILE_BYTES) {
    return {
      valid: false,
      error: 'Event banner image must be 5 MB or smaller.',
    };
  }
  return { valid: true };
}

const EVENT_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/;

export function parseEventTimestampMs(timestamp: string): number {
  const trimmed = timestamp.trim();
  if (!EVENT_TIMESTAMP_REGEX.test(trimmed)) return Number.NaN;
  const isoLike = `${trimmed.replace(' ', 'T')}:00`;
  const parsed = new Date(isoLike);
  return parsed.getTime();
}

export function splitEventDateTime(timestamp: string): { date: string; time: string } {
  const trimmed = timestamp.trim();
  const [datePart = '', timePart = ''] = trimmed.split(/\s+/);
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : '',
    time: /^\d{2}:\d{2}/.test(timePart) ? timePart.slice(0, 5) : '',
  };
}

export function combineEventDateTime(date: string, time: string): string {
  const d = date.trim();
  const t = time.trim();
  if (!d || !t) return '';
  return `${d} ${t.slice(0, 5)}`;
}

export function formatEventScheduleRange(startAt: string, endAt: string): string {
  const startMs = parseEventTimestampMs(startAt);
  const endMs = parseEventTimestampMs(endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return `${startAt} → ${endAt}`;
  }
  const startDateObj = new Date(startMs);
  const endDateObj = new Date(endMs);
  const startDate = splitEventDateTime(startAt).date;
  const endDate = splitEventDateTime(endAt).date;
  const startTime = splitEventDateTime(startAt).time;
  const endTime = splitEventDateTime(endAt).time;

  const startDayLabel = startDateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (startDate === endDate) {
    return `${startDayLabel} · ${startTime} – ${endTime}`;
  }
  const endDayLabel = endDateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startDayLabel} ${startTime} → ${endDayLabel} ${endTime}`;
}

export function getCampusEventLifecycle(
  event: Pick<CampusEvent, 'status' | 'startAt' | 'endAt'>,
  referenceNow: Date = new Date(),
): CampusEventLifecycle {
  if (event.status === 'Draft') return 'Draft';
  const startMs = parseEventTimestampMs(event.startAt);
  const endMs = parseEventTimestampMs(event.endAt);
  const nowMs = referenceNow.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 'Upcoming';
  if (nowMs < startMs) return 'Upcoming';
  if (nowMs <= endMs) return 'Ongoing';
  return 'Completed';
}

export function validateCampusEventInput(input: {
  title: string;
  category: string;
  departmentCode: string;
  hostingClub: string;
  venue: string;
  capacity: number;
  startAt: string;
  endAt: string;
  status: CampusEventStatus;
  facilitators: EventFacilitator[];
}): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.title.trim() || input.title.trim().length < 3) {
    errors.title = 'Event title must be at least 3 characters.';
  } else if (input.title.trim().length > 120) {
    errors.title = 'Event title must be 120 characters or fewer.';
  }

  if (!input.category.trim()) {
    errors.category = 'Select an event category.';
  }

  if (!input.departmentCode.trim()) {
    errors.departmentCode = 'Select a primary host department.';
  }

  if (!input.hostingClub.trim()) {
    errors.hostingClub = 'Hosting club name is required.';
  }

  if (!input.venue.trim()) {
    errors.venue = 'Venue or campus location is required.';
  }

  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 50000) {
    errors.capacity = 'Enter a valid capacity between 1 and 50,000.';
  }

  const startMs = parseEventTimestampMs(input.startAt);
  const endMs = parseEventTimestampMs(input.endAt);

  if (!Number.isFinite(startMs)) {
    errors.startAt = 'Specify a valid start date and time.';
  }
  if (!Number.isFinite(endMs)) {
    errors.endAt = 'Specify a valid end date and time.';
  }
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs <= startMs) {
    errors.endAt = 'End date & time must be after the start date & time.';
  }

  const validFacilitators = input.facilitators.filter((f) => f.name.trim().length > 0);
  if (input.status === 'Published' && validFacilitators.length === 0) {
    errors.facilitators = 'Assign at least one facilitator before publishing.';
  }

  for (const fac of validFacilitators) {
    if (fac.email && fac.email.trim() && !EMAIL_REGEX.test(fac.email.trim())) {
      errors.facilitators = `Invalid facilitator email: ${fac.email.trim()}`;
      break;
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export interface CampusEventFilterOptions {
  departmentCode: string;
  status: 'all' | CampusEventStatus;
  club: string;
  query: string;
}

export function filterCampusEvents(
  events: CampusEvent[],
  opts: CampusEventFilterOptions,
): CampusEvent[] {
  const q = opts.query.trim().toLowerCase();
  const clubFilter = opts.club.trim().toLowerCase();

  return events
    .filter((evt) => {
      if (opts.departmentCode !== 'all' && evt.departmentCode !== opts.departmentCode) {
        return false;
      }
      if (opts.status !== 'all' && evt.status !== opts.status) {
        return false;
      }
      if (clubFilter && clubFilter !== 'all') {
        const matchesHost = evt.hostingClub.toLowerCase() === clubFilter;
        const matchesPartner = evt.collaboratingClubs.some(
          (c) => c.toLowerCase() === clubFilter,
        );
        if (!matchesHost && !matchesPartner) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = [
        evt.title,
        evt.category,
        evt.description,
        evt.departmentCode,
        evt.hostingClub,
        evt.collaboratingClubs.join(' '),
        evt.venue,
        evt.facilitators.map((f) => `${f.name} ${f.role} ${f.departmentCode}`).join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      // Published events before Drafts, then chronological startAt descending
      if (a.status !== b.status) {
        return a.status === 'Published' ? -1 : 1;
      }
      return b.startAt.localeCompare(a.startAt);
    });
}

export interface EventMetricsSummary {
  total: number;
  published: number;
  drafts: number;
  upcomingOrOngoing: number;
  collaborativeEvents: number;
  participatingClubs: number;
  departmentsCovered: number;
}

export function computeEventMetrics(
  events: CampusEvent[],
  referenceNow: Date = new Date(),
): EventMetricsSummary {
  let published = 0;
  let drafts = 0;
  let upcomingOrOngoing = 0;
  let collaborativeEvents = 0;
  const clubs = new Set<string>();
  const depts = new Set<string>();

  for (const evt of events) {
    if (evt.status === 'Published') published += 1;
    else drafts += 1;

    const lifecycle = getCampusEventLifecycle(evt, referenceNow);
    if (lifecycle === 'Upcoming' || lifecycle === 'Ongoing') {
      upcomingOrOngoing += 1;
    }

    if (evt.collaboratingClubs.length > 0) {
      collaborativeEvents += 1;
    }

    if (evt.hostingClub.trim()) clubs.add(evt.hostingClub.trim().toLowerCase());
    for (const c of evt.collaboratingClubs) {
      if (c.trim()) clubs.add(c.trim().toLowerCase());
    }
    if (evt.departmentCode.trim()) depts.add(evt.departmentCode.trim().toUpperCase());
  }

  return {
    total: events.length,
    published,
    drafts,
    upcomingOrOngoing,
    collaborativeEvents,
    participatingClubs: clubs.size,
    departmentsCovered: depts.size,
  };
}



