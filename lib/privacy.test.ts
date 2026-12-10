import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetDbHandleForTests, getDb } from './db';
import {
  sanitizeEventRegistrationForViewer,
  sanitizeOrganizationBundleForViewer,
  sanitizePrincipalForViewer,
  sanitizeStudentForViewer,
} from './privacy';
import { getPublicBuildXState } from './server-store';
import { createTicketOnServer, getTicketDetailBundleForUser, listTicketsForUser } from './tickets';
import { getOrganizationBundle } from './organizations';
import { listEventRegistrations } from './events';
import type {
  EventRegistration,
  Principal,
  Student,
  UserAccount,
} from '@/types/buildx';

function createTempDbPath(label: string): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `buildx-privacy-${label}-`));
  return { dir, dbPath: path.join(dir, 'buildx.sqlite') };
}

const SUPER_ADMIN: UserAccount = {
  id: 'usr-super-1',
  name: 'Surya',
  email: 'surya@buildx.edu',
  role: 'super_admin',
  phone: '+91 98450 10001',
  active: true,
  createdAt: '2026-08-01',
};

const REGULAR_ADMIN: UserAccount = {
  id: 'usr-adm-1',
  name: 'Anjali Verma',
  email: 'admin@buildx.edu',
  role: 'admin',
  departmentScopes: ['CSE', 'ECE'],
  phone: '+91 98450 20001',
  active: true,
  createdAt: '2026-08-01',
};

const OTHER_ADMIN: UserAccount = {
  id: 'usr-adm-2',
  name: 'Karthik Rao',
  email: 'karthik.admin@buildx.edu',
  role: 'admin',
  departmentScopes: ['EEE'],
  phone: '+91 98450 20002',
  active: true,
  createdAt: '2026-08-01',
};

const ORG_LEAD: UserAccount = {
  id: 'usr-orglead-gdg',
  name: 'Rohan Kulkarni',
  email: 'gdglead@buildx.edu',
  role: 'organization_lead',
  organizationId: 'org-gdg',
  active: true,
  createdAt: '2026-08-01',
};

test('privacy sanitizers strip personal phone numbers for all non-Super-Admin viewers', () => {
  const stu: Student = {
    id: 'stu-1',
    name: 'Test Student',
    email: 'stu@buildx.edu',
    studentId: 'BX2026CS01',
    departmentCode: 'CSE',
    year: 3,
    status: 'Active',
    joinedDate: '2026-08-01',
    projectsCount: 1,
    phone: '+91 99887 76655',
  };
  const pri: Principal = {
    id: 'pri-1',
    name: 'Dr. Principal',
    email: 'pri@buildx.edu',
    institution: 'SVCE',
    phone: '+91 98765 43210',
    active: true,
    joinedDate: '2026-08-01',
  };
  const reg: EventRegistration = {
    id: 'reg-1',
    eventId: 'evt-1',
    registrationRef: 'BX-REG-1',
    studentRollNumber: '24CS01',
    studentName: 'Test Student',
    studentEmail: 'stu@buildx.edu',
    departmentCode: 'CSE',
    academicYear: 3,
    phone: '+91 99887 76655',
    status: 'Confirmed',
    attendanceStatus: 'Present',
    qrCheckInToken: 'tok-1',
    registeredAt: '2026-09-01',
    updatedAt: '2026-09-01',
  };

  assert.equal(sanitizeStudentForViewer(stu, SUPER_ADMIN).phone, '+91 99887 76655');
  assert.equal(sanitizeStudentForViewer(stu, REGULAR_ADMIN).phone, undefined);
  assert.equal(sanitizeStudentForViewer(stu, ORG_LEAD).phone, undefined);

  assert.equal(sanitizePrincipalForViewer(pri, SUPER_ADMIN).phone, '+91 98765 43210');
  assert.equal(sanitizePrincipalForViewer(pri, REGULAR_ADMIN).phone, undefined);

  assert.equal(sanitizeEventRegistrationForViewer(reg, SUPER_ADMIN).phone, '+91 99887 76655');
  assert.equal(sanitizeEventRegistrationForViewer(reg, REGULAR_ADMIN).phone, undefined);
  assert.equal(sanitizeEventRegistrationForViewer(reg, ORG_LEAD).phone, undefined);
});

test('server state, organization bundle, event registrations & support ticket contact access enforce strict phone privacy & logging', async () => {
  const { dir, dbPath } = createTempDbPath('enforced');
  const prevDb = process.env.BUILDX_DB_PATH;
  const prevDir = process.env.BUILDX_DATA_DIR;
  process.env.BUILDX_DB_PATH = dbPath;
  process.env.BUILDX_DATA_DIR = dir;
  resetDbHandleForTests();

  try {
    // 1. State envelope hides student & principal phone numbers for regular admin
    const adminState = await getPublicBuildXState(REGULAR_ADMIN);
    assert.ok(adminState.students.length > 0);
    assert.equal(adminState.students[0]?.phone, undefined);
    assert.equal(adminState.principals[0]?.phone, undefined);

    const superState = await getPublicBuildXState(SUPER_ADMIN);
    assert.ok(Boolean(superState.students[0]?.phone));

    // 2. Organization bundle hides contactPhone & member phones for non-Super-Admin
    const leadBundle = getOrganizationBundle('org-gdg', ORG_LEAD);
    assert.ok(leadBundle);
    assert.equal(leadBundle.organization.contactPhone, undefined);
    assert.ok(leadBundle.members.every((m) => m.phone === undefined));

    const superBundle = sanitizeOrganizationBundleForViewer(
      getOrganizationBundle('org-gdg', SUPER_ADMIN)!,
      SUPER_ADMIN,
    );
    assert.ok(Boolean(superBundle.organization.contactPhone));

    // 3. Event registrations hide student phone from Regular Admin
    const adminRegs = listEventRegistrations(undefined, REGULAR_ADMIN);
    assert.ok(adminRegs.length > 0);
    assert.ok(adminRegs.every((r) => r.phone === undefined));

    // 4. Support Ticket Exception: assigned Regular Admin can see student contactInfo ONLY on their assigned Student Support ticket AND access is logged
    const createdTicketRes = await createTicketOnServer(
      {
        title: 'Urgent Portal Login Problem',
        description: 'Cannot access project upload form from campus portal.',
        category: 'Login Problems',
        ticketType: 'Student Support',
        source: 'Student Portal',
        priority: 'High',
        requesterName: 'Ananya',
        requesterEmail: 'ananya@student.buildx.edu',
        requesterRole: 'Student',
        departmentCode: 'CSE',
        contactInfo: '+91 98765 11223',
        assignedAdminId: REGULAR_ADMIN.id,
      },
      SUPER_ADMIN,
    );
    assert.equal(createdTicketRes.ok, true);
    if (!createdTicketRes.ok) {
      throw new Error('Failed to create test support ticket');
    }
    const { ticket } = createdTicketRes;

    // Ticket list ALWAYS redacts contactInfo for Regular Admin
    const listForAdmin = listTicketsForUser(REGULAR_ADMIN);
    const listedTicket = listForAdmin.tickets.find((t) => t.id === ticket.id);
    assert.equal(listedTicket?.contactInfo, undefined);

    // Other unassigned Admin cannot view contactInfo (actually can't even open unassigned/other admin ticket)
    const otherDetail = getTicketDetailBundleForUser(ticket.id, OTHER_ADMIN);
    assert.equal(otherDetail.status, 403);

    // Assigned Regular Admin opens authorized Student Support ticket -> sees contactInfo & writes contact_access_logs row
    const assignedDetail = getTicketDetailBundleForUser(ticket.id, REGULAR_ADMIN);
    assert.equal(assignedDetail.status, 200);
    if (assignedDetail.status === 200) {
      assert.equal(assignedDetail.bundle.ticket.contactInfo, '+91 98765 11223');
    }

    const logRow = getDb()
      .prepare('SELECT * FROM contact_access_logs WHERE viewer_user_id = ? AND ticket_id = ?')
      .get(REGULAR_ADMIN.id, ticket.id) as { viewer_user_id?: string; context?: string } | undefined;
    assert.ok(logRow);
    assert.equal(logRow.viewer_user_id, REGULAR_ADMIN.id);
  } finally {
    resetDbHandleForTests();
    if (prevDb === undefined) delete process.env.BUILDX_DB_PATH;
    else process.env.BUILDX_DB_PATH = prevDb;
    if (prevDir === undefined) delete process.env.BUILDX_DATA_DIR;
    else process.env.BUILDX_DATA_DIR = prevDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
