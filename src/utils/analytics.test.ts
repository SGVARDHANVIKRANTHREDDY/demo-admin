import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSION_SCOPES,
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  computeDashboardMetrics,
  countAuditLogScopes,
  countStudentStatuses,
  exportAuditLogsCsv,
  filterAuditLogs,
  filterDirectoryRecipients,
  filterProjects,
  filterProjectsByQuery,
  filterStudents,
  formatCsv,
  formatFormalEmailForRecipient,
  getAllDirectoryRecipients,
  getInitials,
  getProjectAssociatedRecipients,
  hasPermissionScope,
  resolveBulkEmailRecipients,
  validateBulkEmailInput,
  validateChangePasswordInput,
  validateDepartmentInput,
  validatePrincipalInput,
  validateSmtpSettingsInput,
  validateStudentInput,
} from './analytics';
import { INITIAL_BUILDX_STATE } from '../data/seedData';

test('computeDashboardMetrics calculates live pipeline and totals accurately', () => {
  const metrics = computeDashboardMetrics(INITIAL_BUILDX_STATE);
  assert.equal(metrics.totalStudentsDisplay, 3475);
  assert.equal(metrics.totalDepartments, 9);
  assert.equal(metrics.activeDepartments, 9);
  assert.equal(metrics.assignedHods, 9);
  assert.equal(metrics.vacantHods, 0);
  assert.equal(metrics.totalPrincipals, 5);
  assert.equal(metrics.activePrincipals, 4);
  assert.equal(metrics.totalProjectsDisplay, 220);
  assert.equal(metrics.pendingApprovals, 5);
  assert.equal(metrics.pipeline['Under Review'], 4);
  assert.equal(metrics.pipeline.Approved, 4);
  assert.equal(metrics.pipeline['Revision Required'], 1);
  assert.equal(metrics.pipeline.Rejected, 1);
  assert.equal(metrics.approvalRatePercent, 80);

  const deptCodes = INITIAL_BUILDX_STATE.departments.map((d) => d.code);
  assert.deepEqual(deptCodes, ['CSM', 'CSE', 'CSD', 'ECE', 'CSC', 'EEE', 'IT', 'MECH', 'CIVIL']);
  for (let i = 1; i < INITIAL_BUILDX_STATE.departments.length; i++) {
    assert.ok(
      INITIAL_BUILDX_STATE.departments[i - 1].projectCount >
        INITIAL_BUILDX_STATE.departments[i].projectCount,
    );
  }
});

test('filterStudents filters by search query, department, year, and status', () => {
  const byDept = filterStudents(INITIAL_BUILDX_STATE.students, '', 'CSE', 'all', 'all');
  assert.ok(byDept.length > 0);
  assert.ok(byDept.every((s) => s.departmentCode === 'CSE'));

  const byQuery = filterStudents(INITIAL_BUILDX_STATE.students, 'BX2025IT000', 'all', 'all', 'all');
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].name, 'Karthikeya');

  const statusCounts = countStudentStatuses(INITIAL_BUILDX_STATE.students);
  assert.equal(statusCounts.Active + statusCounts.Inactive + statusCounts.Suspended, 48);
});

test('filterProjects filters by status tab, search query, department, and category', () => {
  const pending = filterProjects(INITIAL_BUILDX_STATE.projects, 'Pending', '', 'all', 'all');
  assert.equal(pending.length, 5);

  const iot = filterProjects(INITIAL_BUILDX_STATE.projects, 'All', 'Energy', 'EEE', 'IoT');
  assert.equal(iot.length, 1);
  assert.equal(iot[0].code, 'PR1');
});

test('canonical permission scopes match the exact 16 database RBAC scopes', () => {
  assert.deepEqual(PERMISSION_SCOPES, [
    'dashboard:read',
    'students:read',
    'projects:review',
    'projects:approve',
    'projects:publish',
    'certificates:issue',
    'certificates:revoke',
    'email:read',
    'email:send',
    'email:broadcast',
    'crm:write',
    'tickets:write',
    'roles:write',
    'audit:read',
    'feature_flags:write',
    'settings:write',
  ]);

  const superAdmin = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'super_admin')!;
  const admin = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'admin')!;
  const hod = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'hod')!;
  assert.equal(superAdmin.permissions.length, 16);
  assert.equal(hasPermissionScope(superAdmin.permissions, 'feature_flags:write'), true);
  assert.equal(hasPermissionScope(admin.permissions, 'roles:write'), false);
  assert.equal(hasPermissionScope(hod.permissions, 'projects:approve'), true);
});

test('validation helpers reject empty or malformed inputs', () => {
  const badStudent = validateStudentInput({ name: '', email: 'invalid', studentId: '12', departmentCode: '' });
  assert.equal(badStudent.valid, false);
  assert.ok(badStudent.errors.name);
  assert.ok(badStudent.errors.email);
  assert.ok(badStudent.errors.studentId);
  assert.ok(badStudent.errors.departmentCode);

  const goodStudent = validateStudentInput({
    name: 'Karthik',
    email: 'karthik@student.buildx.edu',
    studentId: 'BX2026CS101',
    departmentCode: 'CSE',
  });
  assert.equal(goodStudent.valid, true);

  assert.equal(validateDepartmentInput({ code: '', name: '', establishedYear: 1800 }).valid, false);
  assert.equal(validatePrincipalInput({ name: '', email: 'bad', institution: '', phone: '' }).valid, false);
});

test('formatCsv escapes commas and quotes and getInitials strips titles', () => {
  const csv = formatCsv(['Name', 'Note'], [['Karthik, S.', 'Said "Approved"']]);
  assert.equal(csv, 'Name,Note\n"Karthik, S.","Said ""Approved"""');
  assert.equal(getInitials('Dr. Venkata'), 'VE');
  assert.equal(getInitials('Surya'), 'SU');
});

test('resolveBulkEmailRecipients resolves all people, filters by department/status, and deduplicates', () => {
  const allActive = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'Active',
    departmentCode: 'all',
  });
  assert.equal(allActive.counts.hods, 9);
  assert.equal(allActive.counts.principals, 4);
  assert.equal(
    allActive.counts.students,
    countStudentStatuses(INITIAL_BUILDX_STATE.students).Active,
  );
  assert.equal(
    allActive.recipients.length,
    allActive.counts.students + allActive.counts.hods + allActive.counts.principals,
  );

  const allAccounts = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'All',
    departmentCode: 'all',
    customEmailsRaw: 'principal@buildx.edu, dean@buildx.edu, not-an-email',
  });
  assert.equal(allAccounts.counts.students, 48);
  assert.equal(allAccounts.counts.hods, 9);
  assert.equal(allAccounts.counts.principals, 5);
  // principal@buildx.edu is deduplicated; only dean@buildx.edu counts as custom
  assert.equal(allAccounts.counts.custom, 1);
  assert.deepEqual(allAccounts.invalidEmails, ['not-an-email']);

  const cseOnly = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: false,
    accountStatus: 'All',
    departmentCode: 'CSE',
  });
  assert.equal(cseOnly.counts.hods, 1);
  assert.equal(cseOnly.counts.principals, 0);
  assert.ok(cseOnly.recipients.every((r) => r.departmentCode === 'CSE'));

  const invalidBulk = validateBulkEmailInput({
    subject: '',
    body: '',
    recipientCount: 0,
    invalidEmails: ['bad'],
  });
  assert.equal(invalidBulk.valid, false);
  assert.ok(invalidBulk.errors.recipients);
  assert.ok(invalidBulk.errors.customEmails);
  assert.ok(invalidBulk.errors.subject);
  assert.ok(invalidBulk.errors.body);
});

test('formatFormalEmailForRecipient generates role-specific formal formats with same subject and body', () => {
  const allActive = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'Active',
    departmentCode: 'all',
  });

  const student = allActive.recipients.find((r) => r.role === 'Student')!;
  const hod = allActive.recipients.find((r) => r.role === 'HOD')!;
  const principal = allActive.recipients.find((r) => r.role === 'Principal')!;

  const opts = {
    subject: 'Annual Academic Review Schedule',
    body: 'Please submit all departmental project evaluation reports before Friday 5:00 PM.',
    senderName: 'BuildX Platform',
    platformName: 'BuildX',
  };

  const studentMail = formatFormalEmailForRecipient(student, opts);
  assert.ok(studentMail.startsWith(`Hello ${student.name},`));
  assert.ok(studentMail.includes(opts.body));
  assert.ok(studentMail.endsWith('Regards,\nBuildX Platform'));
  assert.equal(studentMail.includes('Respected Sir/Madam'), false);

  const hodMail = formatFormalEmailForRecipient(hod, opts);
  assert.ok(
    hodMail.startsWith(
      `From: BuildX Platform (BuildX)\nTo: ${hod.name},\nHead of Department (${hod.departmentCode})`,
    ),
  );
  assert.ok(hodMail.includes(`Subject: ${opts.subject}`));
  assert.ok(hodMail.includes('Respected Sir/Madam,'));
  assert.ok(hodMail.includes(opts.body));
  assert.ok(hodMail.endsWith('Regards,\nBuildX Platform'));

  const principalMail = formatFormalEmailForRecipient(principal, opts);
  assert.ok(
    principalMail.startsWith(
      `From: BuildX Platform (BuildX)\nTo: The Principal (${principal.name}),\n${principal.institution}`,
    ),
  );
  assert.ok(principalMail.includes(`Subject: ${opts.subject}`));
  assert.ok(principalMail.includes('Respected Sir/Madam,'));
  assert.ok(principalMail.includes(opts.body));
  assert.ok(principalMail.endsWith('Regards,\nBuildX Platform'));

  // Empty fallback placeholders should read [Enter subject] and [Enter message]
  const emptyFallbackHod = formatFormalEmailForRecipient(hod, {
    subject: '',
    body: '',
    senderName: 'BuildX Platform',
    platformName: 'BuildX',
  });
  assert.ok(emptyFallbackHod.includes('Subject: [Enter subject]'));
  assert.ok(emptyFallbackHod.includes('[Enter message]'));

  // All-people dispatch generates distinct role-formatted emails
  const planned = buildRoleFormattedDispatches(allActive.recipients, opts);
  assert.equal(planned.dispatches.length, allActive.recipients.length);
  assert.deepEqual(
    planned.rolePreviews.map((p) => p.role),
    ['Student', 'HOD', 'Principal'],
  );
  assert.ok(planned.rolePreviews[0].formattedEmail.startsWith('Hello '));
  assert.ok(planned.rolePreviews[1].formattedEmail.includes('Head of Department ('));
  assert.ok(planned.rolePreviews[2].formattedEmail.includes('To: The Principal ('));
});

test('getAllDirectoryRecipients and filterDirectoryRecipients find individual HODs, principals, and students', () => {
  const directory = getAllDirectoryRecipients(INITIAL_BUILDX_STATE);
  assert.equal(directory.length, 48 + 9 + 5);

  const onlyCsmHod = filterDirectoryRecipients(directory, 'CSM', 'HOD');
  assert.equal(onlyCsmHod.length, 1);
  assert.equal(onlyCsmHod[0].name, 'Dr. Harishankar');

  const onlyPrincipal = filterDirectoryRecipients(directory, 'Raghavendra', 'Principal');
  assert.equal(onlyPrincipal.length, 1);
  assert.equal(onlyPrincipal[0].institution, 'BuildX Institute of Technology');

  const onlyKarthikeya = filterDirectoryRecipients(directory, 'Karthikeya', 'Student');
  assert.equal(onlyKarthikeya.length, 1);
  assert.equal(onlyKarthikeya[0].role, 'Student');
});

test('validateChangePasswordInput enforces length, special chars, and matching confirm password', () => {
  const emptyRes = validateChangePasswordInput({
    newPassword: '',
    confirmPassword: '',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.newPassword);
  assert.ok(emptyRes.errors.confirmPassword);

  const shortRes = validateChangePasswordInput({
    newPassword: 'Abc1!',
    confirmPassword: 'Abc1!',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(shortRes.valid, false);
  assert.match(shortRes.errors.newPassword, /10 characters/);

  const weakRes = validateChangePasswordInput({
    newPassword: 'longpasswordonly',
    confirmPassword: 'longpasswordonly',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(weakRes.valid, false);
  assert.match(weakRes.errors.newPassword, /number and one special character/);

  const mismatchRes = validateChangePasswordInput({
    newPassword: 'BuildX@2026!',
    confirmPassword: 'BuildX@2025!',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(mismatchRes.valid, false);
  assert.equal(mismatchRes.errors.confirmPassword, 'Passwords do not match.');

  const validRes = validateChangePasswordInput({
    newPassword: 'BuildX@2026!',
    confirmPassword: 'BuildX@2026!',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(validRes.valid, true);
  assert.deepEqual(validRes.errors, {});
});

test('getProjectAssociatedRecipients and resolveBulkEmailRecipients resolve creator, contributors, and supervisor for a project', () => {
  const pr1People = getProjectAssociatedRecipients(INITIAL_BUILDX_STATE, 'pr1');
  assert.equal(pr1People.length, 4);
  assert.deepEqual(
    pr1People.map((p) => [p.name, p.role, p.projectRoleLabel]),
    [
      ['Charan', 'Student', 'Creator'],
      ['Saikiran', 'Student', 'Contributor · Hardware Lead'],
      ['Aravind', 'Student', 'Contributor · Firmware'],
      ['Dr. Balasubramanian', 'HOD', 'Supervisor'],
    ],
  );

  const bulkAllProject = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'All',
    departmentCode: 'all',
    projectId: 'pr1',
  });
  assert.equal(bulkAllProject.recipients.length, 4);
  assert.equal(bulkAllProject.counts.students, 3);
  assert.equal(bulkAllProject.counts.hods, 1);
  assert.equal(bulkAllProject.counts.principals, 0);

  const bulkActiveProject = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'Active',
    departmentCode: 'all',
    projectId: 'pr1',
  });
  // Aravind is Suspended in seedData, so Active returns 2 students + 1 HOD
  assert.equal(bulkActiveProject.recipients.length, 3);
  assert.equal(bulkActiveProject.counts.students, 2);
  assert.equal(bulkActiveProject.counts.hods, 1);

  const bulkStudentsOnly = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: false,
    includePrincipals: false,
    accountStatus: 'All',
    departmentCode: 'all',
    projectId: 'pr1',
  });
  assert.equal(bulkStudentsOnly.recipients.length, 3);
  assert.ok(bulkStudentsOnly.recipients.every((r) => r.role === 'Student'));

  const byTitle = filterProjectsByQuery(INITIAL_BUILDX_STATE.projects, 'Federated');
  assert.equal(byTitle.length, 1);
  assert.equal(byTitle[0].code, 'PR2');

  const byCode = filterProjectsByQuery(INITIAL_BUILDX_STATE.projects, 'pr10');
  assert.equal(byCode.length, 1);
  assert.equal(byCode[0].code, 'PR10');

  const byDept = filterProjectsByQuery(INITIAL_BUILDX_STATE.projects, 'CSM');
  assert.equal(byDept.length, 2);
});

test('buildProjectDecisionEmail formats approval, revision, rejection, and review messages cleanly', () => {
  const approved = buildProjectDecisionEmail({
    projectTitle: 'Smart Campus Energy Monitoring with IoT',
    projectCode: 'PR1',
    status: 'Approved',
  });
  assert.equal(approved.subject, 'Project Approved: Smart Campus Energy Monitoring with IoT (PR1)');
  assert.ok(approved.body.includes('has been approved'));

  const revision = buildProjectDecisionEmail({
    projectTitle: 'Smart Campus Energy Monitoring with IoT',
    projectCode: 'PR1',
    status: 'Revision Required',
    note: 'Add PCB thermal test logs.',
  });
  assert.ok(revision.subject.startsWith('Revision Required:'));
  assert.ok(revision.body.includes('Requested revisions:\nAdd PCB thermal test logs.'));

  const rejected = buildProjectDecisionEmail({
    projectTitle: 'Smart Campus Energy Monitoring with IoT',
    projectCode: 'PR1',
    status: 'Rejected',
    note: 'Missing safety isolation benchmarks.',
  });
  assert.ok(rejected.subject.startsWith('Project Rejected:'));
  assert.ok(rejected.body.includes('was rejected'));
  assert.ok(rejected.body.includes('Reason for rejection:\nMissing safety isolation benchmarks.'));
});

test('filterAuditLogs separates student, admin, and principal/HOD logs and filters by date, time, timeline, and project', () => {
  const counts = countAuditLogScopes(INITIAL_BUILDX_STATE.auditLogs);
  assert.equal(counts.all, INITIAL_BUILDX_STATE.auditLogs.length);
  assert.ok(counts.student > 0);
  assert.ok(counts.admin > 0);
  assert.ok(counts.principal_hod > 0);
  assert.equal(counts.student + counts.admin + counts.principal_hod, counts.all);
  assert.ok(counts.approvals > 0);
  assert.ok(counts.rejections > 0);

  const baseFilter = {
    scope: 'all' as const,
    leadershipRole: 'all' as const,
    query: '',
    action: 'all' as const,
    projectId: 'all',
    departmentCode: 'all',
    timelinePreset: 'all' as const,
    fromDate: '',
    fromTime: '',
    toDate: '',
    toTime: '',
    sortOrder: 'newest' as const,
  };

  const studentLogs = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    scope: 'student',
  });
  assert.ok(studentLogs.length > 0);
  assert.ok(studentLogs.every((l) => l.scope === 'student' && l.actorRole === 'Student'));

  const adminLogs = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    scope: 'admin',
  });
  assert.ok(adminLogs.length > 0);
  assert.ok(adminLogs.every((l) => l.scope === 'admin'));

  const principalsOnly = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    scope: 'principal_hod',
    leadershipRole: 'Principal',
  });
  assert.ok(principalsOnly.length > 0);
  assert.ok(principalsOnly.every((l) => l.actorRole === 'Principal'));

  const hodsOnly = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    scope: 'principal_hod',
    leadershipRole: 'HOD',
  });
  assert.ok(hodsOnly.length > 0);
  assert.ok(hodsOnly.every((l) => l.actorRole === 'HOD'));

  // Exact date + time range
  const nov25Window = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    fromDate: '2026-11-25',
    fromTime: '11:00',
    toDate: '2026-11-25',
    toTime: '17:00',
  });
  assert.equal(nov25Window.length, 3);
  assert.ok(
    nov25Window.every(
      (l) => l.timestamp >= '2026-11-25 11:00' && l.timestamp <= '2026-11-25 17:00',
    ),
  );

  // Time-of-day only window (morning 08:00 to 10:30 across all dates)
  const morningLogs = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    fromTime: '08:00',
    toTime: '10:30',
  });
  assert.ok(morningLogs.length > 0);
  assert.ok(
    morningLogs.every((l) => {
      const t = l.timestamp.split(' ')[1];
      return t >= '08:00' && t <= '10:30';
    }),
  );

  // Timeline preset relative to fixed referenceNow (2026-11-30 12:00)
  const refNow = new Date('2026-11-30T12:00:00');
  const last24h = filterAuditLogs(
    INITIAL_BUILDX_STATE.auditLogs,
    { ...baseFilter, timelinePreset: '24h' },
    refNow,
  );
  assert.ok(last24h.length >= 3);
  assert.ok(last24h.every((l) => l.timestamp >= '2026-11-29 12:00'));

  // Project + Action filter
  const pr5Reject = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    projectId: 'pr5',
    action: 'Rejected',
  });
  assert.equal(pr5Reject.length, 1);
  assert.equal(pr5Reject[0].actor, 'Surya');

  const csv = exportAuditLogsCsv(pr5Reject);
  assert.ok(csv.includes('Log ID,Timestamp,Section,Actor,Role,Action'));
  assert.ok(csv.includes('AUD-1005'));
  assert.ok(csv.includes('PR5'));
});

test('validateSmtpSettingsInput validates SMTP host, port range, sender name, and sender email', () => {
  const invalid = validateSmtpSettingsInput({
    smtpHost: '',
    port: 70000,
    senderName: '',
    senderEmail: 'not-an-email',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.smtpHost);
  assert.ok(invalid.errors.port);
  assert.ok(invalid.errors.senderName);
  assert.ok(invalid.errors.senderEmail);

  const valid = validateSmtpSettingsInput({
    smtpHost: 'smtp.buildx.edu',
    port: 587,
    senderName: 'BuildX Platform',
    senderEmail: 'noreply@buildx.edu',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, {});
});

