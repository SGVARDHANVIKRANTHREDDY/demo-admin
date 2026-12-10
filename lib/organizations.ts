import crypto from 'node:crypto';
import { getDb, seedInitialOrganizations } from '@/lib/db';
import { listEventsForUser } from '@/lib/events';
import {
  partitionOrganizationPeople,
  validateOrganizationInput,
  validateOrganizationMemberInput,
} from '@/lib/organizations-helpers';
import { canManageOrganizations, canViewOrganizations } from '@/lib/permissions';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import { appendBuildXNotificationAndAudit, formatNowTimestamp } from '@/lib/server-store';
import type {
  OrganizationDetailBundle,
  OrganizationHierarchyTier,
  OrganizationMember,
  OrganizationRecord,
  OrganizationStatus,
  UserAccount,
} from '@/types/buildx';

interface OrganizationRow {
  id: string;
  code: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  department_scope: string;
  faculty_advisor: string;
  contact_email: string;
  contact_phone: string;
  location: string;
  founded_year: number;
  banner_url: string | null;
  banner_file_name: string | null;
  status: OrganizationStatus;
  created_by_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface OrganizationMemberRow {
  id: string;
  organization_id: string;
  name: string;
  email: string;
  phone: string;
  hierarchy_tier: OrganizationHierarchyTier;
  role_title: string;
  student_id: string | null;
  department_code: string;
  academic_year: number | null;
  bio: string | null;
  joined_date: string;
  status: 'Active' | 'Inactive';
}

function ensureOrganizationsSeeded() {
  const db = getDb();
  const orgsSeeded = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('organizations_seeded_v1') as { value_json: string } | undefined;
  if (!orgsSeeded) {
    seedInitialOrganizations(db, INITIAL_BUILDX_STATE);
    const stamp = formatNowTimestamp();
    db.prepare(
      'INSERT OR REPLACE INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run('organizations_seeded_v1', JSON.stringify({ seededAt: stamp }), stamp);
  }
  return db;
}

function mapMemberRow(row: OrganizationMemberRow): OrganizationMember {
  const yr = row.academic_year;
  const academicYear =
    yr && [1, 2, 3, 4].includes(yr) ? (yr as 1 | 2 | 3 | 4) : undefined;
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    hierarchyTier: row.hierarchy_tier,
    roleTitle: row.role_title,
    studentId: row.student_id ?? undefined,
    departmentCode: row.department_code,
    academicYear,
    bio: row.bio ?? undefined,
    joinedDate: row.joined_date,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
  };
}

function eventBelongsToOrganization(
  ev: { organizationId?: string; associationName?: string },
  org: { id: string; name: string; code: string },
): boolean {
  if (ev.organizationId && ev.organizationId === org.id) {
    return true;
  }
  const assoc = (ev.associationName ?? '').trim().toLowerCase();
  if (!assoc) return false;
  return assoc === org.name.trim().toLowerCase() || assoc === org.code.trim().toLowerCase();
}

function mapOrgRow(
  row: OrganizationRow,
  memberRows: OrganizationMemberRow[],
  visibleEvents: Array<{ id: string; organizationId?: string; associationName?: string }>,
): OrganizationRecord {
  const mappedMembers = memberRows.map(mapMemberRow);
  const { leads, students } = partitionOrganizationPeople(mappedMembers);
  const eventsCount = visibleEvents.filter((ev) =>
    eventBelongsToOrganization(ev, { id: row.id, name: row.name, code: row.code }),
  ).length;

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    category: row.category,
    departmentScope: row.department_scope,
    facultyAdvisor: row.faculty_advisor,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    location: row.location,
    foundedYear: row.founded_year,
    bannerUrl: row.banner_url ?? undefined,
    bannerFileName: row.banner_file_name ?? undefined,
    status: row.status,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    leadsCount: leads.length,
    studentsCount: students.length,
    membersCount: mappedMembers.length,
    eventsCount,
  };
}

export function listOrganizationsForUser(user: UserAccount): OrganizationRecord[] {
  if (!canViewOrganizations(user)) {
    throw new Error('Authentication required to view organizations.');
  }
  const db = ensureOrganizationsSeeded();
  const rows = db
    .prepare('SELECT * FROM organizations ORDER BY created_at DESC, name ASC')
    .all() as unknown as OrganizationRow[];
  const allMembers = db
    .prepare('SELECT * FROM organization_members')
    .all() as unknown as OrganizationMemberRow[];
  const membersByOrg = new Map<string, OrganizationMemberRow[]>();
  for (const m of allMembers) {
    const arr = membersByOrg.get(m.organization_id) ?? [];
    arr.push(m);
    membersByOrg.set(m.organization_id, arr);
  }
  const visibleEvents = listEventsForUser(user);

  return rows.map((row) =>
    mapOrgRow(row, membersByOrg.get(row.id) ?? [], visibleEvents),
  );
}

export function getOrganizationsCount(): number {
  const db = ensureOrganizationsSeeded();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM organizations').get() as {
    cnt: number;
  };
  return Number(row?.cnt ?? 0);
}

export function getOrganizationBundle(
  orgId: string,
  user: UserAccount,
): OrganizationDetailBundle | null {
  if (!canViewOrganizations(user)) {
    throw new Error('Authentication required to view organization details.');
  }
  const db = ensureOrganizationsSeeded();
  const row = db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .get(orgId) as unknown as OrganizationRow | undefined;
  if (!row) return null;

  const memberRows = db
    .prepare('SELECT * FROM organization_members WHERE organization_id = ?')
    .all(orgId) as unknown as OrganizationMemberRow[];

  const visibleEvents = listEventsForUser(user);
  const organization = mapOrgRow(row, memberRows, visibleEvents);
  const { orderedAll, leads, students } = partitionOrganizationPeople(
    memberRows.map(mapMemberRow),
  );
  const orgEvents = visibleEvents.filter((ev) =>
    eventBelongsToOrganization(ev, {
      id: organization.id,
      name: organization.name,
      code: organization.code,
    }),
  );

  return {
    organization,
    members: orderedAll,
    leads,
    students,
    events: orgEvents,
  };
}

export interface CreateOrganizationPayload {
  name: string;
  code: string;
  tagline?: string;
  description: string;
  category: string;
  departmentScope?: string;
  facultyAdvisor?: string;
  contactEmail: string;
  contactPhone: string;
  location?: string;
  foundedYear?: number;
  bannerUrl?: string;
  bannerFileName?: string;
  status?: OrganizationStatus;
}

export async function createOrganizationRecord(
  input: CreateOrganizationPayload,
  actor: UserAccount,
): Promise<OrganizationRecord> {
  if (!canManageOrganizations(actor)) {
    throw new Error('Only Super Admins and Admins can create organizations.');
  }

  const check = validateOrganizationInput(input);
  if (!check.valid) {
    const firstMsg = Object.values(check.errors)[0] ?? 'Invalid organization details.';
    throw new Error(firstMsg);
  }

  const db = ensureOrganizationsSeeded();
  const dup = db
    .prepare('SELECT id FROM organizations WHERE lower(name) = lower(?)')
    .get(input.name.trim()) as { id: string } | undefined;
  if (dup) {
    throw new Error(`An organization named "${input.name.trim()}" already exists.`);
  }

  const id = `org-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const stamp = formatNowTimestamp();
  const code = input.code.trim().toUpperCase();
  const status: OrganizationStatus =
    input.status === 'Inactive' || input.status === 'Recruiting'
      ? input.status
      : 'Active';

  db.prepare(
    `INSERT INTO organizations (
       id, code, name, tagline, description, category, department_scope,
       faculty_advisor, contact_email, contact_phone, location, founded_year,
       banner_url, banner_file_name, status, created_by_id, created_by_name,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    code,
    input.name.trim(),
    input.tagline?.trim() || `${input.name.trim()} Campus Chapter`,
    input.description.trim(),
    input.category.trim(),
    input.departmentScope?.trim() || 'All Engineering Branches',
    input.facultyAdvisor?.trim() || 'Faculty Innovation Advisory Board',
    input.contactEmail.trim(),
    input.contactPhone.trim(),
    input.location?.trim() || 'Innovation Hub, Campus Center',
    Number(input.foundedYear ?? new Date().getFullYear()),
    input.bannerUrl?.trim() || '/assets/campus_building_wide.png',
    input.bannerFileName?.trim() || 'campus_building_wide.png',
    status,
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'created organization',
    activityTarget: `${code} · ${input.name.trim()}`,
    audit: {
      action: 'Organization Created',
      summary: `Created campus organization "${input.name.trim()}" (${code}) under ${input.category.trim()}`,
      affectedEntity: code,
      newStatus: status,
    },
    notifications: [
      {
        id: `notif-org-${id}`,
        title: `New Organization Created: ${input.name.trim()}`,
        description: `${code} (${input.category.trim()}) is now live in BuildX Organizations.`,
        targetRoute: `/organizations/${id}`,
      },
    ],
  });

  const bundle = getOrganizationBundle(id, actor);
  if (!bundle) throw new Error('Failed to load created organization.');
  return bundle.organization;
}

export async function updateOrganizationRecord(
  orgId: string,
  patch: Partial<CreateOrganizationPayload>,
  actor: UserAccount,
): Promise<OrganizationRecord> {
  if (!canManageOrganizations(actor)) {
    throw new Error('Only Super Admins and Admins can update organizations.');
  }

  const db = ensureOrganizationsSeeded();
  const existing = db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .get(orgId) as unknown as OrganizationRow | undefined;
  if (!existing) throw new Error('Organization not found.');

  const merged = {
    name: patch.name ?? existing.name,
    code: patch.code ?? existing.code,
    tagline: patch.tagline ?? existing.tagline,
    description: patch.description ?? existing.description,
    category: patch.category ?? existing.category,
    departmentScope: patch.departmentScope ?? existing.department_scope,
    facultyAdvisor: patch.facultyAdvisor ?? existing.faculty_advisor,
    contactEmail: patch.contactEmail ?? existing.contact_email,
    contactPhone: patch.contactPhone ?? existing.contact_phone,
    location: patch.location ?? existing.location,
    foundedYear: patch.foundedYear ?? existing.founded_year,
    bannerUrl:
      patch.bannerUrl !== undefined ? patch.bannerUrl : existing.banner_url ?? undefined,
    bannerFileName:
      patch.bannerFileName !== undefined
        ? patch.bannerFileName
        : existing.banner_file_name ?? undefined,
    status: (patch.status ?? existing.status) as OrganizationStatus,
  };

  const check = validateOrganizationInput(merged);
  if (!check.valid) {
    throw new Error(Object.values(check.errors)[0] ?? 'Invalid organization update.');
  }

  const dup = db
    .prepare('SELECT id FROM organizations WHERE lower(name) = lower(?) AND id != ?')
    .get(merged.name.trim(), orgId) as { id: string } | undefined;
  if (dup) {
    throw new Error(`Another organization named "${merged.name.trim()}" already exists.`);
  }

  const stamp = formatNowTimestamp();
  db.prepare(
    `UPDATE organizations SET
       code = ?, name = ?, tagline = ?, description = ?, category = ?,
       department_scope = ?, faculty_advisor = ?, contact_email = ?, contact_phone = ?,
       location = ?, founded_year = ?, banner_url = ?, banner_file_name = ?,
       status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    merged.code.trim().toUpperCase(),
    merged.name.trim(),
    merged.tagline.trim(),
    merged.description.trim(),
    merged.category.trim(),
    merged.departmentScope.trim(),
    merged.facultyAdvisor.trim(),
    merged.contactEmail.trim(),
    merged.contactPhone.trim(),
    merged.location.trim(),
    Number(merged.foundedYear),
    merged.bannerUrl?.trim() || null,
    merged.bannerFileName?.trim() || null,
    merged.status,
    stamp,
    orgId,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated organization',
    activityTarget: merged.name.trim(),
    audit: {
      action: 'Organization Updated',
      summary: `Updated organization "${merged.name.trim()}" (${merged.code.trim().toUpperCase()})`,
      affectedEntity: merged.code.trim().toUpperCase(),
      newStatus: merged.status,
    },
  });

  const bundle = getOrganizationBundle(orgId, actor);
  if (!bundle) throw new Error('Organization not found after update.');
  return bundle.organization;
}

export async function addOrganizationMemberRecord(
  orgId: string,
  input: {
    name: string;
    email: string;
    phone: string;
    hierarchyTier: OrganizationHierarchyTier;
    roleTitle: string;
    studentId?: string;
    departmentCode: string;
    academicYear?: number;
    bio?: string;
    status?: 'Active' | 'Inactive';
  },
  actor: UserAccount,
): Promise<OrganizationMember> {
  if (!canManageOrganizations(actor)) {
    throw new Error('Only Super Admins and Admins can manage organization members.');
  }

  const db = ensureOrganizationsSeeded();
  const orgRow = db
    .prepare('SELECT id, name, code FROM organizations WHERE id = ?')
    .get(orgId) as { id: string; name: string; code: string } | undefined;
  if (!orgRow) throw new Error('Organization not found.');

  const check = validateOrganizationMemberInput(input);
  if (!check.valid) {
    throw new Error(Object.values(check.errors)[0] ?? 'Invalid member fields.');
  }

  const dup = db
    .prepare(
      'SELECT id FROM organization_members WHERE organization_id = ? AND lower(email) = lower(?)',
    )
    .get(orgId, input.email.trim()) as { id: string } | undefined;
  if (dup) {
    throw new Error(`${input.email.trim()} is already a member of ${orgRow.name}.`);
  }

  const id = `orgm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const joinedDate = new Date().toISOString().slice(0, 10);
  const memberStatus = input.status === 'Inactive' ? 'Inactive' : 'Active';

  db.prepare(
    `INSERT INTO organization_members (
       id, organization_id, name, email, phone, hierarchy_tier, role_title,
       student_id, department_code, academic_year, bio, joined_date, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    orgId,
    input.name.trim(),
    input.email.trim(),
    input.phone.trim(),
    input.hierarchyTier,
    input.roleTitle.trim(),
    input.studentId?.trim().toUpperCase() || null,
    input.departmentCode.trim().toUpperCase(),
    input.academicYear ? Number(input.academicYear) : null,
    input.bio?.trim() || null,
    joinedDate,
    memberStatus,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'added organization member',
    activityTarget: `${input.name.trim()} (${input.hierarchyTier}) · ${orgRow.name}`,
    audit: {
      action: 'Organization Roster Updated',
      summary: `Added ${input.name.trim()} as ${input.hierarchyTier} (${input.roleTitle.trim()}) to ${orgRow.name}`,
      affectedEntity: orgRow.code,
      newStatus: memberStatus,
    },
  });

  const row = db
    .prepare('SELECT * FROM organization_members WHERE id = ?')
    .get(id) as unknown as OrganizationMemberRow | undefined;
  if (!row) throw new Error('Failed to load created organization member.');
  return mapMemberRow(row);
}

export async function removeOrganizationMemberRecord(
  orgId: string,
  memberId: string,
  actor: UserAccount,
): Promise<boolean> {
  if (!canManageOrganizations(actor)) {
    throw new Error('Only Super Admins and Admins can remove organization members.');
  }

  const db = ensureOrganizationsSeeded();
  const existing = db
    .prepare(
      `SELECT m.name, m.hierarchy_tier, o.name AS org_name, o.code AS org_code
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
       WHERE m.id = ? AND m.organization_id = ?`,
    )
    .get(memberId, orgId) as
    | { name: string; hierarchy_tier: string; org_name: string; org_code: string }
    | undefined;
  if (!existing) return false;

  db.prepare('DELETE FROM organization_members WHERE id = ? AND organization_id = ?').run(
    memberId,
    orgId,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'removed organization member',
    activityTarget: `${existing.name} · ${existing.org_name}`,
    audit: {
      action: 'Organization Roster Updated',
      summary: `Removed ${existing.name} (${existing.hierarchy_tier}) from ${existing.org_name}`,
      affectedEntity: existing.org_code,
    },
  });

  return true;
}
