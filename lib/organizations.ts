import crypto from 'node:crypto';
import {
  createOrLinkOrganizationLeadUser,
  getUserRecordById,
  stripUserSecrets,
} from '@/lib/auth';
import { hashPassword } from '@/lib/auth-crypto';
import {
  getDb,
  seedInitialOrganizations,
  seedOrganizationV2Upgrade,
} from '@/lib/db';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import { listEventsForUser } from '@/lib/events';
import {
  mapHierarchyTierToLeadershipRole,
  mapLeadershipRoleToHierarchyTier,
  partitionOrganizationPeople,
  validateOrganizationInput,
  validateOrganizationMemberInput,
} from '@/lib/organizations-helpers';
import {
  canApproveOrganizationSubmissions,
  canCreateOrganization,
  canManageOrganizationDirect,
  canSendOfficialOrganizationEmails,
  canSubmitOrganizationChanges,
  canViewOrganization,
  roleIdToAuditRole,
} from '@/lib/permissions';
import {
  sanitizeOrganizationBundleForViewer,
  sanitizeOrganizationForViewer,
} from '@/lib/privacy';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import {
  appendBuildXNotificationAndAudit,
  formatNowTimestamp,
  readBuildXRawState,
  recordPersonalizedEmailBatchLogInStore,
} from '@/lib/server-store';
import type {
  AuditActorRole,
  EventRecord,
  OrganizationActivityLog,
  OrganizationApprovalStatus,
  OrganizationDetailBundle,
  OrganizationDomain,
  OrganizationHierarchyTier,
  OrganizationInvitation,
  OrganizationLeadershipRole,
  OrganizationMember,
  OrganizationRecord,
  OrganizationStatus,
  OrganizationSubmission,
  OrganizationSubmissionType,
  UserAccount,
} from '@/types/buildx';

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function ensureOrganizationsSeeded(): void {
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

  const orgsUpgraded = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('organizations_v2_upgraded_v1') as { value_json: string } | undefined;

  if (!orgsUpgraded) {
    seedOrganizationV2Upgrade(db, INITIAL_BUILDX_STATE);
    const stamp = formatNowTimestamp();
    db.prepare(
      'INSERT OR REPLACE INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run('organizations_v2_upgraded_v1', JSON.stringify({ upgradedAt: stamp }), stamp);
  }
}

function recordOrganizationActivity(
  organizationId: string,
  actor: { name: string; role: AuditActorRole },
  action: string,
  summary: string,
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO organization_activities (id, organization_id, actor_name, actor_role, action, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `oact-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    organizationId,
    actor.name,
    actor.role,
    action,
    summary,
    formatNowTimestamp(),
  );
}

function mapOrganizationRow(row: Record<string, unknown>): OrganizationRecord {
  const db = getDb();
  const orgId = String(row.id);

  const countRows = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status != 'Removed' AND approval_status = 'Approved' AND leadership_role IN ('Main Lead', 'Co-Lead', 'Domain Lead') THEN 1 ELSE 0 END) AS leads_cnt,
         SUM(CASE WHEN status != 'Removed' AND approval_status = 'Approved' AND leadership_role = 'Executive Member' THEN 1 ELSE 0 END) AS exec_cnt,
         SUM(CASE WHEN status != 'Removed' AND approval_status = 'Approved' THEN 1 ELSE 0 END) AS total_cnt
       FROM organization_members
       WHERE organization_id = ?`,
    )
    .get(orgId) as { leads_cnt?: number; exec_cnt?: number; total_cnt?: number } | undefined;

  const domRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM organization_domains WHERE organization_id = ? AND approval_status = 'Approved'`,
    )
    .get(orgId) as { cnt?: number } | undefined;

  const subRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM organization_submissions WHERE organization_id = ? AND status = 'Pending Approval'`,
    )
    .get(orgId) as { cnt?: number } | undefined;

  const evtRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM events WHERE organization_id = ?')
    .get(orgId) as { cnt?: number } | undefined;

  const executivesCount = Number(countRows?.exec_cnt ?? 0);

  return {
    id: orgId,
    code: String(row.code),
    name: String(row.name),
    tagline: String(row.tagline ?? ''),
    description: String(row.description ?? ''),
    category: String(row.category ?? 'Developer Community'),
    departmentScope: String(row.department_scope ?? 'All Departments'),
    facultyAdvisor: String(row.faculty_advisor ?? ''),
    contactEmail: String(row.contact_email ?? ''),
    contactPhone: row.contact_phone ? String(row.contact_phone) : undefined,
    location: String(row.location ?? ''),
    foundedYear: Number(row.founded_year ?? 2024),
    bannerUrl: row.banner_url ? String(row.banner_url) : undefined,
    bannerFileName: row.banner_file_name ? String(row.banner_file_name) : undefined,
    status: String(row.status ?? 'Active') as OrganizationStatus,
    approvalStatus: (row.approval_status
      ? String(row.approval_status)
      : 'Approved') as OrganizationApprovalStatus,
    createdById: row.created_by_id ? String(row.created_by_id) : undefined,
    createdByName: String(row.created_by_name ?? 'Super Admin'),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    leadsCount: Number(countRows?.leads_cnt ?? 0),
    domainsCount: Number(domRow?.cnt ?? 0),
    executivesCount,
    studentsCount: executivesCount,
    membersCount: Number(countRows?.total_cnt ?? 0),
    pendingSubmissionsCount: Number(subRow?.cnt ?? 0),
    eventsCount: Number(evtRow?.cnt ?? 0),
  };
}

function mapMemberRow(row: Record<string, unknown>): OrganizationMember {
  const tier = String(row.hierarchy_tier ?? 'Executive') as OrganizationHierarchyTier;
  const leadershipRole = (
    row.leadership_role ? String(row.leadership_role) : mapHierarchyTierToLeadershipRole(tier)
  ) as OrganizationLeadershipRole;

  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    userId: row.user_id ? String(row.user_id) : undefined,
    name: String(row.name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : undefined,
    hierarchyTier: tier,
    leadershipRole,
    roleTitle: String(row.role_title ?? leadershipRole),
    designation: row.designation ? String(row.designation) : String(row.role_title ?? leadershipRole),
    domainId: row.domain_id ? String(row.domain_id) : undefined,
    domainName: row.domain_name ? String(row.domain_name) : undefined,
    linkedinUrl: row.linkedin_url ? String(row.linkedin_url) : undefined,
    studentId: row.student_id ? String(row.student_id) : undefined,
    departmentCode: String(row.department_code ?? 'CSE'),
    academicYear:
      row.academic_year && [1, 2, 3, 4].includes(Number(row.academic_year))
        ? (Number(row.academic_year) as 1 | 2 | 3 | 4)
        : undefined,
    bio: row.bio ? String(row.bio) : undefined,
    joinedDate: String(row.joined_date ?? ''),
    status: String(row.status ?? 'Active') as 'Active' | 'Inactive' | 'Removed',
    approvalStatus: (row.approval_status
      ? String(row.approval_status)
      : 'Approved') as OrganizationApprovalStatus,
    accountStatus: (row.account_status
      ? String(row.account_status)
      : 'Not Invited') as 'Not Invited' | 'Invited' | 'Activated',
    invitationSentAt: row.invitation_sent_at ? String(row.invitation_sent_at) : undefined,
    submittedById: row.submitted_by_id ? String(row.submitted_by_id) : undefined,
    submittedByName: row.submitted_by_name ? String(row.submitted_by_name) : undefined,
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : undefined,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
  };
}

function mapDomainRow(row: Record<string, unknown>): OrganizationDomain {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    name: String(row.name),
    description: String(row.description ?? ''),
    leadMemberId: row.lead_member_id ? String(row.lead_member_id) : undefined,
    leadUserId: row.lead_user_id ? String(row.lead_user_id) : undefined,
    leadName: row.lead_name ? String(row.lead_name) : undefined,
    leadEmail: row.lead_email ? String(row.lead_email) : undefined,
    status: (row.status === 'Inactive' ? 'Inactive' : 'Active') as 'Active' | 'Inactive',
    approvalStatus: (row.approval_status
      ? String(row.approval_status)
      : 'Approved') as OrganizationApprovalStatus,
    submittedById: row.submitted_by_id ? String(row.submitted_by_id) : undefined,
    submittedByName: row.submitted_by_name ? String(row.submitted_by_name) : undefined,
    reviewedById: row.reviewed_by_id ? String(row.reviewed_by_id) : undefined,
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : undefined,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapSubmissionRow(row: Record<string, unknown>): OrganizationSubmission {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    organizationName: row.organization_name ? String(row.organization_name) : undefined,
    submissionType: String(row.submission_type) as OrganizationSubmissionType,
    targetEntityId: row.target_entity_id ? String(row.target_entity_id) : undefined,
    title: String(row.title),
    summary: String(row.summary),
    previousPayload: row.previous_payload_json
      ? parseJsonSafe<Record<string, unknown> | undefined>(String(row.previous_payload_json), undefined)
      : undefined,
    proposedPayload: parseJsonSafe<Record<string, unknown>>(
      String(row.proposed_payload_json),
      {},
    ),
    status: String(row.status) as OrganizationApprovalStatus,
    submittedById: row.submitted_by_id ? String(row.submitted_by_id) : undefined,
    submittedByName: String(row.submitted_by_name),
    submittedAt: String(row.submitted_at),
    reviewedById: row.reviewed_by_id ? String(row.reviewed_by_id) : undefined,
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : undefined,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
  };
}

function mapInvitationRow(row: Record<string, unknown>): OrganizationInvitation {
  const nowIso = new Date().toISOString();
  let status = String(row.status) as OrganizationInvitation['status'];
  if (status === 'Pending' && String(row.expires_at) < nowIso) {
    status = 'Expired';
  }
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    organizationName: row.organization_name ? String(row.organization_name) : undefined,
    memberId: row.member_id ? String(row.member_id) : undefined,
    userId: row.user_id ? String(row.user_id) : undefined,
    name: String(row.name),
    email: String(row.email),
    leadershipRole: String(row.leadership_role) as OrganizationLeadershipRole,
    domainId: row.domain_id ? String(row.domain_id) : undefined,
    domainName: row.domain_name ? String(row.domain_name) : undefined,
    status,
    expiresAt: String(row.expires_at),
    invitedByName: String(row.invited_by_name),
    createdAt: String(row.created_at),
    acceptedAt: row.accepted_at ? String(row.accepted_at) : undefined,
  };
}

function mapActivityRow(row: Record<string, unknown>): OrganizationActivityLog {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    actorName: String(row.actor_name),
    actorRole: String(row.actor_role) as AuditActorRole,
    action: String(row.action),
    summary: String(row.summary),
    createdAt: String(row.created_at),
  };
}

export function listOrganizations(viewer?: UserAccount | null): OrganizationRecord[] {
  ensureOrganizationsSeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM organizations ORDER BY name ASC')
    .all() as Array<Record<string, unknown>>;

  const mapped = rows.map(mapOrganizationRow);
  const filtered = viewer
    ? mapped.filter((org) => canViewOrganization(viewer, org.id))
    : mapped;

  return filtered.map((org) => sanitizeOrganizationForViewer(org, viewer));
}

export function getOrganizationById(
  orgId: string,
  viewer?: UserAccount | null,
): OrganizationRecord | null {
  ensureOrganizationsSeeded();
  if (viewer && !canViewOrganization(viewer, orgId)) {
    return null;
  }
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .get(orgId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return sanitizeOrganizationForViewer(mapOrganizationRow(row), viewer);
}

export function listOrganizationEvents(
  org: OrganizationRecord,
  viewer: UserAccount,
): EventRecord[] {
  const allVisible = listEventsForUser(viewer);
  return allVisible.filter((evt) => evt.organizationId === org.id);
}

export function getOrganizationBundle(
  orgId: string,
  viewer: UserAccount,
): OrganizationDetailBundle | null {
  const organization = getOrganizationById(orgId, viewer);
  if (!organization) return null;

  const db = getDb();
  const memberRows = db
    .prepare(
      `SELECT * FROM organization_members
       WHERE organization_id = ?
       ORDER BY joined_date DESC, name ASC`,
    )
    .all(orgId) as Array<Record<string, unknown>>;

  const rawMembers = memberRows.map(mapMemberRow);
  const partitioned = partitionOrganizationPeople(rawMembers);

  const domains = (
    db
      .prepare('SELECT * FROM organization_domains WHERE organization_id = ? ORDER BY name ASC')
      .all(orgId) as Array<Record<string, unknown>>
  ).map(mapDomainRow);

  const submissions = (
    db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.organization_id = ?
         ORDER BY s.submitted_at DESC`,
      )
      .all(orgId) as Array<Record<string, unknown>>
  ).map(mapSubmissionRow);

  const invitations = (
    db
      .prepare(
        `SELECT i.*, o.name AS organization_name
         FROM organization_invitations i
         JOIN organizations o ON o.id = i.organization_id
         WHERE i.organization_id = ?
         ORDER BY i.created_at DESC`,
      )
      .all(orgId) as Array<Record<string, unknown>>
  ).map(mapInvitationRow);

  const activities = (
    db
      .prepare(
        `SELECT * FROM organization_activities
         WHERE organization_id = ?
         ORDER BY created_at DESC LIMIT 80`,
      )
      .all(orgId) as Array<Record<string, unknown>>
  ).map(mapActivityRow);

  const events = listOrganizationEvents(organization, viewer);

  const rawBundle: OrganizationDetailBundle = {
    organization,
    members: partitioned.orderedAll,
    leads: partitioned.leads,
    executives: partitioned.executives,
    domains,
    submissions,
    invitations,
    activities,
    events,
  };

  return sanitizeOrganizationBundleForViewer(rawBundle, viewer);
}

export interface CreateOrUpdateOrganizationInput {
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
  input: CreateOrUpdateOrganizationInput,
  actor: UserAccount,
): Promise<OrganizationRecord> {
  ensureOrganizationsSeeded();
  if (!canCreateOrganization(actor)) {
    throw new Error('Only Super Admin accounts can create organizations.');
  }
  const validation = validateOrganizationInput(input);
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Invalid organization details.';
    throw new Error(firstErr);
  }

  const db = getDb();
  const cleanCode = input.code.trim().toUpperCase();
  const dup = db
    .prepare('SELECT id FROM organizations WHERE UPPER(code) = ?')
    .get(cleanCode) as { id: string } | undefined;
  if (dup) {
    throw new Error(`An organization with code "${cleanCode}" already exists.`);
  }

  const id = `org-${cleanCode.toLowerCase()}-${Date.now().toString(36)}`;
  const stamp = formatNowTimestamp();

  db.prepare(
    `INSERT INTO organizations (
      id, code, name, tagline, description, category, department_scope,
      faculty_advisor, contact_email, contact_phone, location, founded_year,
      banner_url, banner_file_name, status, approval_status,
      created_by_id, created_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?, ?, ?)`,
  ).run(
    id,
    cleanCode,
    input.name.trim(),
    input.tagline?.trim() ?? '',
    input.description.trim(),
    input.category.trim(),
    input.departmentScope?.trim() || 'All Departments',
    input.facultyAdvisor?.trim() ?? '',
    input.contactEmail.trim(),
    input.contactPhone.trim(),
    input.location?.trim() || 'Main Campus',
    Number(input.foundedYear) || new Date().getFullYear(),
    input.bannerUrl?.trim() || null,
    input.bannerFileName?.trim() || null,
    input.status ?? 'Active',
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  recordOrganizationActivity(
    id,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Organization Created',
    `Created student organization "${input.name.trim()}" (${cleanCode}).`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'created organization',
    activityTarget: `${input.name.trim()} (${cleanCode})`,
    audit: {
      action: 'Organization Updated',
      summary: `Created student organization ${input.name.trim()} (${cleanCode}).`,
      affectedEntity: `${input.name.trim()} (${cleanCode})`,
      departmentCode: input.departmentScope,
    },
    notifications: [
      {
        title: `New organization added: ${input.name.trim()}`,
        description: `${cleanCode} is now registered under ${input.category}.`,
        targetRoute: `/organizations/${id}`,
      },
    ],
  });

  return getOrganizationById(id, actor)!;
}

export async function updateOrganizationRecord(
  orgId: string,
  patch: Partial<CreateOrUpdateOrganizationInput>,
  actor: UserAccount,
): Promise<{ organization?: OrganizationRecord; submission?: OrganizationSubmission }> {
  ensureOrganizationsSeeded();
  const db = getDb();
  const rawRow = db
    .prepare('SELECT * FROM organizations WHERE id = ?')
    .get(orgId) as Record<string, unknown> | undefined;
  if (!rawRow) throw new Error('Organization not found.');
  const existing = mapOrganizationRow(rawRow);

  const isDirect = canManageOrganizationDirect(actor, orgId);
  if (!isDirect && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to update this organization.');
  }

  const merged: CreateOrUpdateOrganizationInput = {
    name: patch.name ?? existing.name,
    code: patch.code ?? existing.code,
    tagline: patch.tagline ?? existing.tagline,
    description: patch.description ?? existing.description,
    category: patch.category ?? existing.category,
    departmentScope: patch.departmentScope ?? existing.departmentScope,
    facultyAdvisor: patch.facultyAdvisor ?? existing.facultyAdvisor,
    contactEmail: patch.contactEmail ?? existing.contactEmail,
    contactPhone:
      patch.contactPhone ?? existing.contactPhone ?? '0000000000',
    location: patch.location ?? existing.location,
    foundedYear: patch.foundedYear ?? existing.foundedYear,
    bannerUrl: patch.bannerUrl !== undefined ? patch.bannerUrl : existing.bannerUrl,
    bannerFileName:
      patch.bannerFileName !== undefined ? patch.bannerFileName : existing.bannerFileName,
    status: patch.status ?? existing.status,
  };

  const validation = validateOrganizationInput(merged);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors)[0] || 'Invalid organization details.');
  }

  const stamp = formatNowTimestamp();

  if (!isDirect) {
    const submissionId = `osub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const proposedPayload: Record<string, unknown> = {
      name: merged.name.trim(),
      tagline: merged.tagline?.trim() ?? '',
      description: merged.description.trim(),
      category: merged.category.trim(),
      departmentScope: merged.departmentScope?.trim() || 'All Departments',
      facultyAdvisor: merged.facultyAdvisor?.trim() ?? '',
      contactEmail: merged.contactEmail.trim(),
      location: merged.location?.trim() || 'Main Campus',
      status: merged.status ?? 'Active',
      ...(patch.bannerUrl !== undefined ? { bannerUrl: patch.bannerUrl } : {}),
      ...(patch.bannerFileName !== undefined ? { bannerFileName: patch.bannerFileName } : {}),
    };
    const previousPayload: Record<string, unknown> = {
      name: existing.name,
      tagline: existing.tagline,
      description: existing.description,
      category: existing.category,
      departmentScope: existing.departmentScope,
      facultyAdvisor: existing.facultyAdvisor,
      contactEmail: existing.contactEmail,
      location: existing.location,
      status: existing.status,
    };

    db.prepare(
      `INSERT INTO organization_submissions (
        id, organization_id, submission_type, target_entity_id, title, summary,
        previous_payload_json, proposed_payload_json, status,
        submitted_by_id, submitted_by_name, submitted_at
      ) VALUES (?, ?, 'org_update', ?, ?, ?, ?, ?, 'Pending Approval', ?, ?, ?)`,
    ).run(
      submissionId,
      orgId,
      orgId,
      `Organization Profile Update: ${merged.name.trim()}`,
      `${actor.name} submitted profile changes for Super Admin approval.`,
      JSON.stringify(previousPayload),
      JSON.stringify(proposedPayload),
      actor.id,
      actor.name,
      stamp,
    );

    recordOrganizationActivity(
      orgId,
      { name: actor.name, role: roleIdToAuditRole(actor.role) },
      'Submission Created',
      `Submitted organization profile update for ${existing.name} (Pending Approval).`,
    );

    const subRow = db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.id = ?`,
      )
      .get(submissionId) as Record<string, unknown>;
    return { submission: mapSubmissionRow(subRow) };
  }

  const cleanCode = merged.code.trim().toUpperCase();
  const dup = db
    .prepare('SELECT id FROM organizations WHERE UPPER(code) = ? AND id != ?')
    .get(cleanCode, orgId) as { id: string } | undefined;
  if (dup) {
    throw new Error(`Another organization already uses code "${cleanCode}".`);
  }

  db.prepare(
    `UPDATE organizations SET
       code = ?, name = ?, tagline = ?, description = ?, category = ?,
       department_scope = ?, faculty_advisor = ?, contact_email = ?, contact_phone = ?,
       location = ?, founded_year = ?, banner_url = ?, banner_file_name = ?,
       status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    cleanCode,
    merged.name.trim(),
    merged.tagline?.trim() ?? '',
    merged.description.trim(),
    merged.category.trim(),
    merged.departmentScope?.trim() || 'All Departments',
    merged.facultyAdvisor?.trim() ?? '',
    merged.contactEmail.trim(),
    merged.contactPhone.trim(),
    merged.location?.trim() || 'Main Campus',
    Number(merged.foundedYear) || existing.foundedYear,
    merged.bannerUrl?.trim() || null,
    merged.bannerFileName?.trim() || null,
    merged.status ?? existing.status,
    stamp,
    orgId,
  );

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Organization Updated',
    `Updated ${merged.name.trim()} profile details.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated organization',
    activityTarget: merged.name.trim(),
    audit: {
      action: 'Organization Updated',
      summary: `Updated organization ${merged.name.trim()} (${cleanCode}).`,
      affectedEntity: `${merged.name.trim()} (${cleanCode})`,
    },
  });

  return { organization: getOrganizationById(orgId, actor)! };
}

export interface DomainUpsertInput {
  name: string;
  description: string;
  status?: 'Active' | 'Inactive';
  leadMemberId?: string;
}

export async function createOrSubmitDomain(
  orgId: string,
  input: DomainUpsertInput,
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ domain?: OrganizationDomain; submission?: OrganizationSubmission }> {
  ensureOrganizationsSeeded();
  const db = getDb();
  const orgRow = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(orgId) as
    | { id: string; name: string }
    | undefined;
  if (!orgRow) throw new Error('Organization not found.');

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to manage domains for this organization.');
  }

  const cleanName = input.name?.trim();
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Domain name must be at least 2 characters.');
  }
  const cleanDesc = input.description?.trim() ?? '';
  const dup = db
    .prepare('SELECT id FROM organization_domains WHERE organization_id = ? AND LOWER(name) = ?')
    .get(orgId, cleanName.toLowerCase()) as { id: string } | undefined;
  if (dup) {
    throw new Error(`A domain named "${cleanName}" already exists in this organization.`);
  }

  let leadMember: OrganizationMember | null = null;
  if (input.leadMemberId?.trim()) {
    const mRow = db
      .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
      .get(input.leadMemberId.trim(), orgId) as Record<string, unknown> | undefined;
    if (!mRow) throw new Error('Selected domain lead member does not belong to this organization.');
    leadMember = mapMemberRow(mRow);
  }

  const stamp = formatNowTimestamp();

  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const submissionId = `osub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const proposedPayload: Record<string, unknown> = {
      name: cleanName,
      description: cleanDesc,
      status: input.status ?? 'Active',
      leadMemberId: leadMember?.id,
      leadUserId: leadMember?.userId,
      leadName: leadMember?.name,
      leadEmail: leadMember?.email,
    };

    db.prepare(
      `INSERT INTO organization_submissions (
        id, organization_id, submission_type, target_entity_id, title, summary,
        previous_payload_json, proposed_payload_json, status,
        submitted_by_id, submitted_by_name, submitted_at
      ) VALUES (?, ?, 'domain_create', NULL, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    ).run(
      submissionId,
      orgId,
      `Create Domain: ${cleanName}`,
      `${actor.name} proposed domain "${cleanName}"${leadMember ? ` with Domain Lead ${leadMember.name}` : ''}.`,
      JSON.stringify(proposedPayload),
      subStatus,
      actor.id,
      actor.name,
      stamp,
    );

    recordOrganizationActivity(
      orgId,
      { name: actor.name, role: roleIdToAuditRole(actor.role) },
      'Domain Submitted',
      `Submitted new domain "${cleanName}" (${subStatus}).`,
    );

    const subRow = db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.id = ?`,
      )
      .get(submissionId) as Record<string, unknown>;
    return { submission: mapSubmissionRow(subRow) };
  }

  const domainId = `dom-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  db.prepare(
    `INSERT INTO organization_domains (
      id, organization_id, name, description, lead_member_id, lead_user_id, lead_name, lead_email,
      status, approval_status, submitted_by_id, submitted_by_name, reviewed_by_id, reviewed_by_name,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?, ?, ?, ?, ?)`,
  ).run(
    domainId,
    orgId,
    cleanName,
    cleanDesc,
    leadMember?.id ?? null,
    leadMember?.userId ?? null,
    leadMember?.name ?? null,
    leadMember?.email ?? null,
    input.status ?? 'Active',
    actor.id,
    actor.name,
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  if (leadMember) {
    applyDomainLeadAssignmentInternal(orgId, domainId, cleanName, leadMember.id);
  }

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Domain Created',
    `Created domain "${cleanName}" in ${orgRow.name}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'created organization domain',
    activityTarget: `${cleanName} (${orgRow.name})`,
    audit: {
      action: 'Organization Updated',
      summary: `Created domain "${cleanName}" in organization ${orgRow.name}.`,
      affectedEntity: orgRow.name,
    },
  });

  const domRow = db.prepare('SELECT * FROM organization_domains WHERE id = ?').get(domainId) as Record<
    string,
    unknown
  >;
  return { domain: mapDomainRow(domRow) };
}

function applyDomainLeadAssignmentInternal(
  orgId: string,
  domainId: string,
  domainName: string,
  memberId: string | null,
): void {
  const db = getDb();
  const orgRow = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as
    | { name: string }
    | undefined;
  const orgName = orgRow?.name ?? orgId;

  // Clear previous domain_lead ownership on this domain without deleting member
  db.prepare(
    `UPDATE organization_members
     SET leadership_role = CASE WHEN leadership_role = 'Domain Lead' THEN 'Executive Member' ELSE leadership_role END,
         hierarchy_tier = CASE WHEN hierarchy_tier = 'Core Member' THEN 'Executive' ELSE hierarchy_tier END
     WHERE organization_id = ? AND domain_id = ? AND id != ?`,
  ).run(orgId, domainId, memberId ?? '');

  if (!memberId) {
    db.prepare(
      `UPDATE organization_domains
       SET lead_member_id = NULL, lead_user_id = NULL, lead_name = NULL, lead_email = NULL, updated_at = ?
       WHERE id = ? AND organization_id = ?`,
    ).run(formatNowTimestamp(), domainId, orgId);
    return;
  }

  const mRow = db
    .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
    .get(memberId, orgId) as Record<string, unknown> | undefined;
  if (!mRow) return;
  const member = mapMemberRow(mRow);

  const linkedUser = createOrLinkOrganizationLeadUser({
    name: member.name,
    email: member.email,
    role: 'domain_lead',
    title: `Domain Lead · ${domainName}`,
    organizationId: orgId,
    organizationName: orgName,
    domainId,
    domainName,
    departmentCode: member.departmentCode,
    studentId: member.studentId,
    phone: member.phone,
  });

  db.prepare(
    `UPDATE organization_members
     SET leadership_role = 'Domain Lead',
         hierarchy_tier = 'Core Member',
         domain_id = ?,
         domain_name = ?,
         user_id = ?,
         approval_status = 'Approved'
     WHERE id = ? AND organization_id = ?`,
  ).run(domainId, domainName, linkedUser.id, memberId, orgId);

  db.prepare(
    `UPDATE organization_domains
     SET lead_member_id = ?, lead_user_id = ?, lead_name = ?, lead_email = ?, updated_at = ?
     WHERE id = ? AND organization_id = ?`,
  ).run(
    member.id,
    linkedUser.id,
    member.name,
    member.email,
    formatNowTimestamp(),
    domainId,
    orgId,
  );
}

export async function updateOrSubmitDomain(
  orgId: string,
  domainId: string,
  patch: Partial<DomainUpsertInput> & { leadMemberId?: string | null },
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ domain?: OrganizationDomain; submission?: OrganizationSubmission }> {
  ensureOrganizationsSeeded();
  const db = getDb();
  const domRow = db
    .prepare('SELECT * FROM organization_domains WHERE id = ? AND organization_id = ?')
    .get(domainId, orgId) as Record<string, unknown> | undefined;
  if (!domRow) throw new Error('Domain not found in this organization.');
  const existing = mapDomainRow(domRow);

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to update domains.');
  }

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName || nextName.length < 2) {
    throw new Error('Domain name must be at least 2 characters.');
  }
  const nextDesc = patch.description !== undefined ? patch.description.trim() : existing.description;
  const nextStatus = patch.status ?? existing.status;

  if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const dup = db
      .prepare(
        'SELECT id FROM organization_domains WHERE organization_id = ? AND LOWER(name) = ? AND id != ?',
      )
      .get(orgId, nextName.toLowerCase(), domainId) as { id: string } | undefined;
    if (dup) throw new Error(`Domain "${nextName}" already exists in this organization.`);
  }

  let nextLead: OrganizationMember | null = null;
  const leadChanged = patch.leadMemberId !== undefined;
  if (leadChanged && patch.leadMemberId) {
    const mRow = db
      .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
      .get(patch.leadMemberId, orgId) as Record<string, unknown> | undefined;
    if (!mRow) throw new Error('Selected member does not belong to this organization.');
    nextLead = mapMemberRow(mRow);
  }

  const stamp = formatNowTimestamp();

  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const submissionId = `osub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const proposedPayload: Record<string, unknown> = {
      domainId,
      name: nextName,
      description: nextDesc,
      status: nextStatus,
      leadMemberId: leadChanged ? (nextLead?.id ?? null) : (existing.leadMemberId ?? null),
      leadName: leadChanged ? (nextLead?.name ?? null) : (existing.leadName ?? null),
      leadEmail: leadChanged ? (nextLead?.email ?? null) : (existing.leadEmail ?? null),
    };
    const previousPayload: Record<string, unknown> = {
      name: existing.name,
      description: existing.description,
      status: existing.status,
      leadMemberId: existing.leadMemberId ?? null,
      leadName: existing.leadName ?? null,
      leadEmail: existing.leadEmail ?? null,
    };

    db.prepare(
      `INSERT INTO organization_submissions (
        id, organization_id, submission_type, target_entity_id, title, summary,
        previous_payload_json, proposed_payload_json, status,
        submitted_by_id, submitted_by_name, submitted_at
      ) VALUES (?, ?, 'domain_update', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      submissionId,
      orgId,
      domainId,
      `Update Domain: ${nextName}`,
      `${actor.name} proposed domain update for "${existing.name}".`,
      JSON.stringify(previousPayload),
      JSON.stringify(proposedPayload),
      subStatus,
      actor.id,
      actor.name,
      stamp,
    );

    recordOrganizationActivity(
      orgId,
      { name: actor.name, role: roleIdToAuditRole(actor.role) },
      'Domain Change Submitted',
      `Submitted update for domain "${existing.name}" (${subStatus}).`,
    );

    const subRow = db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.id = ?`,
      )
      .get(submissionId) as Record<string, unknown>;
    return { submission: mapSubmissionRow(subRow) };
  }

  db.prepare(
    `UPDATE organization_domains
     SET name = ?, description = ?, status = ?, updated_at = ?
     WHERE id = ? AND organization_id = ?`,
  ).run(nextName, nextDesc, nextStatus, stamp, domainId, orgId);

  if (nextName !== existing.name) {
    db.prepare(
      'UPDATE organization_members SET domain_name = ? WHERE organization_id = ? AND domain_id = ?',
    ).run(nextName, orgId, domainId);
  }

  if (leadChanged) {
    applyDomainLeadAssignmentInternal(orgId, domainId, nextName, nextLead?.id ?? null);
  }

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Domain Updated',
    `Updated domain "${nextName}"${nextStatus === 'Inactive' ? ' (Deactivated)' : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated organization domain',
    activityTarget: nextName,
    audit: {
      action: 'Organization Updated',
      summary: `Updated domain "${nextName}" in organization ${orgId}.`,
      affectedEntity: nextName,
    },
  });

  const updatedDom = db
    .prepare('SELECT * FROM organization_domains WHERE id = ?')
    .get(domainId) as Record<string, unknown>;
  return { domain: mapDomainRow(updatedDom) };
}

export interface AddOrganizationMemberInput {
  name: string;
  email: string;
  phone?: string;
  leadershipRole?: OrganizationLeadershipRole;
  hierarchyTier?: OrganizationHierarchyTier;
  roleTitle?: string;
  designation?: string;
  domainId?: string;
  linkedinUrl?: string;
  studentId?: string;
  departmentCode: string;
  academicYear?: 1 | 2 | 3 | 4;
  bio?: string;
  status?: 'Active' | 'Inactive';
}

export async function addOrSubmitOrganizationMember(
  orgId: string,
  input: AddOrganizationMemberInput,
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{
  member?: OrganizationMember;
  submission?: OrganizationSubmission;
}> {
  ensureOrganizationsSeeded();
  const db = getDb();
  const orgRow = db
    .prepare('SELECT id, name FROM organizations WHERE id = ?')
    .get(orgId) as { id: string; name: string } | undefined;
  if (!orgRow) throw new Error('Organization not found.');

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to add members to this organization.');
  }

  const leadershipRole =
    input.leadershipRole ?? mapHierarchyTierToLeadershipRole(input.hierarchyTier);
  const hierarchyTier = mapLeadershipRoleToHierarchyTier(leadershipRole);
  const designation = input.designation?.trim() || input.roleTitle?.trim() || leadershipRole;

  const validation = validateOrganizationMemberInput({
    name: input.name,
    email: input.email,
    phone: input.phone,
    leadershipRole,
    roleTitle: designation,
    designation,
    departmentCode: input.departmentCode,
    linkedinUrl: input.linkedinUrl,
    academicYear: input.academicYear,
  });
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors)[0] || 'Invalid member details.');
  }

  let domainName: string | undefined;
  let cleanDomainId: string | undefined;
  if (input.domainId?.trim()) {
    const domRow = db
      .prepare('SELECT id, name FROM organization_domains WHERE id = ? AND organization_id = ?')
      .get(input.domainId.trim(), orgId) as { id: string; name: string } | undefined;
    if (!domRow) {
      throw new Error('Selected domain does not belong to this organization.');
    }
    cleanDomainId = domRow.id;
    domainName = domRow.name;
  }

  const dup = db
    .prepare(
      "SELECT id FROM organization_members WHERE organization_id = ? AND LOWER(email) = ? AND status != 'Removed'",
    )
    .get(orgId, input.email.trim().toLowerCase()) as { id: string } | undefined;
  if (dup) {
    throw new Error(`"${input.email.trim()}" is already registered in ${orgRow.name}.`);
  }

  const memberId = `omem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const today = new Date().toISOString().slice(0, 10);
  const stamp = formatNowTimestamp();

  if (!isDirect) {
    const approvalStatus: OrganizationApprovalStatus = options?.asDraft
      ? 'Draft'
      : 'Pending Approval';

    db.prepare(
      `INSERT INTO organization_members (
        id, organization_id, user_id, name, email, phone, hierarchy_tier, leadership_role,
        role_title, designation, domain_id, domain_name, linkedin_url,
        student_id, department_code, academic_year, bio, joined_date,
        status, approval_status, account_status, submitted_by_id, submitted_by_name
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Not Invited', ?, ?)`,
    ).run(
      memberId,
      orgId,
      input.name.trim(),
      input.email.trim(),
      input.phone?.trim() ?? '',
      hierarchyTier,
      leadershipRole,
      designation,
      designation,
      cleanDomainId ?? null,
      domainName ?? null,
      input.linkedinUrl?.trim() || null,
      input.studentId?.trim().toUpperCase() || null,
      input.departmentCode.trim().toUpperCase(),
      input.academicYear ?? 3,
      input.bio?.trim() || null,
      today,
      input.status ?? 'Active',
      approvalStatus,
      actor.id,
      actor.name,
    );

    const subType: OrganizationSubmissionType =
      leadershipRole === 'Executive Member' ? 'member_add' : 'lead_assign';
    const submissionId = `osub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const proposedPayload: Record<string, unknown> = {
      memberId,
      name: input.name.trim(),
      email: input.email.trim(),
      leadershipRole,
      designation,
      domainId: cleanDomainId ?? null,
      domainName: domainName ?? null,
      departmentCode: input.departmentCode.trim().toUpperCase(),
      academicYear: input.academicYear ?? 3,
      studentId: input.studentId?.trim().toUpperCase() || null,
      linkedinUrl: input.linkedinUrl?.trim() || null,
    };

    db.prepare(
      `INSERT INTO organization_submissions (
        id, organization_id, submission_type, target_entity_id, title, summary,
        previous_payload_json, proposed_payload_json, status,
        submitted_by_id, submitted_by_name, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    ).run(
      submissionId,
      orgId,
      subType,
      memberId,
      `${leadershipRole === 'Executive Member' ? 'Add Executive Member' : `Nominate ${leadershipRole}`}: ${input.name.trim()}`,
      `${actor.name} submitted ${input.name.trim()} as ${designation}${domainName ? ` (${domainName})` : ''}.`,
      JSON.stringify(proposedPayload),
      approvalStatus,
      actor.id,
      actor.name,
      stamp,
    );

    recordOrganizationActivity(
      orgId,
      { name: actor.name, role: roleIdToAuditRole(actor.role) },
      'Member Submitted',
      `Submitted ${input.name.trim()} as ${designation} (${approvalStatus}).`,
    );

    const subRow = db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.id = ?`,
      )
      .get(submissionId) as Record<string, unknown>;
    const memRow = db
      .prepare('SELECT * FROM organization_members WHERE id = ?')
      .get(memberId) as Record<string, unknown>;
    return {
      member: mapMemberRow(memRow),
      submission: mapSubmissionRow(subRow),
    };
  }

  let linkedUserId: string | null = null;
  if (leadershipRole === 'Main Lead' || leadershipRole === 'Domain Lead') {
    const linked = createOrLinkOrganizationLeadUser({
      name: input.name.trim(),
      email: input.email.trim(),
      role: leadershipRole === 'Main Lead' ? 'organization_lead' : 'domain_lead',
      title: `${leadershipRole} · ${domainName ?? orgRow.name}`,
      organizationId: orgId,
      organizationName: orgRow.name,
      domainId: cleanDomainId,
      domainName,
      departmentCode: input.departmentCode.trim().toUpperCase(),
      studentId: input.studentId?.trim().toUpperCase(),
      phone: input.phone?.trim(),
    });
    linkedUserId = linked.id;
  }

  db.prepare(
    `INSERT INTO organization_members (
      id, organization_id, user_id, name, email, phone, hierarchy_tier, leadership_role,
      role_title, designation, domain_id, domain_name, linkedin_url,
      student_id, department_code, academic_year, bio, joined_date,
      status, approval_status, account_status, submitted_by_id, submitted_by_name, reviewed_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', 'Not Invited', ?, ?, ?)`,
  ).run(
    memberId,
    orgId,
    linkedUserId,
    input.name.trim(),
    input.email.trim(),
    input.phone?.trim() ?? '',
    hierarchyTier,
    leadershipRole,
    designation,
    designation,
    cleanDomainId ?? null,
    domainName ?? null,
    input.linkedinUrl?.trim() || null,
    input.studentId?.trim().toUpperCase() || null,
    input.departmentCode.trim().toUpperCase(),
    input.academicYear ?? 3,
    input.bio?.trim() || null,
    today,
    input.status ?? 'Active',
    actor.id,
    actor.name,
    actor.name,
  );

  if (leadershipRole === 'Domain Lead' && cleanDomainId && domainName) {
    applyDomainLeadAssignmentInternal(orgId, cleanDomainId, domainName, memberId);
  }

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Member Added',
    `Added ${input.name.trim()} to ${orgRow.name} as ${leadershipRole} (${designation}).`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: `added ${leadershipRole.toLowerCase()} to ${orgRow.name}`,
    activityTarget: input.name.trim(),
    audit: {
      action: 'Organization Updated',
      summary: `Added ${input.name.trim()} as ${designation} (${leadershipRole}) in ${orgRow.name}.`,
      affectedEntity: orgRow.name,
      departmentCode: input.departmentCode.trim().toUpperCase(),
    },
  });

  const row = db
    .prepare('SELECT * FROM organization_members WHERE id = ?')
    .get(memberId) as Record<string, unknown>;
  return { member: mapMemberRow(row) };
}

export async function updateOrSubmitOrganizationMember(
  orgId: string,
  memberId: string,
  patch: Omit<Partial<AddOrganizationMemberInput>, 'status'> & { status?: 'Active' | 'Inactive' | 'Removed' },
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ member?: OrganizationMember; submission?: OrganizationSubmission }> {
  ensureOrganizationsSeeded();
  const db = getDb();
  const mRow = db
    .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
    .get(memberId, orgId) as Record<string, unknown> | undefined;
  if (!mRow) throw new Error('Member not found in this organization.');
  const existing = mapMemberRow(mRow);

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to update members in this organization.');
  }

  const nextRole = patch.leadershipRole ?? existing.leadershipRole;
  const nextTier = mapLeadershipRoleToHierarchyTier(nextRole);
  const nextDesignation = patch.designation?.trim() || patch.roleTitle?.trim() || existing.designation || nextRole;

  let nextDomainId = existing.domainId;
  let nextDomainName = existing.domainName;
  if (patch.domainId !== undefined) {
    if (!patch.domainId) {
      nextDomainId = undefined;
      nextDomainName = undefined;
    } else {
      const domRow = db
        .prepare('SELECT id, name FROM organization_domains WHERE id = ? AND organization_id = ?')
        .get(patch.domainId, orgId) as { id: string; name: string } | undefined;
      if (!domRow) throw new Error('Selected domain does not belong to this organization.');
      nextDomainId = domRow.id;
      nextDomainName = domRow.name;
    }
  }

  const stamp = formatNowTimestamp();

  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const subType: OrganizationSubmissionType =
      patch.status === 'Removed'
        ? 'member_remove'
        : nextRole !== existing.leadershipRole && nextRole !== 'Executive Member'
          ? 'lead_assign'
          : 'member_update';

    const submissionId = `osub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const previousPayload: Record<string, unknown> = {
      name: existing.name,
      email: existing.email,
      leadershipRole: existing.leadershipRole,
      designation: existing.designation ?? existing.roleTitle,
      domainId: existing.domainId ?? null,
      domainName: existing.domainName ?? null,
      departmentCode: existing.departmentCode,
      academicYear: existing.academicYear ?? 3,
      linkedinUrl: existing.linkedinUrl ?? null,
      status: existing.status,
    };
    const proposedPayload: Record<string, unknown> = {
      memberId,
      name: patch.name?.trim() ?? existing.name,
      email: patch.email?.trim() ?? existing.email,
      leadershipRole: nextRole,
      designation: nextDesignation,
      domainId: nextDomainId ?? null,
      domainName: nextDomainName ?? null,
      departmentCode: patch.departmentCode?.trim().toUpperCase() ?? existing.departmentCode,
      academicYear: patch.academicYear ?? existing.academicYear ?? 3,
      linkedinUrl: patch.linkedinUrl !== undefined ? patch.linkedinUrl : (existing.linkedinUrl ?? null),
      status: patch.status ?? existing.status,
    };

    db.prepare(
      `INSERT INTO organization_submissions (
        id, organization_id, submission_type, target_entity_id, title, summary,
        previous_payload_json, proposed_payload_json, status,
        submitted_by_id, submitted_by_name, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      submissionId,
      orgId,
      subType,
      memberId,
      `${subType === 'member_remove' ? 'Remove Member' : 'Update Member'}: ${existing.name}`,
      `${actor.name} submitted member ${subType === 'member_remove' ? 'removal' : 'update'} for ${existing.name}.`,
      JSON.stringify(previousPayload),
      JSON.stringify(proposedPayload),
      subStatus,
      actor.id,
      actor.name,
      stamp,
    );

    recordOrganizationActivity(
      orgId,
      { name: actor.name, role: roleIdToAuditRole(actor.role) },
      'Member Change Submitted',
      `Submitted ${subType === 'member_remove' ? 'removal' : 'update'} for ${existing.name} (${subStatus}).`,
    );

    const subRow = db
      .prepare(
        `SELECT s.*, o.name AS organization_name
         FROM organization_submissions s
         JOIN organizations o ON o.id = s.organization_id
         WHERE s.id = ?`,
      )
      .get(submissionId) as Record<string, unknown>;
    return { submission: mapSubmissionRow(subRow) };
  }

  db.prepare(
    `UPDATE organization_members SET
       name = ?, email = ?, phone = COALESCE(?, phone),
       hierarchy_tier = ?, leadership_role = ?, role_title = ?, designation = ?,
       domain_id = ?, domain_name = ?, linkedin_url = ?, student_id = ?,
       department_code = ?, academic_year = ?, bio = ?, status = ?
     WHERE id = ? AND organization_id = ?`,
  ).run(
    patch.name?.trim() ?? existing.name,
    patch.email?.trim() ?? existing.email,
    patch.phone !== undefined ? patch.phone.trim() : null,
    nextTier,
    nextRole,
    nextDesignation,
    nextDesignation,
    nextDomainId ?? null,
    nextDomainName ?? null,
    patch.linkedinUrl !== undefined ? patch.linkedinUrl.trim() || null : (existing.linkedinUrl ?? null),
    patch.studentId !== undefined ? patch.studentId.trim().toUpperCase() || null : (existing.studentId ?? null),
    patch.departmentCode?.trim().toUpperCase() ?? existing.departmentCode,
    patch.academicYear ?? existing.academicYear ?? 3,
    patch.bio !== undefined ? patch.bio.trim() || null : (existing.bio ?? null),
    patch.status ?? existing.status,
    memberId,
    orgId,
  );

  if (nextRole === 'Domain Lead' && nextDomainId && nextDomainName && (patch.status ?? existing.status) !== 'Removed') {
    applyDomainLeadAssignmentInternal(orgId, nextDomainId, nextDomainName, memberId);
  } else if (nextRole === 'Main Lead' && (patch.status ?? existing.status) !== 'Removed') {
    const orgRow = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as
      | { name: string }
      | undefined;
    const linked = createOrLinkOrganizationLeadUser({
      name: patch.name?.trim() ?? existing.name,
      email: patch.email?.trim() ?? existing.email,
      role: 'organization_lead',
      title: `Main Lead · ${orgRow?.name ?? orgId}`,
      organizationId: orgId,
      organizationName: orgRow?.name ?? orgId,
      departmentCode: patch.departmentCode?.trim().toUpperCase() ?? existing.departmentCode,
      studentId: existing.studentId,
      phone: patch.phone ?? existing.phone,
    });
    db.prepare('UPDATE organization_members SET user_id = ? WHERE id = ?').run(linked.id, memberId);
  }

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Member Updated',
    `Updated ${existing.name} (${nextRole}${nextDomainName ? ` · ${nextDomainName}` : ''}).`,
  );

  const updatedRow = db
    .prepare('SELECT * FROM organization_members WHERE id = ?')
    .get(memberId) as Record<string, unknown>;
  return { member: mapMemberRow(updatedRow) };
}

export async function removeOrSubmitOrganizationMember(
  orgId: string,
  memberId: string,
  actor: UserAccount,
): Promise<{ removed?: boolean; submission?: OrganizationSubmission }> {
  const isDirect = canManageOrganizationDirect(actor, orgId);
  if (!isDirect) {
    const res = await updateOrSubmitOrganizationMember(
      orgId,
      memberId,
      { status: 'Removed' },
      actor,
    );
    return { submission: res.submission };
  }

  ensureOrganizationsSeeded();
  const db = getDb();
  const existing = db
    .prepare('SELECT id, name, email, domain_id FROM organization_members WHERE id = ? AND organization_id = ?')
    .get(memberId, orgId) as
    | { id: string; name: string; email: string; domain_id: string | null }
    | undefined;
  if (!existing) throw new Error('Member not found in this organization.');

  db.prepare(
    `UPDATE organization_domains
     SET lead_member_id = NULL, lead_user_id = NULL, lead_name = NULL, lead_email = NULL
     WHERE organization_id = ? AND lead_member_id = ?`,
  ).run(orgId, memberId);
  db.prepare('DELETE FROM organization_members WHERE id = ? AND organization_id = ?').run(
    memberId,
    orgId,
  );

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Member Removed',
    `Removed ${existing.name} (${existing.email}) from organization roster.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'removed organization member',
    activityTarget: existing.name,
    audit: {
      action: 'Organization Updated',
      summary: `Removed ${existing.name} (${existing.email}) from organization ${orgId}.`,
      affectedEntity: existing.name,
    },
  });

  return { removed: true };
}

export function listOrganizationSubmissions(
  viewer: UserAccount,
  filters?: { organizationId?: string; status?: OrganizationApprovalStatus | 'All' },
): OrganizationSubmission[] {
  ensureOrganizationsSeeded();
  const db = getDb();

  if (
    viewer.role !== 'super_admin' &&
    viewer.role !== 'organization_lead' &&
    viewer.role !== 'domain_lead'
  ) {
    return [];
  }

  let sql = `
    SELECT s.*, o.name AS organization_name
    FROM organization_submissions s
    JOIN organizations o ON o.id = s.organization_id
    WHERE 1=1
  `;
  const params: string[] = [];

  if (viewer.role === 'organization_lead' || viewer.role === 'domain_lead') {
    if (!viewer.organizationId) return [];
    sql += ' AND s.organization_id = ?';
    params.push(viewer.organizationId);
  } else if (filters?.organizationId) {
    sql += ' AND s.organization_id = ?';
    params.push(filters.organizationId);
  }

  if (filters?.status && filters.status !== 'All') {
    sql += ' AND s.status = ?';
    params.push(filters.status);
  }

  sql += ' ORDER BY CASE WHEN s.status = \'Pending Approval\' THEN 0 ELSE 1 END, s.submitted_at DESC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map(mapSubmissionRow);
}

export async function reviewOrganizationSubmission(
  input: {
    submissionId: string;
    decision: 'Approved' | 'Rejected';
    reason?: string;
  },
  actor: UserAccount,
): Promise<OrganizationSubmission> {
  ensureOrganizationsSeeded();
  if (!canApproveOrganizationSubmissions(actor)) {
    throw new Error('Only Super Admin accounts can approve or reject organization submissions.');
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, o.name AS organization_name
       FROM organization_submissions s
       JOIN organizations o ON o.id = s.organization_id
       WHERE s.id = ?`,
    )
    .get(input.submissionId) as Record<string, unknown> | undefined;

  if (!row) throw new Error('Submission not found.');
  const sub = mapSubmissionRow(row);

  if (sub.status === 'Approved' || sub.status === 'Rejected') {
    throw new Error(`Submission has already been ${sub.status.toLowerCase()}.`);
  }
  if (sub.submittedById && sub.submittedById === actor.id) {
    throw new Error('Self-approval is not allowed. Another Super Admin must review this submission.');
  }
  if (input.decision === 'Rejected' && !input.reason?.trim()) {
    throw new Error('A rejection reason is required when rejecting a submission.');
  }

  const stamp = formatNowTimestamp();
  const proposed = sub.proposedPayload;

  if (input.decision === 'Approved') {
    if (sub.submissionType === 'domain_create') {
      const domId = `dom-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      const domName = String(proposed.name ?? 'New Domain');
      db.prepare(
        `INSERT INTO organization_domains (
          id, organization_id, name, description, lead_member_id, lead_user_id, lead_name, lead_email,
          status, approval_status, submitted_by_id, submitted_by_name, reviewed_by_id, reviewed_by_name,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?, ?, ?, ?, ?)`,
      ).run(
        domId,
        sub.organizationId,
        domName,
        String(proposed.description ?? ''),
        proposed.leadMemberId ? String(proposed.leadMemberId) : null,
        proposed.leadUserId ? String(proposed.leadUserId) : null,
        proposed.leadName ? String(proposed.leadName) : null,
        proposed.leadEmail ? String(proposed.leadEmail) : null,
        proposed.status === 'Inactive' ? 'Inactive' : 'Active',
        sub.submittedById ?? null,
        sub.submittedByName,
        actor.id,
        actor.name,
        stamp,
        stamp,
      );
      if (proposed.leadMemberId) {
        applyDomainLeadAssignmentInternal(
          sub.organizationId,
          domId,
          domName,
          String(proposed.leadMemberId),
        );
      }
    } else if (sub.submissionType === 'domain_update' && sub.targetEntityId) {
      const nextName = String(proposed.name ?? '');
      db.prepare(
        `UPDATE organization_domains
         SET name = ?, description = ?, status = ?, approval_status = 'Approved',
             reviewed_by_id = ?, reviewed_by_name = ?, rejection_reason = NULL, updated_at = ?
         WHERE id = ? AND organization_id = ?`,
      ).run(
        nextName,
        String(proposed.description ?? ''),
        proposed.status === 'Inactive' ? 'Inactive' : 'Active',
        actor.id,
        actor.name,
        stamp,
        sub.targetEntityId,
        sub.organizationId,
      );
      db.prepare(
        'UPDATE organization_members SET domain_name = ? WHERE organization_id = ? AND domain_id = ?',
      ).run(nextName, sub.organizationId, sub.targetEntityId);
      if (proposed.leadMemberId !== undefined) {
        applyDomainLeadAssignmentInternal(
          sub.organizationId,
          sub.targetEntityId,
          nextName,
          proposed.leadMemberId ? String(proposed.leadMemberId) : null,
        );
      }
    } else if (
      (sub.submissionType === 'member_add' || sub.submissionType === 'lead_assign') &&
      sub.targetEntityId
    ) {
      db.prepare(
        `UPDATE organization_members
         SET approval_status = 'Approved',
             reviewed_by_name = ?,
             rejection_reason = NULL
         WHERE id = ? AND organization_id = ?`,
      ).run(actor.name, sub.targetEntityId, sub.organizationId);

      const mRow = db
        .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
        .get(sub.targetEntityId, sub.organizationId) as Record<string, unknown> | undefined;
      if (mRow) {
        const mem = mapMemberRow(mRow);
        if (mem.leadershipRole === 'Domain Lead' && mem.domainId && mem.domainName) {
          applyDomainLeadAssignmentInternal(sub.organizationId, mem.domainId, mem.domainName, mem.id);
        } else if (mem.leadershipRole === 'Main Lead') {
          const linked = createOrLinkOrganizationLeadUser({
            name: mem.name,
            email: mem.email,
            role: 'organization_lead',
            title: `Main Lead · ${sub.organizationName ?? sub.organizationId}`,
            organizationId: sub.organizationId,
            organizationName: sub.organizationName ?? sub.organizationId,
            departmentCode: mem.departmentCode,
            studentId: mem.studentId,
            phone: mem.phone,
          });
          db.prepare('UPDATE organization_members SET user_id = ? WHERE id = ?').run(linked.id, mem.id);
        }
      }
    } else if (sub.submissionType === 'member_update' && sub.targetEntityId) {
      const nextRole = String(proposed.leadershipRole ?? 'Executive Member') as OrganizationLeadershipRole;
      const nextTier = mapLeadershipRoleToHierarchyTier(nextRole);
      const nextDesig = String(proposed.designation ?? nextRole);
      const nextDomId = proposed.domainId ? String(proposed.domainId) : null;
      const nextDomName = proposed.domainName ? String(proposed.domainName) : null;

      db.prepare(
        `UPDATE organization_members SET
           name = ?, email = ?, hierarchy_tier = ?, leadership_role = ?,
           role_title = ?, designation = ?, domain_id = ?, domain_name = ?,
           department_code = ?, academic_year = ?, linkedin_url = ?, status = ?,
           approval_status = 'Approved', reviewed_by_name = ?, rejection_reason = NULL
         WHERE id = ? AND organization_id = ?`,
      ).run(
        String(proposed.name ?? ''),
        String(proposed.email ?? ''),
        nextTier,
        nextRole,
        nextDesig,
        nextDesig,
        nextDomId,
        nextDomName,
        String(proposed.departmentCode ?? 'CSE'),
        Number(proposed.academicYear ?? 3),
        proposed.linkedinUrl ? String(proposed.linkedinUrl) : null,
        String(proposed.status ?? 'Active'),
        actor.name,
        sub.targetEntityId,
        sub.organizationId,
      );
      if (nextRole === 'Domain Lead' && nextDomId && nextDomName) {
        applyDomainLeadAssignmentInternal(sub.organizationId, nextDomId, nextDomName, sub.targetEntityId);
      }
    } else if (sub.submissionType === 'member_remove' && sub.targetEntityId) {
      db.prepare(
        `UPDATE organization_domains
         SET lead_member_id = NULL, lead_user_id = NULL, lead_name = NULL, lead_email = NULL
         WHERE organization_id = ? AND lead_member_id = ?`,
      ).run(sub.organizationId, sub.targetEntityId);
      db.prepare(
        `UPDATE organization_members
         SET status = 'Removed', approval_status = 'Approved', reviewed_by_name = ?
         WHERE id = ? AND organization_id = ?`,
      ).run(actor.name, sub.targetEntityId, sub.organizationId);
    } else if (sub.submissionType === 'org_update') {
      db.prepare(
        `UPDATE organizations SET
           name = COALESCE(?, name),
           tagline = COALESCE(?, tagline),
           description = COALESCE(?, description),
           category = COALESCE(?, category),
           department_scope = COALESCE(?, department_scope),
           faculty_advisor = COALESCE(?, faculty_advisor),
           contact_email = COALESCE(?, contact_email),
           location = COALESCE(?, location),
           status = COALESCE(?, status),
           updated_at = ?
         WHERE id = ?`,
      ).run(
        proposed.name ? String(proposed.name) : null,
        proposed.tagline !== undefined ? String(proposed.tagline) : null,
        proposed.description ? String(proposed.description) : null,
        proposed.category ? String(proposed.category) : null,
        proposed.departmentScope ? String(proposed.departmentScope) : null,
        proposed.facultyAdvisor !== undefined ? String(proposed.facultyAdvisor) : null,
        proposed.contactEmail ? String(proposed.contactEmail) : null,
        proposed.location ? String(proposed.location) : null,
        proposed.status ? String(proposed.status) : null,
        stamp,
        sub.organizationId,
      );
    }
  } else {
    // Rejected: mark pending added member as Rejected so history stays visible cleanly without touching Approved rows
    if (
      (sub.submissionType === 'member_add' || sub.submissionType === 'lead_assign') &&
      sub.targetEntityId
    ) {
      db.prepare(
        `UPDATE organization_members
         SET approval_status = 'Rejected', reviewed_by_name = ?, rejection_reason = ?
         WHERE id = ? AND organization_id = ? AND approval_status = 'Pending Approval'`,
      ).run(actor.name, input.reason?.trim() ?? 'Rejected by Super Admin', sub.targetEntityId, sub.organizationId);
    }
  }

  db.prepare(
    `UPDATE organization_submissions
     SET status = ?, reviewed_by_id = ?, reviewed_by_name = ?, rejection_reason = ?, reviewed_at = ?
     WHERE id = ?`,
  ).run(
    input.decision,
    actor.id,
    actor.name,
    input.decision === 'Rejected' ? input.reason?.trim() ?? null : null,
    stamp,
    sub.id,
  );

  recordOrganizationActivity(
    sub.organizationId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    `Submission ${input.decision}`,
    `${input.decision} "${sub.title}"${input.reason?.trim() ? ` — Reason: ${input.reason.trim()}` : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: `${input.decision.toLowerCase()} organization submission`,
    activityTarget: sub.title,
    audit: {
      action:
        input.decision === 'Approved' ? 'Organization Approved' : 'Organization Rejected',
      summary: `${input.decision} organization submission "${sub.title}" for ${sub.organizationName ?? sub.organizationId}.`,
      affectedEntity: sub.organizationName ?? sub.organizationId,
      reasonOrNote: input.reason?.trim(),
    },
    notifications: [
      {
        title: `Organization submission ${input.decision.toLowerCase()}`,
        description: sub.title,
        targetRoute: `/organizations/${sub.organizationId}`,
      },
    ],
  });

  const updatedRow = db
    .prepare(
      `SELECT s.*, o.name AS organization_name
       FROM organization_submissions s
       JOIN organizations o ON o.id = s.organization_id
       WHERE s.id = ?`,
    )
    .get(sub.id) as Record<string, unknown>;
  return mapSubmissionRow(updatedRow);
}

export async function sendOrganizationLeadInvitation(
  orgId: string,
  memberId: string,
  originBaseUrl: string,
  actor: UserAccount,
): Promise<{ invitation: OrganizationInvitation; activationUrl: string; emailNote: string }> {
  ensureOrganizationsSeeded();
  if (!canManageOrganizationDirect(actor, orgId)) {
    throw new Error('Only Super Admin accounts can issue lead account invitations.');
  }

  const db = getDb();
  const orgRow = db.prepare('SELECT id, name, code FROM organizations WHERE id = ?').get(orgId) as
    | { id: string; name: string; code: string }
    | undefined;
  if (!orgRow) throw new Error('Organization not found.');

  const mRow = db
    .prepare('SELECT * FROM organization_members WHERE id = ? AND organization_id = ?')
    .get(memberId, orgId) as Record<string, unknown> | undefined;
  if (!mRow) throw new Error('Member not found in this organization.');
  const member = mapMemberRow(mRow);

  if (member.approvalStatus !== 'Approved') {
    throw new Error('Lead must be approved before issuing an account activation invitation.');
  }
  if (member.leadershipRole === 'Executive Member') {
    throw new Error('Only Main Lead, Co-Lead, or Domain Lead roles receive organization portal invitations.');
  }

  const accountRole: 'organization_lead' | 'domain_lead' =
    member.leadershipRole === 'Domain Lead' ? 'domain_lead' : 'organization_lead';

  const linkedUser = createOrLinkOrganizationLeadUser({
    name: member.name,
    email: member.email,
    role: accountRole,
    title: `${member.leadershipRole} · ${member.domainName ?? orgRow.name}`,
    organizationId: orgId,
    organizationName: orgRow.name,
    domainId: member.domainId,
    domainName: member.domainName,
    departmentCode: member.departmentCode,
    studentId: member.studentId,
    phone: member.phone,
  });

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const invId = `oinv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `UPDATE organization_invitations
     SET status = 'Revoked'
     WHERE organization_id = ? AND LOWER(email) = ? AND status = 'Pending'`,
  ).run(orgId, member.email.toLowerCase());

  db.prepare(
    `INSERT INTO organization_invitations (
      id, organization_id, member_id, user_id, name, email, leadership_role,
      domain_id, domain_name, token_hash, status, expires_at, invited_by_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
  ).run(
    invId,
    orgId,
    member.id,
    linkedUser.id,
    member.name,
    member.email,
    member.leadershipRole,
    member.domainId ?? null,
    member.domainName ?? null,
    tokenHash,
    expiresAt,
    actor.name,
    createdAt,
  );

  const stamp = formatNowTimestamp();
  db.prepare(
    `UPDATE organization_members
     SET user_id = ?,
         account_status = CASE WHEN account_status = 'Activated' THEN 'Activated' ELSE 'Invited' END,
         invitation_sent_at = ?
     WHERE id = ?`,
  ).run(linkedUser.id, stamp, member.id);

  const activationUrl = `${originBaseUrl.replace(/\/$/, '')}/activate/${rawToken}`;
  const rawState = await readBuildXRawState();
  const subject = `[BuildXSVCE] Activate your ${member.leadershipRole} Account — ${orgRow.name}`;
  const text = [
    `Hello ${member.name},`,
    '',
    `You have been designated as ${member.leadershipRole} for ${orgRow.name} (${orgRow.code})${member.domainName ? ` — Domain: ${member.domainName}` : ''} on BuildXSVCE.`,
    '',
    'To activate your scoped Organization Management account and set your own password, open the secure link below within 7 days:',
    activationUrl,
    '',
    'This link is single-use and expires automatically. No password was sent via email.',
    '',
    `Regards,`,
    `${actor.name} · ${rawState.settings.general.platformName}`,
  ].join('\n');

  const relayRes = await dispatchPersonalizedEmailItems(
    [
      {
        recipientEmail: member.email,
        recipientName: member.name,
        subject,
        text,
      },
    ],
    rawState.settings.email,
  );

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Lead Invitation Sent',
    `Sent account activation link to ${member.name} (${member.email}, ${member.leadershipRole}).`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'invited organization lead',
    activityTarget: member.email,
    audit: {
      action: 'Invitation Sent',
      summary: `Issued secure activation invitation to ${member.name} (${member.leadershipRole}) for ${orgRow.name}.`,
      affectedEntity: member.email,
      recipientsNotified: 1,
    },
  });

  const invRow = db
    .prepare(
      `SELECT i.*, o.name AS organization_name
       FROM organization_invitations i
       JOIN organizations o ON o.id = i.organization_id
       WHERE i.id = ?`,
    )
    .get(invId) as Record<string, unknown>;

  return {
    invitation: mapInvitationRow(invRow),
    activationUrl,
    emailNote: relayRes.note,
  };
}

export function inspectOrganizationInvitationToken(rawToken: string): {
  valid: boolean;
  reason?: string;
  invitation?: OrganizationInvitation;
} {
  ensureOrganizationsSeeded();
  const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  const db = getDb();
  const row = db
    .prepare(
      `SELECT i.*, o.name AS organization_name
       FROM organization_invitations i
       JOIN organizations o ON o.id = i.organization_id
       WHERE i.token_hash = ?
       LIMIT 1`,
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) {
    return { valid: false, reason: 'Invalid or unknown activation link.' };
  }
  const inv = mapInvitationRow(row);
  if (inv.status === 'Accepted') {
    return { valid: false, reason: 'This activation invitation has already been used.', invitation: inv };
  }
  if (inv.status === 'Revoked') {
    return { valid: false, reason: 'This invitation was revoked by Super Admin.', invitation: inv };
  }
  if (inv.status === 'Expired') {
    return { valid: false, reason: 'This activation link has expired. Request a new invitation.', invitation: inv };
  }
  return { valid: true, invitation: inv };
}

export async function activateOrganizationLeadAccount(input: {
  token: string;
  password: string;
}): Promise<{ user: UserAccount; invitation: OrganizationInvitation }> {
  ensureOrganizationsSeeded();
  const check = inspectOrganizationInvitationToken(input.token);
  if (!check.valid || !check.invitation) {
    throw new Error(check.reason ?? 'Invalid invitation link.');
  }
  if (!input.password || input.password.trim().length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const inv = check.invitation;
  const db = getDb();
  const { salt, hash } = hashPassword(input.password);
  const nowIso = new Date().toISOString();

  let userId = inv.userId;
  if (!userId) {
    const uRow = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1')
      .get(inv.email.toLowerCase()) as { id: string } | undefined;
    userId = uRow?.id;
  }
  if (!userId) {
    const created = createOrLinkOrganizationLeadUser({
      name: inv.name,
      email: inv.email,
      role: inv.leadershipRole === 'Domain Lead' ? 'domain_lead' : 'organization_lead',
      title: `${inv.leadershipRole} · ${inv.domainName ?? inv.organizationName ?? inv.organizationId}`,
      organizationId: inv.organizationId,
      organizationName: inv.organizationName ?? inv.organizationId,
      domainId: inv.domainId,
      domainName: inv.domainName,
    });
    userId = created.id;
  }

  db.prepare(
    `UPDATE users
     SET password_hash = ?, password_salt = ?, active = 1, updated_at = ?
     WHERE id = ?`,
  ).run(hash, salt, nowIso, userId);

  db.prepare(
    `UPDATE organization_invitations
     SET status = 'Accepted', accepted_at = ?, user_id = ?
     WHERE id = ?`,
  ).run(nowIso, userId, inv.id);

  if (inv.memberId) {
    db.prepare(
      `UPDATE organization_members
       SET account_status = 'Activated', user_id = ?
       WHERE id = ?`,
    ).run(userId, inv.memberId);
  }

  const stored = getUserRecordById(userId);
  if (!stored) throw new Error('Failed to load activated user account.');
  const user = stripUserSecrets(stored);

  recordOrganizationActivity(
    inv.organizationId,
    { name: user.name, role: roleIdToAuditRole(user.role) },
    'Lead Account Activated',
    `${user.name} activated their ${inv.leadershipRole} account and configured their password.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: user,
    activityAction: 'activated organization lead account',
    activityTarget: user.email,
    audit: {
      action: 'Account Activated',
      summary: `${user.name} (${inv.leadershipRole}) activated account for ${inv.organizationName ?? inv.organizationId}.`,
      affectedEntity: user.email,
    },
  });

  return {
    user,
    invitation: { ...inv, status: 'Accepted', acceptedAt: nowIso, userId },
  };
}

export interface OfficialOrgEmailInput {
  targetGroup:
    | 'main_lead'
    | 'co_lead'
    | 'domain_leads_all'
    | 'domain_leads_selected'
    | 'executives_all'
    | 'executives_selected'
    | 'custom_selection';
  selectedMemberIds?: string[];
  domainId?: string;
  academicYear?: number;
  designation?: string;
  allowPendingOverride?: boolean;
  subject: string;
  body: string;
}

function renderOrgEmailTemplate(
  templateText: string,
  member: OrganizationMember,
  org: OrganizationRecord,
): string {
  const vars: Record<string, string> = {
    name: member.name,
    email: member.email,
    roll_number: member.studentId ?? '',
    organization: org.name,
    organization_code: org.code,
    domain: member.domainName ?? '',
    designation: member.designation ?? member.roleTitle,
    leadership_role: member.leadershipRole,
    department: member.departmentCode,
  };

  return templateText.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.trim().toLowerCase();
    return vars[key] ?? '';
  });
}

export async function sendOfficialOrganizationEmails(
  orgId: string,
  input: OfficialOrgEmailInput,
  actor: UserAccount,
): Promise<{
  batchId: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  deliveryMode: 'smtp' | 'server_queue';
  note: string;
}> {
  ensureOrganizationsSeeded();
  if (!canSendOfficialOrganizationEmails(actor)) {
    throw new Error('Only Super Admin accounts can dispatch official organization emails.');
  }
  if (!input.subject?.trim() || !input.body?.trim()) {
    throw new Error('Email subject and body are required.');
  }

  const org = getOrganizationById(orgId, actor);
  if (!org) throw new Error('Organization not found.');

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM organization_members
       WHERE organization_id = ? AND status != 'Removed'`,
    )
    .all(orgId) as Array<Record<string, unknown>>;
  const allMembers = rows.map(mapMemberRow);

  const selectedSet = new Set(input.selectedMemberIds ?? []);

  let candidates = allMembers.filter((m) => {
    switch (input.targetGroup) {
      case 'main_lead':
        return m.leadershipRole === 'Main Lead';
      case 'co_lead':
        return m.leadershipRole === 'Co-Lead';
      case 'domain_leads_all':
        return m.leadershipRole === 'Domain Lead';
      case 'domain_leads_selected':
        return m.leadershipRole === 'Domain Lead' && selectedSet.has(m.id);
      case 'executives_all':
        return m.leadershipRole === 'Executive Member';
      case 'executives_selected':
      case 'custom_selection':
        return selectedSet.has(m.id);
      default:
        return false;
    }
  });

  if (input.domainId?.trim() && input.domainId !== 'ALL') {
    candidates = candidates.filter((m) => m.domainId === input.domainId);
  }
  if (input.academicYear && [1, 2, 3, 4].includes(input.academicYear)) {
    candidates = candidates.filter((m) => m.academicYear === input.academicYear);
  }
  if (input.designation?.trim() && input.designation !== 'ALL') {
    const targetDesig = input.designation.trim().toLowerCase();
    candidates = candidates.filter(
      (m) => (m.designation ?? m.roleTitle).toLowerCase() === targetDesig,
    );
  }

  if (!input.allowPendingOverride) {
    const blocked = candidates.filter((m) => m.approvalStatus !== 'Approved');
    candidates = candidates.filter((m) => m.approvalStatus === 'Approved');
    if (candidates.length === 0 && blocked.length > 0) {
      throw new Error(
        'Selected recipients are still Pending/Rejected approval. Approve them first or explicitly enable pending-communication override.',
      );
    }
  }

  const seenEmails = new Set<string>();
  const recipients = candidates.filter((m) => {
    const lower = m.email.trim().toLowerCase();
    if (!lower || seenEmails.has(lower)) return false;
    seenEmails.add(lower);
    return true;
  });

  if (recipients.length === 0) {
    throw new Error('No matching approved recipients found for the chosen organization filter.');
  }

  const rawState = await readBuildXRawState();
  const personalizedItems = recipients.map((member) => ({
    member,
    recipientEmail: member.email.trim(),
    recipientName: member.name,
    subject: renderOrgEmailTemplate(input.subject.trim(), member, org),
    text: renderOrgEmailTemplate(input.body.trim(), member, org),
  }));

  const batchId = `obatch-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const stamp = formatNowTimestamp();

  const relayRes = await dispatchPersonalizedEmailItems(
    personalizedItems.map((i) => ({
      recipientEmail: i.recipientEmail,
      recipientName: i.recipientName,
      subject: i.subject,
      text: i.text,
    })),
    rawState.settings.email,
  );

  const deliveryMode = relayRes.deliveryMode;
  const sentOutcomes = relayRes.outcomes.filter((o) => o.status === 'Sent' || o.status === 'Queued');
  const failedOutcomes = relayRes.outcomes.filter((o) => o.status === 'Failed');
  const sentCount = relayRes.outcomes.filter((o) => o.status === 'Sent').length;
  const queuedCount = relayRes.outcomes.filter((o) => o.status === 'Queued').length;
  const failedMap = new Map(
    failedOutcomes.map((f) => [f.recipientEmail.toLowerCase(), f.error ?? 'Delivery failed'] as const),
  );

  db.prepare(
    `INSERT INTO email_dispatch_batches (
      id, subject_template, body_template, audience_summary, total_recipients,
      sent_count, failed_count, queued_count, status, delivery_mode, created_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    batchId,
    input.subject.trim(),
    input.body.trim(),
    `Organization Official (${org.code}): ${input.targetGroup} (${recipients.length})`,
    recipients.length,
    sentCount,
    failedOutcomes.length,
    queuedCount,
    failedOutcomes.length > 0 && sentOutcomes.length === 0
      ? 'Failed'
      : failedOutcomes.length > 0
        ? 'Partial'
        : 'Completed',
    deliveryMode,
    actor.name,
    stamp,
    stamp,
  );

  const itemStmt = db.prepare(
    `INSERT INTO email_dispatch_items (
      id, batch_id, recipient_name, recipient_email, rendered_subject, rendered_body,
      status, error_message, retry_count, last_attempt_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  );

  for (const item of personalizedItems) {
    const err = failedMap.get(item.recipientEmail.toLowerCase());
    itemStmt.run(
      `oitem-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      batchId,
      item.recipientName,
      item.recipientEmail,
      item.subject,
      item.text,
      err ? 'Failed' : deliveryMode === 'smtp' ? 'Sent' : 'Queued',
      err ?? null,
      stamp,
    );
  }

  await recordPersonalizedEmailBatchLogInStore({
    actorUser: actor,
    subject: input.subject.trim(),
    bodyPreview: personalizedItems[0]?.text ?? input.body.trim(),
    audienceSummary: `Official Org Communication · ${org.name} (${recipients.length} recipient${recipients.length === 1 ? '' : 's'})`,
    recipients: recipients.map((r) => ({
      name: r.name,
      email: r.email,
      departmentCode: r.departmentCode,
    })),
    deliveryMode,
    auditSummary: `Dispatched official ${org.code} communication "${input.subject.trim()}" to ${recipients.length} member(s).`,
  });

  recordOrganizationActivity(
    orgId,
    { name: actor.name, role: roleIdToAuditRole(actor.role) },
    'Official Email Sent',
    `Sent "${input.subject.trim()}" to ${recipients.length} ${org.code} member(s) (${sentCount} sent, ${failedOutcomes.length} failed).`,
  );

  return {
    batchId,
    totalRecipients: recipients.length,
    sentCount,
    failedCount: failedOutcomes.length,
    deliveryMode,
    note: relayRes.note,
  };
}
