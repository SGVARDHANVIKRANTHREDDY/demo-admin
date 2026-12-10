import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetDbHandleForTests } from './db';
import {
  partitionOrganizationPeople,
  sortMembersByHierarchy,
  validateOrganizationInput,
  validateOrganizationMemberInput,
} from './organizations-helpers';
import {
  addOrganizationMemberRecord,
  createOrganizationRecord,
  getOrganizationBundle,
  listOrganizationsForUser,
  removeOrganizationMemberRecord,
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
  createdAt: '2026-11-28',
};

test('sortMembersByHierarchy and partitionOrganizationPeople follow strict hierarchy order', () => {
  const sample: OrganizationMember[] = [
    {
      id: 'm-1',
      organizationId: 'org-1',
      name: 'Zoya',
      email: 'zoya@student.buildx.edu',
      phone: '+91 98102 40001',
      hierarchyTier: 'Member',
      roleTitle: 'Student Member',
      departmentCode: 'CSE',
      joinedDate: '2026-09-01',
      status: 'Active',
    },
    {
      id: 'm-2',
      organizationId: 'org-1',
      name: 'Arjun',
      email: 'arjun@student.buildx.edu',
      phone: '+91 98102 40002',
      hierarchyTier: 'Executive',
      roleTitle: 'Events Executive',
      departmentCode: 'IT',
      joinedDate: '2026-08-20',
      status: 'Active',
    },
    {
      id: 'm-3',
      organizationId: 'org-1',
      name: 'Bhavana',
      email: 'bhavana@student.buildx.edu',
      phone: '+91 98102 40003',
      hierarchyTier: 'Core Member',
      roleTitle: 'Cloud Lead',
      departmentCode: 'CSM',
      joinedDate: '2026-08-18',
      status: 'Active',
    },
    {
      id: 'm-4',
      organizationId: 'org-1',
      name: 'Karthik',
      email: 'karthik@student.buildx.edu',
      phone: '+91 98102 40004',
      hierarchyTier: 'President',
      roleTitle: 'Club President',
      departmentCode: 'CSE',
      joinedDate: '2026-08-10',
      status: 'Active',
    },
    {
      id: 'm-5',
      organizationId: 'org-1',
      name: 'Divya',
      email: 'divya@student.buildx.edu',
      phone: '+91 98102 40005',
      hierarchyTier: 'Vice President',
      roleTitle: 'Club Vice President',
      departmentCode: 'ECE',
      joinedDate: '2026-08-12',
      status: 'Active',
    },
  ];

  const sorted = sortMembersByHierarchy(sample);
  assert.deepEqual(
    sorted.map((m) => m.hierarchyTier),
    ['President', 'Vice President', 'Core Member', 'Executive', 'Member'],
  );

  const partitioned = partitionOrganizationPeople(sample);
  assert.equal(partitioned.leads.length, 4);
  assert.equal(partitioned.students.length, 1);
  assert.deepEqual(
    partitioned.groupedLeads.map((g) => g.tier),
    ['President', 'Vice President', 'Core Member', 'Executive'],
  );
  assert.equal(partitioned.students[0]?.name, 'Zoya');
});

test('organization and member validators enforce mandatory fields and phone numbers', () => {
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
  assert.ok(badOrg.errors.description);
  assert.ok(badOrg.errors.category);
  assert.ok(badOrg.errors.contactEmail);
  assert.ok(badOrg.errors.contactPhone);
  assert.ok(badOrg.errors.foundedYear);

  const badMember = validateOrganizationMemberInput({
    name: 'Ravi',
    email: 'ravi@student.buildx.edu',
    phone: '123',
    hierarchyTier: 'Core Member',
    roleTitle: 'Lead',
    departmentCode: 'CSE',
  });
  assert.equal(badMember.valid, false);
  assert.ok(badMember.errors.phone);

  const goodMember = validateOrganizationMemberInput({
    name: 'Ravi Teja',
    email: 'ravi@student.buildx.edu',
    phone: '+91 98450 98765',
    hierarchyTier: 'Core Member',
    roleTitle: 'AI Core Lead',
    departmentCode: 'CSM',
    academicYear: 3,
  });
  assert.equal(goodMember.valid, true);
});

test('SQLite organizations seeding, creation, hierarchy members, and events work end-to-end', async () => {
  const { dir, dbPath } = createTempDbPath('crud');
  const prevDb = process.env.BUILDX_DB_PATH;
  const prevDir = process.env.BUILDX_DATA_DIR;
  process.env.BUILDX_DB_PATH = dbPath;
  process.env.BUILDX_DATA_DIR = dir;
  resetDbHandleForTests();

  try {
    const orgs = listOrganizationsForUser(SUPER_ADMIN);
    const names = orgs.map((o) => o.name);
    assert.ok(names.includes('Google Developer Groups'));
    assert.ok(names.includes('Microsoft Learn Student Club'));
    assert.ok(names.includes('AWS Cloud Club'));
    assert.ok(names.includes('GeeksforGeeks Campus Club'));
    assert.ok(names.includes('GitHub Campus Experts Club'));

    const gdg = orgs.find((o) => o.name === 'Google Developer Groups');
    assert.ok(gdg);
    const gdgBundle = getOrganizationBundle(gdg.id, SUPER_ADMIN);
    assert.ok(gdgBundle);
    assert.ok(gdgBundle.leads.length >= 6);
    assert.ok(gdgBundle.students.length >= 4);
    assert.ok(gdgBundle.events.length >= 2);
    assert.equal(gdgBundle.leads[0]?.hierarchyTier, 'President');
    assert.equal(gdgBundle.leads[1]?.hierarchyTier, 'Vice President');

    // Create a brand new organization with custom banner URL
    const created = await createOrganizationRecord(
      {
        name: 'BuildX Robotics & Drone Lab',
        code: 'RDL',
        tagline: 'Autonomous aerial vehicles & ROS2 embedded robotics.',
        description:
          'Student engineering chapter focused on autonomous quadcopters, computer vision navigation, and campus rover prototyping.',
        category: 'Robotics & Hardware',
        departmentScope: 'ECE, EEE & MECH',
        facultyAdvisor: 'Dr. Vikram',
        contactEmail: 'robotics@buildx.edu',
        contactPhone: '+91 98450 22299',
        location: 'Maxwell Wing, Robotics Bay',
        foundedYear: 2026,
        bannerUrl: '/api/organizations/banner?id=med-test-banner',
        bannerFileName: 'robotics_banner.png',
        status: 'Recruiting',
      },
      SUPER_ADMIN,
    );
    assert.equal(created.code, 'RDL');
    assert.equal(created.bannerUrl, '/api/organizations/banner?id=med-test-banner');

    // Add a lead & verify student cannot create organizations
    await assert.rejects(
      () =>
        createOrganizationRecord(
          {
            name: 'Unauthorized Club',
            code: 'UNC',
            description: 'Should be rejected for student role.',
            category: 'Other',
            contactEmail: 'unauth@buildx.edu',
            contactPhone: '+91 99999 11111',
          },
          STUDENT_USER,
        ),
      /Super Admins and Admins/i,
    );

    const addedPresident = await addOrganizationMemberRecord(
      created.id,
      {
        name: 'Pranav',
        email: 'pranav2@student.buildx.edu',
        phone: '+91 98102 44114',
        hierarchyTier: 'President',
        roleTitle: 'Robotics Lead & President',
        studentId: 'BX2026EC014',
        departmentCode: 'ECE',
        academicYear: 1,
      },
      SUPER_ADMIN,
    );
    assert.equal(addedPresident.hierarchyTier, 'President');
    assert.equal(addedPresident.phone, '+91 98102 44114');

    const bundleAfterAdd = getOrganizationBundle(created.id, SUPER_ADMIN);
    assert.equal(bundleAfterAdd?.leads.length, 1);

    const removed = await removeOrganizationMemberRecord(
      created.id,
      addedPresident.id,
      SUPER_ADMIN,
    );
    assert.equal(removed, true);
  } finally {
    resetDbHandleForTests();
    if (prevDb === undefined) delete process.env.BUILDX_DB_PATH;
    else process.env.BUILDX_DB_PATH = prevDb;
    if (prevDir === undefined) delete process.env.BUILDX_DATA_DIR;
    else process.env.BUILDX_DATA_DIR = prevDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
