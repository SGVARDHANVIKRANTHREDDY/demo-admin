import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getUserRecordById, stripUserSecrets } from './auth';
import { getDb, resetDbHandleForTests } from './db';
import {
  applyProjectDecision,
  createProjectSubmissionOnServer,
  getPublicBuildXState,
  submitProjectRevisionOnServer,
  switchRolePreviewOnServer,
} from './server-store';
import {
  addTicketMessageOnServer,
  assignTicketOnServer,
  bulkAssignTicketsOnServer,
  closeTicketOnServer,
  createTicketOnServer,
  getTicketAttachmentWithPermissionCheck,
  getTicketDetailBundleForUser,
  listTicketsForUser,
  reopenTicketOnServer,
  resolveTicketOnServer,
  retryTicketEmailDeliveryOnServer,
  updateTicketPriorityOnServer,
  updateTicketStatusOnServer,
} from './tickets';
import { formatTicketNumber, validateCreateTicketInput } from './tickets-helpers';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'buildx-tickets-test-'));
process.env.BUILDX_DB_PATH = path.join(tempRoot, 'test-buildx.sqlite');
process.env.BUILDX_DATA_DIR = tempRoot;

test.before(() => {
  resetDbHandleForTests();
  getDb();
});

test.after(() => {
  resetDbHandleForTests();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

function getUser(id: string) {
  const row = getUserRecordById(id);
  assert.ok(row, `Expected user ${id} to exist`);
  return stripUserSecrets(row);
}

test('ticket validation and unique BX-TKT numbering work cleanly', async () => {
  assert.equal(formatTicketNumber(1), 'BX-TKT-000001');
  assert.equal(formatTicketNumber(124), 'BX-TKT-000124');

  const invalid = validateCreateTicketInput({
    title: 'Hi',
    description: 'short',
    ticketType: 'InvalidType',
    category: 'BadCat',
    priority: 'InvalidPrio',
    source: 'InvalidSrc',
    requesterName: '',
    requesterEmail: 'not-an-email',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.description);
  assert.ok(invalid.errors.ticketType);
  assert.ok(invalid.errors.category);
  assert.ok(invalid.errors.priority);
  assert.ok(invalid.errors.source);
  assert.ok(invalid.errors.requesterName);
  assert.ok(invalid.errors.requesterEmail);

  const superAdmin = getUser('usr-super-1');
  const t1 = await createTicketOnServer(
    {
      title: 'Phone ticket: Lab network outage in Block B',
      description: 'Student called about intermittent Wi-Fi drops while uploading capstone PDF.',
      ticketType: 'Student Support',
      category: 'Technical Problems',
      priority: 'High',
      source: 'Phone',
      requesterName: 'Charan',
      requesterEmail: 'charan10@student.buildx.edu',
      studentId: 'BX2023EE014',
      departmentCode: 'EEE',
    },
    superAdmin,
  );
  assert.equal(t1.ok, true);
  if (!t1.ok) return;

  const t2 = await createTicketOnServer(
    {
      title: 'Add team contributor to PR2',
      description: 'Need to register an additional student contributor for privacy testing.',
      ticketType: 'Team Request',
      category: 'Team Member Addition',
      priority: 'Normal',
      source: 'Team Request',
      requesterName: 'Darshan',
      requesterEmail: 'darshan11@student.buildx.edu',
      departmentCode: 'CSM',
      projectId: 'pr2',
      teamDetails: {
        requestType: 'Add Member',
        targetMemberName: 'Kiran',
      },
    },
    superAdmin,
  );
  assert.equal(t2.ok, true);
  if (!t2.ok) return;

  assert.notEqual(t1.ticket.ticketNumber, t2.ticket.ticketNumber);
  assert.match(t1.ticket.ticketNumber, /^BX-TKT-\d{6}$/);
  assert.equal(t1.ticket.source, 'Phone');
  assert.equal(t1.ticket.createdByName, 'Surya');
});

test('project submission creates one linked Project Review ticket, prevents duplicates, and revisions reuse the same ticket', async () => {
  const student = getUser('usr-stu-11'); // Charan
  const superAdmin = getUser('usr-super-1');

  const created = await createProjectSubmissionOnServer(
    {
      title: 'Autonomous Microgrid Load Balancer',
      category: 'IoT',
      departmentCode: 'EEE',
      abstract:
        'Automated microgrid load shedding and solar MPPT balancing across campus blocks.',
      documentName: 'Microgrid_Spec_v1.pdf',
    },
    student,
  );

  assert.ok(created.project.id);
  assert.equal(created.linkedTicket.ticketType, 'Project Review');
  assert.equal(created.linkedTicket.projectId, created.project.id);
  assert.equal(created.linkedTicket.source, 'Project Upload');
  assert.equal(created.linkedTicket.status, 'New');
  assert.equal(created.linkedTicket.assignedAdminId, undefined);

  // Attempting to create a duplicate Project Review ticket for the same project returns the existing one
  const dupAttempt = await createTicketOnServer(
    {
      title: 'Duplicate attempt for same project',
      description: 'Should not create a second Project Review ticket.',
      ticketType: 'Project Review',
      category: 'Project Submission',
      priority: 'Normal',
      source: 'Project Upload',
      requesterName: student.name,
      requesterEmail: student.email,
      projectId: created.project.id,
    },
    superAdmin,
  );
  assert.equal(dupAttempt.ok, true);
  if (dupAttempt.ok) {
    assert.equal(dupAttempt.duplicatePrevented, true);
    assert.equal(dupAttempt.ticket.id, created.linkedTicket.id);
  }

  // Request revision on project -> project status = Revision Required, ticket status = Waiting for Student (independent)
  const decision = await applyProjectDecision(
    created.project.id,
    'Revision Required',
    'Include harmonics THD test logs.',
    superAdmin,
  );
  assert.ok(decision);
  assert.equal(
    decision.state.projects.find((p) => p.id === created.project.id)?.status,
    'Revision Required',
  );
  assert.equal(decision.linkedTicket?.status, 'Waiting for Student');

  // Student submits revision -> updates SAME ticket without creating duplicate
  const rev = await submitProjectRevisionOnServer(
    created.project.id,
    {
      documentName: 'Microgrid_Spec_v2_THD.pdf',
      documentSummary: 'Added 48-hour harmonics THD logs.',
      revisionNote: 'Uploaded THD measurements requested by panel.',
    },
    student,
  );
  assert.ok(rev);
  assert.equal(rev.linkedTicket.id, created.linkedTicket.id);
  assert.equal(rev.linkedTicket.projectRevisionCount, 1);
  assert.equal(rev.linkedTicket.status, 'New');

  const allPrTickets = listTicketsForUser(superAdmin, {
    queue: 'project-reviews',
    query: created.project.code,
  });
  assert.equal(
    allPrTickets.tickets.filter((t) => t.projectId === created.project.id).length,
    1,
  );
});

test('Super Admin assignment, reassignment, unassigned filtering, and unauthorized rejection work', async () => {
  const superAdmin = getUser('usr-super-1');
  const ananya = getUser('usr-adm-1');
  const rakesh = getUser('usr-adm-3');
  const hod = getUser('usr-hod-eee');
  const student = getUser('usr-stu-16');

  const unassignedBefore = listTicketsForUser(superAdmin, { queue: 'unassigned' });
  assert.ok(unassignedBefore.tickets.length > 0);
  const target = unassignedBefore.tickets[0];

  // Unauthorized roles cannot assign
  const adminAssign = await assignTicketOnServer(target.id, ananya.id, ananya);
  assert.equal(adminAssign.ok, false);
  if (!adminAssign.ok) assert.equal(adminAssign.status, 403);

  const hodAssign = await assignTicketOnServer(target.id, ananya.id, hod);
  assert.equal(hodAssign.ok, false);
  if (!hodAssign.ok) assert.equal(hodAssign.status, 403);

  const stuAssign = await assignTicketOnServer(target.id, ananya.id, student);
  assert.equal(stuAssign.ok, false);
  if (!stuAssign.ok) assert.equal(stuAssign.status, 403);

  // Super Admin assigns then reassigns
  const assign1 = await assignTicketOnServer(target.id, ananya.id, superAdmin, 'Initial triage');
  assert.equal(assign1.ok, true);
  if (assign1.ok) {
    assert.equal(assign1.ticket.assignedAdminId, ananya.id);
    assert.equal(assign1.ticket.status, 'Assigned');
  }

  const assign2 = await assignTicketOnServer(
    target.id,
    rakesh.id,
    superAdmin,
    'Routing to Core Engg Admin',
  );
  assert.equal(assign2.ok, true);
  if (assign2.ok) {
    assert.equal(assign2.ticket.assignedAdminId, rakesh.id);
  }

  const detail = getTicketDetailBundleForUser(target.id, superAdmin);
  assert.equal(detail.status, 200);
  if (detail.status === 200) {
    assert.equal(detail.bundle.assignmentHistory.length, 2);
    assert.equal(detail.bundle.assignmentHistory[0].newAssigneeName, 'Rakesh');
    assert.equal(detail.bundle.assignmentHistory[0].previousAssigneeName, 'Ananya');
  }

  // Bulk assign remaining unassigned tickets if present
  const remainingUnassigned = listTicketsForUser(superAdmin, { queue: 'unassigned' }).tickets;
  if (remainingUnassigned.length > 0) {
    const bulkRes = await bulkAssignTicketsOnServer(
      [remainingUnassigned[0].id],
      ananya.id,
      superAdmin,
    );
    assert.equal(bulkRes.ok, true);
  }
});

test('role-based permissions, read-only closed tickets, HOD department scoping, student isolation, and activeRolePreview non-bypass work', async () => {
  const superAdmin = getUser('usr-super-1');
  const ananya = getUser('usr-adm-1'); // Admin
  const meera = getUser('usr-adm-2'); // Admin who closed tkt-sup-4 (Vishnu)
  const hodEee = getUser('usr-hod-eee'); // EEE HOD
  const principal = getUser('usr-pri-1');
  const samarth = getUser('usr-stu-16'); // Samarth (tkt-sup-1)
  const karthikeya = getUser('usr-stu-1'); // Karthikeya (tkt-sup-2 with internal note)

  // Even if activeRolePreview is set to 'super_admin', an Admin or Student MUST NOT gain Super Admin permissions!
  await switchRolePreviewOnServer('super_admin');

  // 1. Admin (Ananya) can view Meera's closed ticket tkt-sup-4, but CANNOT edit, reply, note, or reopen it!
  const closedDetailForAnanya = getTicketDetailBundleForUser('tkt-sup-4', ananya);
  assert.equal(closedDetailForAnanya.status, 200);
  if (closedDetailForAnanya.status === 200) {
    assert.equal(closedDetailForAnanya.bundle.permissions.isReadOnlyClosedByOtherAdmin, true);
    assert.equal(closedDetailForAnanya.bundle.permissions.canEdit, false);
    assert.equal(closedDetailForAnanya.bundle.permissions.canReopen, false);
  }
  const ananyaEditClosed = await updateTicketPriorityOnServer('tkt-sup-4', 'Urgent', ananya);
  assert.equal(ananyaEditClosed.ok, false);
  if (!ananyaEditClosed.ok) assert.equal(ananyaEditClosed.status, 403);

  const ananyaReopenOther = await reopenTicketOnServer(
    'tkt-sup-4',
    { reopeningReason: 'Trying to reopen another admin ticket' },
    ananya,
  );
  assert.equal(ananyaReopenOther.ok, false);
  if (!ananyaReopenOther.ok) assert.equal(ananyaReopenOther.status, 403);

  // Meera (who closed tkt-sup-4) or Super Admin can still view it cleanly
  const closedDetailForMeera = getTicketDetailBundleForUser('tkt-sup-4', meera);
  assert.equal(closedDetailForMeera.status, 200);

  // 2. HOD department scoping: EEE HOD sees EEE Project Review tickets, NOT CSM Project Review tickets or Student Support tickets
  const hodTickets = listTicketsForUser(hodEee, { queue: 'all' }).tickets;
  assert.ok(hodTickets.length > 0);
  assert.ok(
    hodTickets.every(
      (t) => t.ticketType === 'Project Review' && t.departmentCode === 'EEE',
    ),
  );
  const csmTicket = getTicketDetailBundleForUser('tkt-proj-pr2', hodEee);
  assert.equal(csmTicket.status, 403);
  const supTicketForHod = getTicketDetailBundleForUser('tkt-sup-2', hodEee);
  assert.equal(supTicketForHod.status, 403);

  // 3. Principal sees Project Review tickets institutionally, NOT general Student Support tickets
  const priSupport = getTicketDetailBundleForUser('tkt-sup-2', principal);
  assert.equal(priSupport.status, 403);
  const priProj = getTicketDetailBundleForUser('tkt-proj-pr2', principal);
  assert.equal(priProj.status, 200);

  // 4. Student isolation & internal note redaction:
  // Samarth cannot view Karthikeya's ticket tkt-sup-2
  const samarthReadingKarthikeya = getTicketDetailBundleForUser('tkt-sup-2', samarth);
  assert.equal(samarthReadingKarthikeya.status, 403);

  // Karthikeya CAN view tkt-sup-2, and MUST NEVER see the private internal note!
  const karthikeyaView = getTicketDetailBundleForUser('tkt-sup-2', karthikeya);
  assert.equal(karthikeyaView.status, 200);
  if (karthikeyaView.status === 200) {
    assert.ok(karthikeyaView.bundle.messages.length >= 1);
    assert.ok(
      karthikeyaView.bundle.messages.every((m) => m.visibility === 'public'),
    );
    assert.equal(
      karthikeyaView.bundle.messages.some((m) => m.body.includes('Internal check')),
      false,
    );
    assert.equal(karthikeyaView.bundle.assignmentHistory.length, 0);
    assert.equal(karthikeyaView.bundle.emailDeliveries.length, 0);
  }

  // Student state scoping never exposes other students' records
  const studentState = await getPublicBuildXState(samarth);
  assert.equal(studentState.auditLogs.length, 0);
  assert.equal(studentState.emailLogs.length, 0);
  assert.ok(studentState.students.length <= 1);

  // Super Admin has full access including internal notes
  const superView = getTicketDetailBundleForUser('tkt-sup-2', superAdmin);
  assert.equal(superView.status, 200);
  if (superView.status === 200) {
    assert.ok(
      superView.bundle.messages.some((m) => m.visibility === 'internal'),
    );
  }
});

test('workflow transitions, mandatory close/reopen reasons, history preservation, and email resilience work', async () => {
  const superAdmin = getUser('usr-super-1');
  const rakesh = getUser('usr-adm-3');
  const charan = getUser('usr-stu-11');

  const created = await createTicketOnServer(
    {
      title: 'EEE Sensor Calibration File Error',
      description: 'Calibration CSV fails checksum validation on portal upload.',
      ticketType: 'Student Support',
      category: 'File Upload Errors',
      priority: 'Normal',
      source: 'Student Portal',
      requesterName: charan.name,
      requesterEmail: charan.email,
      studentId: charan.studentId,
      departmentCode: 'EEE',
      assignedAdminId: rakesh.id,
    },
    superAdmin,
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const tid = created.ticket.id;

  // Rakesh requests more info -> status becomes Waiting for Student
  const reqInfo = await addTicketMessageOnServer(
    tid,
    {
      body: 'Please attach the raw CSV header line.',
      visibility: 'public',
      requestMoreInfo: true,
    },
    rakesh,
  );
  assert.equal(reqInfo.ok, true);
  if (reqInfo.ok) {
    assert.equal(reqInfo.ticket.status, 'Waiting for Student');
  }

  // Simulate an email delivery failure on a reply -> ticket update & message MUST still persist!
  const beforeCount = listTicketsForUser(superAdmin, { queue: 'all' }).visibleTotal;
  const replyWithEmailFail = await addTicketMessageOnServer(
    tid,
    {
      body: 'Uploaded header line in UTF-8.',
      visibility: 'public',
      simulateEmailFailure: true,
    },
    charan,
  );
  assert.equal(replyWithEmailFail.ok, true);
  if (replyWithEmailFail.ok) {
    assert.equal(replyWithEmailFail.ticket.status, 'In Progress');
    assert.equal(replyWithEmailFail.emailDelivery?.status, 'failed');
  }
  const afterCount = listTicketsForUser(superAdmin, { queue: 'all' }).visibleTotal;
  // Notifications/emails must NEVER create duplicate tickets
  assert.equal(afterCount, beforeCount);

  // Retry failed email delivery
  if (replyWithEmailFail.ok && replyWithEmailFail.emailDelivery) {
    const retry = await retryTicketEmailDeliveryOnServer(
      tid,
      replyWithEmailFail.emailDelivery.id,
      rakesh,
    );
    assert.equal(retry.ok, true);
    if (retry.ok) {
      assert.notEqual(retry.delivery.status, 'failed');
      assert.equal(retry.delivery.retryCount, 1);
    }
  }

  // Resolve ticket
  const resolved = await resolveTicketOnServer(
    tid,
    { resolutionType: 'Fixed', resolutionReason: 'Accepted UTF-8 BOM CSV header.' },
    rakesh,
  );
  assert.equal(resolved.ok, true);
  if (resolved.ok) assert.equal(resolved.ticket.status, 'Resolved');

  // Close without reason MUST fail
  const badClose = await closeTicketOnServer(
    tid,
    { resolutionReason: '   ' },
    rakesh,
  );
  assert.equal(badClose.ok, false);
  if (!badClose.ok) assert.equal(badClose.status, 400);

  // Close with mandatory reason succeeds
  const goodClose = await closeTicketOnServer(
    tid,
    {
      resolutionType: 'Fixed',
      resolutionReason: 'Verified upload succeeded after BOM strip.',
    },
    rakesh,
  );
  assert.equal(goodClose.ok, true);
  if (goodClose.ok) {
    assert.equal(goodClose.ticket.status, 'Closed');
    assert.equal(goodClose.ticket.closedByName, 'Rakesh');
  }

  // Reopen without reason MUST fail
  const badReopen = await reopenTicketOnServer(
    tid,
    { reopeningReason: '' },
    charan,
  );
  assert.equal(badReopen.ok, false);
  if (!badReopen.ok) assert.equal(badReopen.status, 400);

  // Reopen with mandatory reason succeeds AND preserves original closure reason & timestamp!
  const goodReopen = await reopenTicketOnServer(
    tid,
    { reopeningReason: 'Second dataset still triggers checksum warning.' },
    charan,
  );
  assert.equal(goodReopen.ok, true);
  if (goodReopen.ok) {
    assert.equal(goodReopen.ticket.status, 'Reopened');
    assert.equal(
      goodReopen.ticket.resolutionReason,
      'Verified upload succeeded after BOM strip.',
    );
    assert.equal(goodReopen.ticket.closedByName, 'Rakesh');
    assert.ok(goodReopen.ticket.closedAt);
    assert.equal(
      goodReopen.ticket.reopeningReason,
      'Second dataset still triggers checksum warning.',
    );
  }

  // Status update via PATCH cannot bypass mandatory close reason
  const bypassClose = await updateTicketStatusOnServer(tid, 'Closed', rakesh, '');
  assert.equal(bypassClose.ok, false);

  // Attachment permission check rejects non-existent attachment cleanly
  const attCheck = getTicketAttachmentWithPermissionCheck('att-nonexistent-123', charan);
  assert.equal(attCheck.ok, false);
});

