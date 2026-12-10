import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb, resetDbHandleForTests } from './db';
import {
  partitionOrganizationPeople,
  validateOrganizationInput,
  validateOrganizationMemberInput,
} from './organizations-helpers';
import {
  activateOrganizationLeadAccount,
  addOrSubmitOrganizationMember,
  createOrganizationRecord,
  createOrSubmitDomain,
  getOrganizationBundle,
  inspectOrganizationInvitationToken,
  listOrganizations,
  removeOrSubmitOrganizationMember,
  reviewOrganizationSubmission,
  sendOfficialOrganizationEmails,
  sendOrganizationLeadInvitation,
} from './organizations';
import type { OrganizationMember, UserAccount } from '@/types/buildx';

function createTempDbPath(label: string): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `buildx-orgs-${label}-`));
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

const STUDENT_USER: UserAccount = {
  id: 'usr-stu-1',
  name: 'Karthikeya',
  email: 'karthikeya0@student.buildx.edu',
  role: 'student',
  departmentCode: 'IT',
  studentId: 'BX2025IT000',
  phone: '+91 98102 44100',
  active: true,
  createdAt: '2026-08-01',
};

const GDG_LEAD_USER: UserAccount = {
  id: 'usr-orglead-gdg',
  name: 'Rohan Kulkarni (GDG Main Lead)',
  email: 'gdglead@buildx.edu',
  role: 'organization_lead',
  organizationId: 'org-gdg',
  organizationName: 'Google Developer Groups',
  departmentCode: 'CSE',
  active: true,
  createdAt: '2026-08-01',
};

test('partitionOrganizationPeople splits Main Lead, Co-Lead, Domain Leads, and Executive Members cleanly', () => {
  const members: OrganizationMember[] = [
    {
      id: 'm1',
      organizationId: 'org-1',
      name: 'Zoya',
      email: 'zoya@student.buildx.edu',
      phone: '+91 98450 00001',
      hierarchyTier: 'Executive',
      leadershipRole: 'Executive Member',
      roleTitle: 'AI/ML Executive',
      designation: 'AI/ML Executive',
      departmentCode: 'CSM',
      joinedDate: '2026-08-10',
      status: 'Active',
      approvalStatus: 'Approved',
    },
    {
      id: 'm2',
      organizationId: 'org-1',
      name: 'Aarav',
      email: 'aarav@student.buildx.edu',
      phone: '+91 98450 00002',
      hierarchyTier: 'Core Member',
      leadershipRole: 'Domain Lead',
      roleTitle: 'Technical Lead',
      designation: 'Domain Lead',
      departmentCode: 'CSE',
      joinedDate: '2026-08-10',
      status: 'Active',
      approvalStatus: 'Approved',
    },
    {
      id: 'm3',
      organizationId: 'org-1',
      name: 'Meera',
      email: 'meera@student.buildx.edu',
      phone: '+91 98450 00003',
      hierarchyTier: 'President',
      leadershipRole: 'Main Lead',
      roleTitle: 'Chapter Main Lead',
      departmentCode: 'CSE',
      joinedDate: '2026-08-10',
      status: 'Active',
      approvalStatus: 'Approved',
    },
    {
      id: 'm4',
      organizationId: 'org-1',
      name: 'Kiran',
      email: 'kiran@student.buildx.edu',
      phone: '+91 98450 00004',
      hierarchyTier: 'Vice President',
      leadershipRole: 'Co-Lead',
      roleTitle: 'Co-Lead Operations',
      departmentCode: 'IT',
      joinedDate: '2026-08-10',
      status: 'Active',
      approvalStatus: 'Approved',
    },
  ];

  const partitioned = partitionOrganizationPeople(members);
  assert.equal(partitioned.mainLead?.name, 'Meera');
  assert.equal(partitioned.coLead?.name, 'Kiran');
  assert.equal(partitioned.domainLeads.length, 1);
  assert.equal(partitioned.leads.length, 3);
  assert.equal(partitioned.executives.length, 1);
  assert.equal(partitioned.executives[0]?.name, 'Zoya');
});

test('organization and member validators check fields, LinkedIn URL, and phone format', () => {
  const badOrg = validateOrganizationInput({
    name: 'A',
    code: '!',
    description: 'short',
    category: '',
    contactEmail: 'not-email',
    contactPhone: '',
    foundedYear: 1800,
  });
  assert.equal(badOrg.valid, false);
  assert.ok(badOrg.errors.name);
  assert.ok(badOrg.errors.code);

  const badMember = validateOrganizationMemberInput({
    name: 'Ravi',
    email: 'ravi@student.buildx.edu',
    phone: '123',
    leadershipRole: 'Domain Lead',
    designation: 'AI Lead',
    departmentCode: 'CSE',
    linkedinUrl: 'https://example.com/not-linkedin',
  });
  assert.equal(badMember.valid, false);
  assert.ok(badMember.errors.phone);
  assert.ok(badMember.errors.linkedinUrl);

  const goodMember = validateOrganizationMemberInput({
    name: 'Ravi Teja',
    email: 'ravi@student.buildx.edu',
    leadershipRole: 'Executive Member',
    designation: 'Cloud Computing Executive',
    departmentCode: 'CSM',
    academicYear: 3,
    linkedinUrl: 'https://linkedin.com/in/raviteja',
  });
  assert.equal(goodMember.valid, true);
});

test('Organizations v2 lifecycle: domains, approvals, invitations, activation, cross-org isolation & official emails', async () => {
  const { dir, dbPath } = createTempDbPath('v2-full');
  const prevDb = process.env.BUILDX_DB_PATH;
  const prevDir = process.env.BUILDX_DATA_DIR;
  process.env.BUILDX_DB_PATH = dbPath;
  process.env.BUILDX_DATA_DIR = dir;
  resetDbHandleForTests();

  try {
    const orgs = listOrganizations(SUPER_ADMIN);
    assert.ok(orgs.some((o) => o.id === 'org-gdg'));
    assert.ok(orgs.some((o) => o.id === 'org-mlsc'));

    // Cross-organization isolation for Organization Lead
    const scopedList = listOrganizations(GDG_LEAD_USER);
    assert.equal(scopedList.length, 1);
    assert.equal(scopedList[0]?.id, 'org-gdg');
    assert.equal(getOrganizationBundle('org-mlsc', GDG_LEAD_USER), null);

    // GDG bundle exposes Domains + Leads + Executives (no Students)
    const gdgBundle = getOrganizationBundle('org-gdg', SUPER_ADMIN);
    assert.ok(gdgBundle);
    assert.ok(gdgBundle.domains.length >= 4);
    assert.ok(gdgBundle.executives.length >= 1);

    // Super Admin creates new Org & assigns Main Lead
    const created = await createOrganizationRecord(
      {
        name: 'BuildX Robotics & Drone Lab',
        code: 'RDL',
        tagline: 'Autonomous aerial vehicles & ROS2 embedded robotics.',
        description: 'Student chapter focused on autonomous quadcopters and campus rover prototyping.',
        category: 'Robotics & Hardware',
        departmentScope: 'ECE, EEE & MECH',
        facultyAdvisor: 'Dr. Vikram',
        contactEmail: 'robotics@buildx.edu',
        contactPhone: '+91 98450 22299',
        location: 'Robotics Bay',
        foundedYear: 2026,
      },
      SUPER_ADMIN,
    );

    // Student cannot create organization
    await assert.rejects(
      () =>
        createOrganizationRecord(
          {
            name: 'Unauthorized Club',
            code: 'UNC',
            description: 'Should be rejected for non-Super-Admin.',
            category: 'Other',
            contactEmail: 'unauth@buildx.edu',
            contactPhone: '+91 99999 11111',
          },
          STUDENT_USER,
        ),
      /Super Admin/i,
    );

    const domRes = await createOrSubmitDomain(
      created.id,
      { name: 'Autonomous Flight', description: 'Drone autonomy & PX4 flight stacks.' },
      SUPER_ADMIN,
    );
    assert.ok(domRes.domain);

    const leadRes = await addOrSubmitOrganizationMember(
      created.id,
      {
        name: 'Pranav',
        email: 'pranav.rdl@buildx.edu',
        phone: '+91 98102 44114',
        leadershipRole: 'Main Lead',
        designation: 'Main Lead',
        studentId: 'BX2026EC014',
        departmentCode: 'ECE',
        academicYear: 3,
      },
      SUPER_ADMIN,
    );
    assert.ok(leadRes.member);
    assert.equal(leadRes.member.approvalStatus, 'Approved');

    // Invitation + Secure Self-Password Activation
    const invRes = await sendOrganizationLeadInvitation(
      created.id,
      leadRes.member.id,
      'https://buildx.example.edu',
      SUPER_ADMIN,
    );
    const token = invRes.activationUrl.split('/').pop()!;
    const dbTokenRow = getDb()
      .prepare('SELECT token_hash FROM organization_invitations WHERE id = ?')
      .get(invRes.invitation.id) as { token_hash: string };
    assert.notEqual(dbTokenRow.token_hash, token);

    const preview = inspectOrganizationInvitationToken(token);
    assert.equal(preview.valid, true);
    const activated = await activateOrganizationLeadAccount({
      token,
      password: 'StrongLeadPassword#2026',
    });
    assert.equal(activated.user.role, 'organization_lead');
    assert.equal(activated.user.organizationId, created.id);

    // Org Lead proposes a new Domain & new Executive Member -> creates Pending Approval without altering official approved list
    const subDom = await createOrSubmitDomain(
      created.id,
      { name: 'Embedded Vision', description: 'Edge vision & TensorRT.' },
      activated.user,
    );
    assert.ok(subDom.submission);
    assert.equal(subDom.submission.status, 'Pending Approval');

    // Org Lead cannot self-approve!
    await assert.rejects(
      () =>
        reviewOrganizationSubmission(
          { submissionId: subDom.submission!.id, decision: 'Approved' },
          activated.user,
        ),
      /Super Admin/i,
    );

    // Even if actor happens to match submittedById as Super Admin, self-approval is blocked
    await assert.rejects(
      () =>
        reviewOrganizationSubmission(
          {
            submissionId: subDom.submission!.id,
            decision: 'Approved',
          },
          { ...SUPER_ADMIN, id: activated.user.id },
        ),
      /Self-approval/i,
    );

    // Super Admin approves -> domain officially becomes active
    const reviewed = await reviewOrganizationSubmission(
      { submissionId: subDom.submission.id, decision: 'Approved' },
      SUPER_ADMIN,
    );
    assert.equal(reviewed.status, 'Approved');
    const updatedBundle = getOrganizationBundle(created.id, SUPER_ADMIN);
    assert.ok(updatedBundle?.domains.some((d) => d.name === 'Embedded Vision'));

    // Official email rejects unapproved member unless explicitly overridden
    const pendingExec = await addOrSubmitOrganizationMember(
      created.id,
      {
        name: 'Pending Exec',
        email: 'pending.exec@buildx.edu',
        leadershipRole: 'Executive Member',
        designation: 'Design Executive',
        domainId: updatedBundle!.domains[0]!.id,
        departmentCode: 'CSE',
        academicYear: 2,
      },
      activated.user,
    );
    assert.equal(pendingExec.member?.approvalStatus, 'Pending Approval');

    await assert.rejects(
      () =>
        sendOfficialOrganizationEmails(
          created.id,
          {
            targetGroup: 'executives_all',
            subject: 'Official Notice',
            body: 'Hello {{name}}',
          },
          SUPER_ADMIN,
        ),
      /Pending\/Rejected approval/i,
    );

    // Approved lead receives official communication cleanly
    const emailRes = await sendOfficialOrganizationEmails(
      created.id,
      {
        targetGroup: 'main_lead',
        subject: 'Official Appointment — {{organization}}',
        body: 'Congratulations {{name}} on your role as {{designation}} at {{organization}}.',
      },
      SUPER_ADMIN,
    );
    assert.equal(emailRes.totalRecipients, 1);

    // Clean removal by Super Admin
    const removed = await removeOrSubmitOrganizationMember(
      created.id,
      leadRes.member.id,
      SUPER_ADMIN,
    );
    assert.equal(removed.removed, true);
  } finally {
    resetDbHandleForTests();
    if (prevDb === undefined) delete process.env.BUILDX_DB_PATH;
    else process.env.BUILDX_DB_PATH = prevDb;
    if (prevDir === undefined) delete process.env.BUILDX_DATA_DIR;
    else process.env.BUILDX_DATA_DIR = prevDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
