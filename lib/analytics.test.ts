import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMailSnippet,
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  computeDashboardMetrics,
  computeEventMetrics,
  countAuditLogScopes,
  countMailboxFolders,
  countStudentStatuses,
  exportAuditLogsCsv,
  filterAuditLogs,
  filterAuditLogsForEntity,
  filterCampusEvents,
  filterEmailTemplates,
  filterMailMessages,
  filterProjects,
  filterProjectsByQuery,
  filterStudents,
  filterVerifiedProjects,
  formatAttachmentSize,
  formatCsv,
  formatEventScheduleRange,
  formatFormalEmailForRecipient,
  getCampusEventLifecycle,
  getInitials,
  getProjectAssociatedRecipients,
  getProjectVerificationRecords,
  groupAuditSearchEntities,
  hasPermissionScope,
  parseRecipientInputList,
  PERMISSION_SCOPES,
  resolveBulkEmailRecipients,
  sanitizeAttachmentFileName,
  validateAttachmentMetadata,
  validateBulkEmailInput,
  validateCampusEventInput,
  validateChangePasswordInput,
  validateComposeMailInput,
  validateDepartmentInput,
  validateEmailTemplateInput,
  validateEventBannerFile,
  validatePrincipalInput,
  validateSmtpSettingsInput,
  validateStudentInput,
} from './analytics';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken } from './auth';
import { detectImageMagicMime } from './event-banners';
import { INITIAL_BUILDX_STATE } from './seedData';

test('computeDashboardMetrics matches BuildX initial dataset KPIs', () => {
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
  assert.equal(metrics.pipeline.Approved, 4);
  assert.equal(metrics.pipeline['Under Review'], 4);
  assert.equal(metrics.pipeline['Revision Required'], 1);
  assert.equal(metrics.pipeline.Rejected, 1);
});

test('filterStudents filters by search query, department, year, and status', () => {
  const all = INITIAL_BUILDX_STATE.students;
  assert.equal(all.length, 48);

  const byQuery = filterStudents(all, 'karthikeya', 'all', 'all', 'all');
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].studentId, 'BX2025IT000');

  const cseYear4 = filterStudents(all, '', 'CSE', '4', 'all');
  assert.ok(cseYear4.every((s) => s.departmentCode === 'CSE' && s.year === 4));

  const counts = countStudentStatuses(all);
  assert.equal(counts.Active, 34);
  assert.equal(counts.Inactive, 5);
  assert.equal(counts.Suspended, 9);
});

test('filterProjects filters by status tab, search, department, and category', () => {
  const pending = filterProjects(
    INITIAL_BUILDX_STATE.projects,
    'Pending',
    '',
    'all',
    'all',
  );
  assert.equal(pending.length, 5);

  const iotApproved = filterProjects(
    INITIAL_BUILDX_STATE.projects,
    'All',
    'Energy',
    'EEE',
    'all',
  );
  assert.equal(iotApproved.length, 1);
  assert.equal(iotApproved[0].id, 'pr1');
});

test('permission scopes enforce RBAC boundaries', () => {
  const superAdmin = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'super_admin')!;
  const hod = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'hod')!;
  const student = INITIAL_BUILDX_STATE.roles.find((r) => r.id === 'student')!;

  assert.equal(superAdmin.permissions.length, PERMISSION_SCOPES.length);
  assert.equal(hasPermissionScope(hod.permissions, 'projects:approve'), true);
  assert.equal(hasPermissionScope(hod.permissions, 'settings:write'), false);
  assert.equal(hasPermissionScope(student.permissions, 'dashboard:read'), true);
  assert.equal(hasPermissionScope(student.permissions, 'projects:approve'), false);
});

test('validators catch invalid inputs and accept valid submissions', () => {
  const badStudent = validateStudentInput({
    name: '',
    email: 'invalid-email',
    studentId: '12',
    departmentCode: '',
  });
  assert.equal(badStudent.valid, false);
  assert.ok(badStudent.errors.name);
  assert.ok(badStudent.errors.email);
  assert.ok(badStudent.errors.studentId);
  assert.ok(badStudent.errors.departmentCode);

  const goodStudent = validateStudentInput({
    name: 'Ananya Sharma',
    email: 'ananya@student.buildx.edu',
    studentId: 'BX2026CS104',
    departmentCode: 'CSE',
  });
  assert.equal(goodStudent.valid, true);

  assert.equal(
    validateDepartmentInput({ code: 'A', name: '', establishedYear: 1800 }).valid,
    false,
  );
  assert.equal(
    validateDepartmentInput({ code: 'AI', name: 'AI Research', establishedYear: 2024 }).valid,
    true,
  );

  assert.equal(
    validatePrincipalInput({ name: '', email: 'x', institution: '', phone: '' }).valid,
    false,
  );
});

test('utilities format CSV cells and initials cleanly', () => {
  const csv = formatCsv(['Name', 'Note'], [['Rohan, Jr.', 'Said "Hi"']]);
  assert.equal(csv, 'Name,Note\n"Rohan, Jr.","Said ""Hi"""');
  assert.equal(getInitials('Dr. Harishankar'), 'HA');
  assert.equal(getInitials('Ananya Sharma'), 'AS');
});

test('resolveBulkEmailRecipients deduplicates and filters students, HODs, principals, and custom emails', () => {
  const allActive = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: true,
    accountStatus: 'Active',
    departmentCode: 'all',
    customEmailsRaw: '',
  });
  assert.equal(allActive.counts.students, 34);
  assert.equal(allActive.counts.hods, 9);
  assert.equal(allActive.counts.principals, 4);
  assert.equal(allActive.recipients.length, 47);

  const csmAll = resolveBulkEmailRecipients(INITIAL_BUILDX_STATE, {
    includeStudents: true,
    includeHods: true,
    includePrincipals: false,
    accountStatus: 'All',
    departmentCode: 'CSM',
    customEmailsRaw: 'guest@buildx.edu, bad-email',
  });
  assert.deepEqual(csmAll.invalidEmails, ['bad-email']);
  assert.equal(csmAll.counts.hods, 1);
  assert.equal(csmAll.counts.custom, 1);
});

test('formatFormalEmailForRecipient applies student, HOD, and principal formal layouts automatically', () => {
  const studentLetter = formatFormalEmailForRecipient(
    {
      name: 'Karthikeya',
      email: 'karthikeya0@student.buildx.edu',
      role: 'Student',
      departmentCode: 'IT',
    },
    {
      subject: 'Project Review Window',
      body: 'Please upload your final report before Friday.',
      senderName: 'BuildX Platform',
      platformName: 'BuildX',
    },
  );
  assert.match(studentLetter, /Hello Karthikeya,/);
  assert.match(studentLetter, /Best regards,\nBuildX Platform/);

  const hodLetter = formatFormalEmailForRecipient(
    {
      name: 'Dr. Harishankar',
      email: 'harishankar@buildx.edu',
      role: 'HOD',
      departmentCode: 'CSM',
    },
    {
      subject: 'Department Review',
      body: 'Kindly verify project submissions.',
      senderName: 'BuildX Platform',
      platformName: 'BuildX',
    },
  );
  assert.match(hodLetter, /To: The HOD \(Dr\. Harishankar\),\nHead of Department \(CSM\)/);
  assert.match(hodLetter, /Respected Sir\/Madam,/);

  const principalLetter = formatFormalEmailForRecipient(
    {
      name: 'Dr. Raghavendra',
      email: 'principal@buildx.edu',
      role: 'Principal',
      institution: 'BuildX Institute of Technology',
    },
    {
      subject: 'Semester Briefing',
      body: 'Monthly project summary is ready.',
      senderName: 'BuildX Platform',
      platformName: 'BuildX',
    },
  );
  assert.match(
    principalLetter,
    /To: The Principal \(Dr\. Raghavendra\),\nBuildX Institute of Technology/,
  );

  const batch = buildRoleFormattedDispatches(
    [
      { name: 'Charan', email: 'charan@student.buildx.edu', role: 'Student', departmentCode: 'EEE' },
      { name: 'Dr. Venkata', email: 'venkata@buildx.edu', role: 'HOD', departmentCode: 'CSE' },
    ],
    {
      subject: 'Update',
      body: 'Testing role batch.',
      senderName: 'BuildX Platform',
      platformName: 'BuildX',
    },
  );
  assert.equal(batch.dispatches.length, 2);
  assert.equal(batch.rolePreviews.length, 2);
});

test('validateBulkEmailInput and validateChangePasswordInput validate fields cleanly', () => {
  const emptyRes = validateBulkEmailInput({
    subject: '',
    body: '',
    recipientCount: 0,
    invalidEmails: ['oops'],
  });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.recipients);
  assert.ok(emptyRes.errors.customEmails);
  assert.ok(emptyRes.errors.subject);
  assert.ok(emptyRes.errors.body);

  const weakRes = validateChangePasswordInput({
    newPassword: 'longpasswordonly',
    confirmPassword: 'longpasswordonly',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(weakRes.valid, false);
  assert.match(weakRes.errors.newPassword, /number and one special character/);

  const validRes = validateChangePasswordInput({
    newPassword: 'BuildX@2026!',
    confirmPassword: 'BuildX@2026!',
    minLength: 10,
    requireSpecialChars: true,
  });
  assert.equal(validRes.valid, true);
});

test('getProjectAssociatedRecipients and buildProjectDecisionEmail resolve team and messages', () => {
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

  const byTitle = filterProjectsByQuery(INITIAL_BUILDX_STATE.projects, 'Federated');
  assert.equal(byTitle.length, 1);
  assert.equal(byTitle[0].code, 'PR2');

  const revision = buildProjectDecisionEmail({
    projectTitle: 'Smart Campus Energy Monitoring with IoT',
    projectCode: 'PR1',
    status: 'Revision Required',
    note: 'Add PCB thermal test logs.',
  });
  assert.ok(revision.subject.startsWith('Revision Required:'));
  assert.ok(revision.body.includes('Requested revisions:\nAdd PCB thermal test logs.'));
});

test('filterAuditLogs filters scopes, dates, times, and projects accurately', () => {
  const counts = countAuditLogScopes(INITIAL_BUILDX_STATE.auditLogs);
  assert.equal(counts.all, INITIAL_BUILDX_STATE.auditLogs.length);
  assert.equal(counts.student + counts.admin + counts.principal_hod, counts.all);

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

  const nov25Window = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    fromDate: '2026-11-25',
    fromTime: '11:00',
    toDate: '2026-11-25',
    toTime: '17:00',
  });
  assert.equal(nov25Window.length, 3);

  const pr5Reject = filterAuditLogs(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    projectId: 'pr5',
    action: 'Rejected',
  });
  assert.equal(pr5Reject.length, 1);
  assert.equal(pr5Reject[0].actor, 'Surya');

  const csv = exportAuditLogsCsv(pr5Reject);
  assert.ok(csv.includes('AUD-1005'));
  assert.ok(csv.includes('PR5'));
});

test('validateSmtpSettingsInput and auth scrypt/HMAC helpers work securely', () => {
  const invalid = validateSmtpSettingsInput({
    smtpHost: '',
    port: 70000,
    senderName: '',
    senderEmail: 'not-an-email',
  });
  assert.equal(invalid.valid, false);

  const { salt, hash } = hashPassword('BuildX@2026!');
  assert.equal(verifyPassword('BuildX@2026!', salt, hash), true);
  assert.equal(verifyPassword('WrongPass@2026!', salt, hash), false);

  const token = signSessionToken({ sub: 'surya', signedOut: false, iat: Date.now() });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 'surya');
  assert.equal(verified.signedOut, false);
  assert.equal(verifySessionToken(`${token}tampered`), null);
});

test('mailbox counts, filtering, recipient parsing, and compose validation work accurately', () => {
  const counts = countMailboxFolders(INITIAL_BUILDX_STATE.mailbox);
  assert.equal(counts.inboxTotal, 5);
  assert.equal(counts.inboxUnread, 3);
  assert.equal(counts.sentTotal, 3);
  assert.equal(counts.draftsTotal, 2);
  assert.equal(counts.trashTotal, 2);

  const unreadInbox = filterMailMessages(INITIAL_BUILDX_STATE.mailbox, {
    folder: 'inbox',
    filter: 'unread',
  });
  assert.equal(unreadInbox.length, 3);
  assert.equal(unreadInbox[0].id, 'msg-in-1');

  const pr1Mail = filterMailMessages(INITIAL_BUILDX_STATE.mailbox, {
    folder: 'inbox',
    query: 'Circuit_Schematics',
  });
  assert.equal(pr1Mail.length, 1);
  assert.equal(pr1Mail[0].id, 'msg-in-3');

  const parsed = parseRecipientInputList(
    'Dr. Raghavendra <principal@buildx.edu>, charan10@student.buildx.edu, bad-addr',
  );
  assert.equal(parsed.recipients.length, 2);
  assert.deepEqual(parsed.invalidEmails, ['bad-addr']);

  const emptyDraft = validateComposeMailInput({
    recipients: [],
    subject: '',
    body: '',
    isDraft: true,
  });
  assert.equal(emptyDraft.valid, false);

  const validDraft = validateComposeMailInput({
    recipients: [],
    subject: 'Lab Notice',
    body: '',
    isDraft: true,
  });
  assert.equal(validDraft.valid, true);

  const badSend = validateComposeMailInput({
    recipients: [],
    subject: 'Missing recipient',
    body: 'Body text',
    isDraft: false,
  });
  assert.equal(badSend.valid, false);
  assert.ok(badSend.errors.to);

  const snippet = buildMailSnippet('Hello\n\n   World\tfrom BuildX');
  assert.equal(snippet, 'Hello World from BuildX');
});

test('project verification records and verified filters work accurately', () => {
  const verified = getProjectVerificationRecords(INITIAL_BUILDX_STATE.projects);
  // Pending projects (pr1, pr6, pr7, pr11, pr14) must not appear in Project Verified
  assert.equal(verified.length, 10);
  assert.equal(verified.some((r) => r.project.status === 'Pending'), false);
  assert.equal(verified.some((r) => r.verifierRole === 'HOD'), false);
  assert.ok(verified.every((r) => r.verifierRole === 'Admin' || r.verifierRole === 'Super Admin'));

  const rejectedBySurya = filterVerifiedProjects(verified, 'Rejected', 'Surya');
  assert.equal(rejectedBySurya.length, 1);
  assert.equal(rejectedBySurya[0].project.code, 'PR5');
  assert.equal(rejectedBySurya[0].verifierName, 'Surya');
  assert.equal(rejectedBySurya[0].verifierRole, 'Super Admin');

  const verifiedByAdmin = filterVerifiedProjects(verified, 'All', 'Admin');
  assert.equal(verifiedByAdmin.length, 10);
});

test('validateEmailTemplateInput and filterEmailTemplates handle templates accurately', () => {
  const invalid = validateEmailTemplateInput({
    title: '  ',
    category: 'Unknown',
    subject: '',
    body: '',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.category);
  assert.ok(invalid.errors.subject);
  assert.ok(invalid.errors.body);

  const valid = validateEmailTemplateInput({
    title: 'Exam Schedule Circular',
    category: 'Academic Notice',
    subject: 'End-Semester Lab Assessment Schedule',
    body: 'Please report to Lab 3 at 09:30 AM.',
  });
  assert.equal(valid.valid, true);

  assert.ok(INITIAL_BUILDX_STATE.emailTemplates.length >= 4);
  const filtered = filterEmailTemplates(
    INITIAL_BUILDX_STATE.emailTemplates,
    'demo day',
    'Event Invitation',
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'tpl-2');
});

test('email attachment sanitization, size formatting, and security checks behave accurately', () => {
  assert.equal(sanitizeAttachmentFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeAttachmentFileName('C:\\fakepath\\Report<Final>.pdf'), 'ReportFinal.pdf');
  assert.equal(formatAttachmentSize(512), '512 B');
  assert.equal(formatAttachmentSize(2048), '2.0 KB');
  assert.equal(formatAttachmentSize(2 * 1024 * 1024), '2.00 MB');

  assert.equal(
    validateAttachmentMetadata({ fileName: 'brochure.pdf', sizeBytes: 120_000 }).valid,
    true,
  );
  const blockedExe = validateAttachmentMetadata({
    fileName: 'installer.exe',
    sizeBytes: 1024,
  });
  assert.equal(blockedExe.valid, false);
  assert.match(blockedExe.error ?? '', /executable/i);

  const oversized = validateAttachmentMetadata({
    fileName: 'archive.zip',
    sizeBytes: 12 * 1024 * 1024,
  });
  assert.equal(oversized.valid, false);
  assert.match(oversized.error ?? '', /10 MB/);

  const empty = validateAttachmentMetadata({ fileName: 'notes.txt', sizeBytes: 0 });
  assert.equal(empty.valid, false);
});

test('groupAuditSearchEntities shows each matched person/project once and filterAuditLogsForEntity isolates full history', () => {
  const baseFilter = {
    scope: 'all' as const,
    leadershipRole: 'all' as const,
    query: 'surya',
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

  const suryaMatches = groupAuditSearchEntities(INITIAL_BUILDX_STATE.auditLogs, baseFilter);
  assert.equal(suryaMatches.length, 4);
  assert.deepEqual(
    suryaMatches.map((m) => m.label),
    ['Suryavardhan', 'Suryavansh', 'Suryaprakash', 'Surya'],
  );
  assert.equal(suryaMatches[0].lastLog.action, 'Email Sent');
  assert.equal(suryaMatches[0].lastLog.timestamp, '2026-11-30 10:15');
  assert.equal(suryaMatches[1].lastLog.action, 'Project Updated');
  assert.equal(suryaMatches[1].totalEvents, 3);
  assert.equal(suryaMatches[3].totalEvents, 6);

  // Even when sortOrder is 'oldest', lastLog must still reflect the latest action performed
  const oldestOrderMatches = groupAuditSearchEntities(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    sortOrder: 'oldest',
  });
  const suryaEntry = oldestOrderMatches.find((m) => m.label === 'Surya');
  assert.ok(suryaEntry);
  assert.equal(suryaEntry.lastLog.id, 'AUD-1026');
  assert.equal(suryaEntry.lastLog.timestamp, '2026-11-29 17:45');

  // Clicking Surya must NOT pull in Suryavardhan, Suryavansh, or Suryaprakash logs
  const onlySuryaLogs = filterAuditLogsForEntity(
    INITIAL_BUILDX_STATE.auditLogs,
    { kind: 'person', key: 'surya', label: 'Surya' },
    baseFilter,
  );
  assert.equal(onlySuryaLogs.length, 6);
  assert.ok(onlySuryaLogs.every((entry) => entry.actor === 'Surya'));

  // Clicking Suryavansh shows all 3 logs related to Suryavansh
  const suryavanshLogs = filterAuditLogsForEntity(
    INITIAL_BUILDX_STATE.auditLogs,
    { kind: 'person', key: 'suryavansh', label: 'Suryavansh' },
    baseFilter,
  );
  assert.equal(suryavanshLogs.length, 3);
  assert.deepEqual(
    suryavanshLogs.map((l) => l.id),
    ['AUD-1034', 'AUD-1031', 'AUD-1029'],
  );

  // Searching a project code shows that project once and drills into all project logs
  const projectMatches = groupAuditSearchEntities(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    query: 'PR2',
  });
  assert.equal(projectMatches.length, 1);
  assert.equal(projectMatches[0].kind, 'project');
  assert.equal(projectMatches[0].lastLog.id, 'AUD-1028');
  assert.equal(projectMatches[0].totalEvents, 4);

  const pr2Logs = filterAuditLogsForEntity(
    INITIAL_BUILDX_STATE.auditLogs,
    { kind: 'project', key: projectMatches[0].key, label: projectMatches[0].label },
    baseFilter,
  );
  assert.equal(pr2Logs.length, 4);

  // General keyword fallback still deduplicates by person
  const keywordMatches = groupAuditSearchEntities(INITIAL_BUILDX_STATE.auditLogs, {
    ...baseFilter,
    query: 'calldata',
  });
  assert.equal(keywordMatches.length, 1);
  assert.equal(keywordMatches[0].label, 'Surya');
  assert.equal(keywordMatches[0].lastLog.id, 'AUD-1005');
});

test('filterCampusEvents filters by department, status, collaborating club, and facilitator search', () => {
  const all = INITIAL_BUILDX_STATE.events;
  assert.equal(all.length, 6);

  const csmOnly = filterCampusEvents(all, {
    departmentCode: 'CSM',
    status: 'all',
    club: 'all',
    query: '',
  });
  assert.equal(csmOnly.length, 1);
  assert.equal(csmOnly[0].id, 'evt-1');

  const drafts = filterCampusEvents(all, {
    departmentCode: 'all',
    status: 'Draft',
    club: 'all',
    query: '',
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].id, 'evt-6');

  // Filtering by collaborating partner club matches evt-2 and evt-6
  const mechSociety = filterCampusEvents(all, {
    departmentCode: 'all',
    status: 'all',
    club: 'MECH Mechatronics Society',
    query: '',
  });
  assert.equal(mechSociety.length, 1);
  assert.equal(mechSociety[0].id, 'evt-2');

  const facilitatorQuery = filterCampusEvents(all, {
    departmentCode: 'all',
    status: 'all',
    club: 'all',
    query: 'Harishankar',
  });
  assert.equal(facilitatorQuery.length, 1);
  assert.equal(facilitatorQuery[0].id, 'evt-1');
});

test('computeEventMetrics and getCampusEventLifecycle compute accurate counts and phases', () => {
  const refNow = new Date('2026-12-09T12:00:00');
  const metrics = computeEventMetrics(INITIAL_BUILDX_STATE.events, refNow);

  assert.equal(metrics.total, 6);
  assert.equal(metrics.published, 5);
  assert.equal(metrics.drafts, 1);
  assert.equal(metrics.collaborativeEvents, 6);
  assert.equal(metrics.departmentsCovered, 6);
  assert.equal(metrics.upcomingOrOngoing, 4);

  const evt1 = INITIAL_BUILDX_STATE.events.find((e) => e.id === 'evt-1')!;
  const evt2 = INITIAL_BUILDX_STATE.events.find((e) => e.id === 'evt-2')!;
  const evt5 = INITIAL_BUILDX_STATE.events.find((e) => e.id === 'evt-5')!;
  const evt6 = INITIAL_BUILDX_STATE.events.find((e) => e.id === 'evt-6')!;

  assert.equal(getCampusEventLifecycle(evt1, refNow), 'Upcoming');
  assert.equal(getCampusEventLifecycle(evt2, refNow), 'Ongoing');
  assert.equal(getCampusEventLifecycle(evt5, refNow), 'Completed');
  assert.equal(getCampusEventLifecycle(evt6, refNow), 'Draft');

  const sameDayRange = formatEventScheduleRange('2026-12-22 10:00', '2026-12-22 16:30');
  assert.match(sameDayRange, /10:00 – 16:30/);
  const multiDayRange = formatEventScheduleRange('2026-12-18 09:30', '2026-12-19 17:00');
  assert.match(multiDayRange, /→/);
});

test('validateCampusEventInput enforces start/end chronology and facilitator requirements', () => {
  const invertedWindow = validateCampusEventInput({
    title: 'Robotics Symposium',
    category: 'Hackathon',
    departmentCode: 'ECE',
    hostingClub: 'SparkLab Robotics Club',
    venue: 'Auditorium',
    capacity: 100,
    startAt: '2026-12-20 14:00',
    endAt: '2026-12-20 12:00',
    status: 'Published',
    facilitators: [
      { id: 'f1', name: 'Dr. Vikram', role: 'Mentor', departmentCode: 'ECE' },
    ],
  });
  assert.equal(invertedWindow.valid, false);
  assert.match(invertedWindow.errors.endAt ?? '', /after the start/i);

  const publishNoFacilitator = validateCampusEventInput({
    title: 'Robotics Symposium',
    category: 'Hackathon',
    departmentCode: 'ECE',
    hostingClub: 'SparkLab Robotics Club',
    venue: 'Auditorium',
    capacity: 100,
    startAt: '2026-12-20 10:00',
    endAt: '2026-12-20 15:00',
    status: 'Published',
    facilitators: [],
  });
  assert.equal(publishNoFacilitator.valid, false);
  assert.ok(publishNoFacilitator.errors.facilitators);

  // Drafts can be saved even before assigning facilitators
  const draftOk = validateCampusEventInput({
    title: 'Early Draft Event',
    category: 'Workshop',
    departmentCode: 'CSM',
    hostingClub: 'AI Guild',
    venue: 'Innovation Hub',
    capacity: 60,
    startAt: '2026-12-25 09:00',
    endAt: '2026-12-25 12:00',
    status: 'Draft',
    facilitators: [],
  });
  assert.equal(draftOk.valid, true);
});

test('validateEventBannerFile and detectImageMagicMime enforce safe raster image uploads', () => {
  assert.equal(
    validateEventBannerFile({
      fileName: 'campus-banner.png',
      mimeType: 'image/png',
      sizeBytes: 120000,
    }).valid,
    true,
  );
  assert.equal(
    validateEventBannerFile({
      fileName: 'malicious.svg',
      mimeType: 'image/svg+xml',
      sizeBytes: 1024,
    }).valid,
    false,
  );
  assert.equal(
    validateEventBannerFile({
      fileName: 'huge.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 6 * 1024 * 1024,
    }).valid,
    false,
  );

  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(detectImageMagicMime(pngHeader), 'image/png');

  const spoofedPng = Buffer.from('<script>alert(1)</script>');
  assert.equal(detectImageMagicMime(spoofedPng), null);
});

