import 'server-only';

import crypto from 'node:crypto';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import {
  mapHierarchyTierToLeadershipRole,
  mapLeadershipRoleToHierarchyTier,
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
  getOrganizationBundleFromSupabase,
  listOrganizationsFromSupabase,
} from '@/lib/queries/organizations';
import { listEventsFromSupabase } from '@/lib/queries/events';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { inviteUserViaSupabaseAuth } from '@/lib/supabase/auth';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import {
  appendBuildXNotificationAndAuditInSupabaseAction,
  recordPersonalizedEmailBatchLogInSupabaseAction,
} from '@/lib/actions/supabase-state';
import type {
  AuditActorRole,
  EventRecord,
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
import type { Database, Json } from '@/types/database';

function nowStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

async function recordOrgActivitySupabase(
  orgId: string,
  actorName: string,
  actorRole: AuditActorRole,
  action: string,
  summary: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from('organization_activities').insert({
    id: makeUid('oact'),
    organization_id: orgId,
    actor_name: actorName,
    actor_role: actorRole,
    action,
    summary,
  });
}

export async function listOrganizationsSupabaseAction(
  viewer?: UserAccount | null,
): Promise<OrganizationRecord[]> {
  return listOrganizationsFromSupabase(viewer);
}

export async function getOrganizationByIdSupabaseAction(
  orgId: string,
  viewer?: UserAccount | null,
): Promise<OrganizationRecord | null> {
  if (viewer && !canViewOrganization(viewer, orgId)) return null;
  const all = await listOrganizationsFromSupabase(viewer);
  return all.find((o) => o.id === orgId) ?? null;
}

export async function listOrganizationEventsSupabaseAction(
  orgId: string,
  viewer: UserAccount,
): Promise<EventRecord[]> {
  const events = await listEventsFromSupabase(viewer);
  return events.filter((e) => e.organizationId === orgId);
}

export async function getOrganizationBundleSupabaseAction(
  orgId: string,
  viewer?: UserAccount | null,
): Promise<OrganizationDetailBundle | null> {
  if (viewer && !canViewOrganization(viewer, orgId)) return null;
  return getOrganizationBundleFromSupabase(orgId, viewer);
}

export async function createOrganizationInSupabaseAction(
  input: {
    code: string;
    name: string;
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
  },
  actor: UserAccount,
): Promise<OrganizationRecord> {
  if (!canCreateOrganization(actor)) {
    throw new Error('Only Super Admin accounts can create organizations.');
  }
  const validation = validateOrganizationInput(input);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors)[0] || 'Invalid organization details.');
  }

  const supabase = await createSupabaseServerClient();
  const cleanCode = input.code.trim().toUpperCase();
  const { data: dup } = await supabase
    .from('organizations')
    .select('id')
    .eq('code', cleanCode)
    .maybeSingle();
  if (dup) throw new Error(`An organization with code "${cleanCode}" already exists.`);

  const orgId = `org-${cleanCode.toLowerCase()}-${Date.now().toString(36)}`;
  const { error } = await supabase.from('organizations').insert({
    id: orgId,
    code: cleanCode,
    name: input.name.trim(),
    tagline: input.tagline?.trim() ?? '',
    description: input.description.trim(),
    category: input.category.trim(),
    department_scope: input.departmentScope?.trim() || 'All Departments',
    faculty_advisor: input.facultyAdvisor?.trim() ?? '',
    contact_email: input.contactEmail.trim().toLowerCase(),
    contact_phone: input.contactPhone.trim(),
    location: input.location?.trim() || 'Main Campus',
    founded_year: Number(input.foundedYear ?? 2025),
    banner_url: input.bannerUrl?.trim() || null,
    banner_file_name: input.bannerFileName?.trim() || null,
    status: input.status ?? 'Active',
    approval_status: 'Approved',
    created_by_id: actor.id,
    created_by_name: actor.name,
  });
  if (error) throw new Error(error.message);

  await recordOrgActivitySupabase(
    orgId,
    actor.name,
    roleIdToAuditRole(actor.role),
    'Organization Created',
    `Created organization ${input.name.trim()} (${cleanCode}).`,
  );

  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
    action: 'Organization Updated',
    summary: `Created student organization ${input.name.trim()} (${cleanCode}).`,
    affectedEntity: input.name.trim(),
    notification: {
      title: `New Organization: ${input.name.trim()}`,
      description: `${input.name.trim()} (${cleanCode}) added to BuildX Organizations.`,
      targetRoute: `/organizations/${orgId}`,
    },
    activityAction: 'created organization',
    activityTarget: input.name.trim(),
  });

  const created = await getOrganizationByIdSupabaseAction(orgId, actor);
  if (!created) throw new Error('Organization created but failed to reload.');
  return created;
}

export async function updateOrganizationInSupabaseAction(
  orgId: string,
  input: Partial<{
    code: string;
    name: string;
    tagline: string;
    description: string;
    category: string;
    departmentScope: string;
    facultyAdvisor: string;
    contactEmail: string;
    contactPhone: string;
    location: string;
    foundedYear: number;
    bannerUrl: string;
    bannerFileName: string;
    status: OrganizationStatus;
  }>,
  actor: UserAccount,
): Promise<{ organization?: OrganizationRecord; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', orgId)
    .maybeSingle();
  if (!existing) throw new Error('Organization not found.');

  if (canManageOrganizationDirect(actor, orgId)) {
    const payload: Database['public']['Tables']['organizations']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    if (input.name !== undefined) payload.name = input.name.trim();
    if (input.tagline !== undefined) payload.tagline = input.tagline.trim();
    if (input.description !== undefined) payload.description = input.description.trim();
    if (input.category !== undefined) payload.category = input.category.trim();
    if (input.departmentScope !== undefined) payload.department_scope = input.departmentScope.trim();
    if (input.facultyAdvisor !== undefined) payload.faculty_advisor = input.facultyAdvisor.trim();
    if (input.contactEmail !== undefined) payload.contact_email = input.contactEmail.trim().toLowerCase();
    if (input.contactPhone !== undefined) payload.contact_phone = input.contactPhone.trim();
    if (input.location !== undefined) payload.location = input.location.trim();
    if (input.foundedYear !== undefined) payload.founded_year = Number(input.foundedYear);
    if (input.bannerUrl !== undefined) payload.banner_url = input.bannerUrl || null;
    if (input.bannerFileName !== undefined) payload.banner_file_name = input.bannerFileName || null;
    if (input.status !== undefined) payload.status = input.status;

    const { error } = await supabase.from('organizations').update(payload).eq('id', orgId);
    if (error) throw new Error(error.message);

    await recordOrgActivitySupabase(
      orgId,
      actor.name,
      roleIdToAuditRole(actor.role),
      'Organization Updated',
      `Updated profile for ${input.name?.trim() ?? existing.name}.`,
    );

    const updated = await getOrganizationByIdSupabaseAction(orgId, actor);
    return { organization: updated ?? undefined };
  }

  if (!canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to update this organization.');
  }

  const stamp = nowStamp();
  const subId = makeUid('osub');
  const { data: subRow, error } = await supabase
    .from('organization_submissions')
    .insert({
      id: subId,
      organization_id: orgId,
      submission_type: 'org_update',
      target_entity_id: orgId,
      title: `Profile update · ${existing.name}`,
      summary: 'Organization Lead submitted profile changes for Super Admin approval.',
      previous_payload: existing as unknown as Json,
      proposed_payload: input as unknown as Json,
      status: 'Pending Approval',
      submitted_by_id: actor.id,
      submitted_by_name: actor.name,
      submitted_at: stamp,
    })
    .select('*')
    .single();
  if (error || !subRow) throw new Error(error?.message || 'Failed to submit change.');

  return {
    submission: {
      id: subRow.id,
      organizationId: subRow.organization_id,
      organizationName: existing.name,
      submissionType: subRow.submission_type as OrganizationSubmissionType,
      targetEntityId: subRow.target_entity_id ?? undefined,
      title: subRow.title,
      summary: subRow.summary,
      previousPayload: (subRow.previous_payload as Record<string, unknown> | null) ?? undefined,
      proposedPayload: (subRow.proposed_payload as Record<string, unknown>) ?? {},
      status: subRow.status as OrganizationApprovalStatus,
      submittedById: subRow.submitted_by_id ?? undefined,
      submittedByName: subRow.submitted_by_name,
      submittedAt: subRow.submitted_at,
    },
  };
}

export async function createOrSubmitDomainInSupabaseAction(
  orgId: string,
  input: { name: string; description: string; status?: 'Active' | 'Inactive'; leadMemberId?: string },
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ domain?: OrganizationDomain; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: orgRow } = await supabase
    .from('organizations')
    .select('id, name')
    .eq('id', orgId)
    .maybeSingle();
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
  const { data: dup } = await supabase
    .from('organization_domains')
    .select('id')
    .eq('organization_id', orgId)
    .ilike('name', cleanName)
    .maybeSingle();
  if (dup) throw new Error(`A domain named "${cleanName}" already exists in this organization.`);

  let leadMember: { id: string; profile_id: string | null; name: string; email: string } | null = null;
  if (input.leadMemberId?.trim()) {
    const { data: mRow } = await supabase
      .from('organization_members')
      .select('id, profile_id, name, email')
      .eq('id', input.leadMemberId.trim())
      .eq('organization_id', orgId)
      .maybeSingle();
    if (!mRow) throw new Error('Selected domain lead member does not belong to this organization.');
    leadMember = mRow;
  }

  const stamp = nowStamp();
  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const proposedPayload = {
      name: cleanName,
      description: cleanDesc,
      status: input.status ?? 'Active',
      leadMemberId: leadMember?.id,
      leadUserId: leadMember?.profile_id ?? undefined,
      leadName: leadMember?.name,
      leadEmail: leadMember?.email,
    };
    const { data: subRow, error } = await supabase
      .from('organization_submissions')
      .insert({
        id: makeUid('osub'),
        organization_id: orgId,
        submission_type: 'domain_create',
        title: `New Domain: ${cleanName}`,
        summary: `${actor.name} proposed creating domain "${cleanName}".`,
        proposed_payload: proposedPayload as unknown as Json,
        status: subStatus,
        submitted_by_id: actor.id,
        submitted_by_name: actor.name,
        submitted_at: stamp,
      })
      .select('*')
      .single();
    if (error || !subRow) throw new Error(error?.message || 'Submission failed.');
    return {
      submission: {
        id: subRow.id,
        organizationId: orgId,
        organizationName: orgRow.name,
        submissionType: 'domain_create',
        title: subRow.title,
        summary: subRow.summary,
        proposedPayload,
        status: subStatus,
        submittedById: actor.id,
        submittedByName: actor.name,
        submittedAt: stamp,
      },
    };
  }

  const domId = makeUid('dom');
  const { data: domRow, error } = await supabase
    .from('organization_domains')
    .insert({
      id: domId,
      organization_id: orgId,
      name: cleanName,
      description: cleanDesc,
      lead_member_id: leadMember?.id ?? null,
      lead_user_id: leadMember?.profile_id ?? null,
      lead_name: leadMember?.name ?? null,
      lead_email: leadMember?.email ?? null,
      status: input.status ?? 'Active',
      approval_status: 'Approved',
      submitted_by_id: actor.id,
      submitted_by_name: actor.name,
      reviewed_by_id: actor.id,
      reviewed_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !domRow) throw new Error(error?.message || 'Domain creation failed.');

  await recordOrgActivitySupabase(
    orgId,
    actor.name,
    roleIdToAuditRole(actor.role),
    'Domain Created',
    `Created domain "${cleanName}".`,
  );

  return {
    domain: {
      id: domRow.id,
      organizationId: domRow.organization_id,
      name: domRow.name,
      description: domRow.description,
      leadMemberId: domRow.lead_member_id ?? undefined,
      leadUserId: domRow.lead_user_id ?? undefined,
      leadName: domRow.lead_name ?? undefined,
      leadEmail: domRow.lead_email ?? undefined,
      status: domRow.status as 'Active' | 'Inactive',
      approvalStatus: domRow.approval_status as OrganizationApprovalStatus,
      createdAt: domRow.created_at,
      updatedAt: domRow.updated_at,
    },
  };
}

export async function updateOrSubmitDomainInSupabaseAction(
  orgId: string,
  domainId: string,
  input: Partial<{ name: string; description: string; status: 'Active' | 'Inactive'; leadMemberId: string }>,
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ domain?: OrganizationDomain; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('organization_domains')
    .select('*')
    .eq('id', domainId)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (!existing) throw new Error('Domain not found.');

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied to update domains.');
  }

  let leadInfo: { id: string; profile_id: string | null; name: string; email: string } | null = null;
  if (input.leadMemberId?.trim()) {
    const { data: mRow } = await supabase
      .from('organization_members')
      .select('id, profile_id, name, email')
      .eq('id', input.leadMemberId.trim())
      .eq('organization_id', orgId)
      .maybeSingle();
    if (!mRow) throw new Error('Selected domain lead member does not belong to this organization.');
    leadInfo = mRow;
  }

  const stamp = nowStamp();
  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const proposed = {
      name: input.name?.trim() ?? existing.name,
      description: input.description?.trim() ?? existing.description,
      status: input.status ?? existing.status,
      leadMemberId: leadInfo ? leadInfo.id : existing.lead_member_id,
      leadName: leadInfo ? leadInfo.name : existing.lead_name,
      leadEmail: leadInfo ? leadInfo.email : existing.lead_email,
    };
    const { data: subRow, error } = await supabase
      .from('organization_submissions')
      .insert({
        id: makeUid('osub'),
        organization_id: orgId,
        submission_type: 'domain_update',
        target_entity_id: domainId,
        title: `Update Domain: ${proposed.name}`,
        summary: `${actor.name} submitted updates to domain "${existing.name}".`,
        previous_payload: existing as unknown as Json,
        proposed_payload: proposed as unknown as Json,
        status: subStatus,
        submitted_by_id: actor.id,
        submitted_by_name: actor.name,
        submitted_at: stamp,
      })
      .select('*')
      .single();
    if (error || !subRow) throw new Error(error?.message || 'Submission failed.');
    return {
      submission: {
        id: subRow.id,
        organizationId: orgId,
        submissionType: 'domain_update',
        targetEntityId: domainId,
        title: subRow.title,
        summary: subRow.summary,
        previousPayload: existing as unknown as Record<string, unknown>,
        proposedPayload: proposed,
        status: subStatus,
        submittedById: actor.id,
        submittedByName: actor.name,
        submittedAt: stamp,
      },
    };
  }

  const { data: updated, error } = await supabase
    .from('organization_domains')
    .update({
      name: input.name?.trim() ?? existing.name,
      description: input.description?.trim() ?? existing.description,
      status: input.status ?? existing.status,
      lead_member_id: leadInfo ? leadInfo.id : input.leadMemberId === '' ? null : existing.lead_member_id,
      lead_user_id: leadInfo ? leadInfo.profile_id : input.leadMemberId === '' ? null : existing.lead_user_id,
      lead_name: leadInfo ? leadInfo.name : input.leadMemberId === '' ? null : existing.lead_name,
      lead_email: leadInfo ? leadInfo.email : input.leadMemberId === '' ? null : existing.lead_email,
      updated_at: new Date().toISOString(),
    })
    .eq('id', domainId)
    .select('*')
    .single();
  if (error || !updated) throw new Error(error?.message || 'Failed to update domain.');

  return {
    domain: {
      id: updated.id,
      organizationId: updated.organization_id,
      name: updated.name,
      description: updated.description,
      leadMemberId: updated.lead_member_id ?? undefined,
      leadUserId: updated.lead_user_id ?? undefined,
      leadName: updated.lead_name ?? undefined,
      leadEmail: updated.lead_email ?? undefined,
      status: updated.status as 'Active' | 'Inactive',
      approvalStatus: updated.approval_status as OrganizationApprovalStatus,
      createdAt: updated.created_at,
      updatedAt: updated.updated_at,
    },
  };
}

export async function addOrSubmitOrganizationMemberInSupabaseAction(
  orgId: string,
  input: {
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
  },
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ member?: OrganizationMember; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: orgRow } = await supabase
    .from('organizations')
    .select('id, name')
    .eq('id', orgId)
    .maybeSingle();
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
    const { data: domRow } = await supabase
      .from('organization_domains')
      .select('id, name')
      .eq('id', input.domainId.trim())
      .eq('organization_id', orgId)
      .maybeSingle();
    if (!domRow) throw new Error('Selected domain does not exist in this organization.');
    cleanDomainId = domRow.id;
    domainName = domRow.name;
  }

  const stamp = nowStamp();
  const today = new Date().toISOString().slice(0, 10);

  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const subType: OrganizationSubmissionType =
      leadershipRole === 'Executive Member' ? 'member_add' : 'lead_assign';
    const proposed = {
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || undefined,
      leadershipRole,
      hierarchyTier,
      roleTitle: designation,
      designation,
      domainId: cleanDomainId,
      domainName,
      linkedinUrl: input.linkedinUrl?.trim() || undefined,
      studentId: input.studentId?.trim() || undefined,
      departmentCode: input.departmentCode,
      academicYear: input.academicYear,
      bio: input.bio?.trim() || undefined,
      joinedDate: today,
      status: input.status ?? 'Active',
    };
    const { data: subRow, error } = await supabase
      .from('organization_submissions')
      .insert({
        id: makeUid('osub'),
        organization_id: orgId,
        submission_type: subType,
        title: `${leadershipRole}: ${proposed.name}`,
        summary: `${actor.name} proposed adding ${proposed.name} as ${designation}.`,
        proposed_payload: proposed as unknown as Json,
        status: subStatus,
        submitted_by_id: actor.id,
        submitted_by_name: actor.name,
        submitted_at: stamp,
      })
      .select('*')
      .single();
    if (error || !subRow) throw new Error(error?.message || 'Submission failed.');
    return {
      submission: {
        id: subRow.id,
        organizationId: orgId,
        organizationName: orgRow.name,
        submissionType: subType,
        title: subRow.title,
        summary: subRow.summary,
        proposedPayload: proposed,
        status: subStatus,
        submittedById: actor.id,
        submittedByName: actor.name,
        submittedAt: stamp,
      },
    };
  }

  const memId = makeUid('omem');
  const { data: created, error } = await supabase
    .from('organization_members')
    .insert({
      id: memId,
      organization_id: orgId,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || null,
      hierarchy_tier: hierarchyTier,
      leadership_role: leadershipRole,
      role_title: designation,
      designation,
      domain_id: cleanDomainId ?? null,
      domain_name: domainName ?? null,
      linkedin_url: input.linkedinUrl?.trim() || null,
      student_id: input.studentId?.trim() || null,
      department_code: input.departmentCode,
      academic_year: input.academicYear ?? null,
      bio: input.bio?.trim() || null,
      joined_date: today,
      status: input.status ?? 'Active',
      approval_status: 'Approved',
      account_status: 'Not Invited',
      submitted_by_id: actor.id,
      submitted_by_name: actor.name,
      reviewed_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !created) throw new Error(error?.message || 'Failed to add member.');

  await recordOrgActivitySupabase(
    orgId,
    actor.name,
    roleIdToAuditRole(actor.role),
    'Member Added',
    `Added ${created.name} as ${designation}.`,
  );

  return {
    member: {
      id: created.id,
      organizationId: created.organization_id,
      name: created.name,
      email: created.email,
      phone: actor.role === 'super_admin' ? created.phone ?? undefined : undefined,
      hierarchyTier,
      leadershipRole,
      roleTitle: created.role_title,
      designation: created.designation ?? undefined,
      domainId: created.domain_id ?? undefined,
      domainName: created.domain_name ?? undefined,
      linkedinUrl: created.linkedin_url ?? undefined,
      studentId: created.student_id ?? undefined,
      departmentCode: created.department_code,
      academicYear:
        created.academic_year && [1, 2, 3, 4].includes(created.academic_year)
          ? (created.academic_year as 1 | 2 | 3 | 4)
          : undefined,
      bio: created.bio ?? undefined,
      joinedDate: created.joined_date,
      status: created.status as OrganizationMember['status'],
      approvalStatus: 'Approved',
      accountStatus: 'Not Invited',
    },
  };
}

export async function updateOrSubmitOrganizationMemberInSupabaseAction(
  orgId: string,
  memberId: string,
  input: Record<string, unknown>,
  actor: UserAccount,
  options?: { asDraft?: boolean },
): Promise<{ member?: OrganizationMember; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('organization_members')
    .select('*')
    .eq('id', memberId)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (!existing) throw new Error('Organization member not found.');

  const isDirect = canManageOrganizationDirect(actor, orgId) && !options?.asDraft;
  if (!canManageOrganizationDirect(actor, orgId) && !canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied.');
  }

  const stamp = nowStamp();
  if (!isDirect) {
    const subStatus: OrganizationApprovalStatus = options?.asDraft ? 'Draft' : 'Pending Approval';
    const { data: subRow, error } = await supabase
      .from('organization_submissions')
      .insert({
        id: makeUid('osub'),
        organization_id: orgId,
        submission_type: 'member_update',
        target_entity_id: memberId,
        title: `Update Member: ${String(input.name ?? existing.name)}`,
        summary: `${actor.name} submitted updates for ${existing.name}.`,
        previous_payload: existing as unknown as Json,
        proposed_payload: input as unknown as Json,
        status: subStatus,
        submitted_by_id: actor.id,
        submitted_by_name: actor.name,
        submitted_at: stamp,
      })
      .select('*')
      .single();
    if (error || !subRow) throw new Error(error?.message || 'Submission failed.');
    return {
      submission: {
        id: subRow.id,
        organizationId: orgId,
        submissionType: 'member_update',
        targetEntityId: memberId,
        title: subRow.title,
        summary: subRow.summary,
        previousPayload: existing as unknown as Record<string, unknown>,
        proposedPayload: input,
        status: subStatus,
        submittedById: actor.id,
        submittedByName: actor.name,
        submittedAt: stamp,
      },
    };
  }

  const patchPayload: Database['public']['Tables']['organization_members']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (typeof input.name === 'string') patchPayload.name = input.name.trim();
  if (typeof input.email === 'string') patchPayload.email = input.email.trim().toLowerCase();
  if (typeof input.phone === 'string') patchPayload.phone = input.phone.trim();
  if (typeof input.leadershipRole === 'string') {
    patchPayload.leadership_role = input.leadershipRole;
    patchPayload.hierarchy_tier = mapLeadershipRoleToHierarchyTier(
      input.leadershipRole as OrganizationLeadershipRole,
    );
  }
  if (typeof input.designation === 'string') {
    patchPayload.designation = input.designation.trim();
    patchPayload.role_title = input.designation.trim();
  }
  if (typeof input.departmentCode === 'string') patchPayload.department_code = input.departmentCode;
  if (typeof input.status === 'string') patchPayload.status = input.status;

  const { data: updated, error } = await supabase
    .from('organization_members')
    .update(patchPayload)
    .eq('id', memberId)
    .select('*')
    .single();
  if (error || !updated) throw new Error(error?.message || 'Update failed.');

  return {
    member: {
      id: updated.id,
      organizationId: updated.organization_id,
      name: updated.name,
      email: updated.email,
      phone: actor.role === 'super_admin' ? updated.phone ?? undefined : undefined,
      hierarchyTier: updated.hierarchy_tier as OrganizationHierarchyTier,
      leadershipRole: updated.leadership_role as OrganizationLeadershipRole,
      roleTitle: updated.role_title,
      designation: updated.designation ?? undefined,
      domainId: updated.domain_id ?? undefined,
      domainName: updated.domain_name ?? undefined,
      departmentCode: updated.department_code,
      joinedDate: updated.joined_date,
      status: updated.status as OrganizationMember['status'],
      approvalStatus: updated.approval_status as OrganizationApprovalStatus,
    },
  };
}

export async function removeOrSubmitOrganizationMemberInSupabaseAction(
  orgId: string,
  memberId: string,
  actor: UserAccount,
  reason?: string,
): Promise<{ removed?: boolean; submission?: OrganizationSubmission }> {
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('organization_members')
    .select('*')
    .eq('id', memberId)
    .eq('organization_id', orgId)
    .maybeSingle();
  if (!existing) throw new Error('Organization member not found.');

  if (canManageOrganizationDirect(actor, orgId)) {
    const { error } = await supabase
      .from('organization_members')
      .update({ status: 'Removed', updated_at: new Date().toISOString() })
      .eq('id', memberId);
    if (error) throw new Error(error.message);
    return { removed: true };
  }

  if (!canSubmitOrganizationChanges(actor, orgId)) {
    throw new Error('Permission denied.');
  }

  const stamp = nowStamp();
  const { data: subRow, error } = await supabase
    .from('organization_submissions')
    .insert({
      id: makeUid('osub'),
      organization_id: orgId,
      submission_type: 'member_remove',
      target_entity_id: memberId,
      title: `Remove Member: ${existing.name}`,
      summary: reason?.trim() || `${actor.name} requested member removal for ${existing.name}.`,
      previous_payload: existing as unknown as Json,
      proposed_payload: { status: 'Removed', reason: reason?.trim() ?? '' } as unknown as Json,
      status: 'Pending Approval',
      submitted_by_id: actor.id,
      submitted_by_name: actor.name,
      submitted_at: stamp,
    })
    .select('*')
    .single();
  if (error || !subRow) throw new Error(error?.message || 'Submission failed.');
  return {
    submission: {
      id: subRow.id,
      organizationId: orgId,
      submissionType: 'member_remove',
      targetEntityId: memberId,
      title: subRow.title,
      summary: subRow.summary,
      proposedPayload: { status: 'Removed' },
      status: 'Pending Approval',
      submittedById: actor.id,
      submittedByName: actor.name,
      submittedAt: stamp,
    },
  };
}

export async function listOrganizationSubmissionsSupabaseAction(
  viewer: UserAccount,
  filters?: { organizationId?: string; status?: OrganizationApprovalStatus | 'All' },
): Promise<OrganizationSubmission[]> {
  if (
    viewer.role !== 'super_admin' &&
    viewer.role !== 'organization_lead' &&
    viewer.role !== 'domain_lead'
  ) {
    return [];
  }
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('organization_submissions')
    .select('*, organizations(name)')
    .order('submitted_at', { ascending: false });

  if (viewer.role === 'organization_lead' || viewer.role === 'domain_lead') {
    if (!viewer.organizationId) return [];
    query = query.eq('organization_id', viewer.organizationId);
  } else if (filters?.organizationId) {
    query = query.eq('organization_id', filters.organizationId);
  }

  if (filters?.status && filters.status !== 'All') {
    query = query.eq('status', filters.status);
  }

  const { data } = await query;
  return (data ?? []).map((s) => ({
    id: s.id,
    organizationId: s.organization_id,
    organizationName: (s as unknown as { organizations?: { name?: string } }).organizations?.name,
    submissionType: s.submission_type as OrganizationSubmissionType,
    targetEntityId: s.target_entity_id ?? undefined,
    title: s.title,
    summary: s.summary,
    previousPayload: (s.previous_payload as Record<string, unknown> | null) ?? undefined,
    proposedPayload: (s.proposed_payload as Record<string, unknown>) ?? {},
    status: s.status as OrganizationApprovalStatus,
    submittedById: s.submitted_by_id ?? undefined,
    submittedByName: s.submitted_by_name,
    submittedAt: s.submitted_at,
    reviewedById: s.reviewed_by_id ?? undefined,
    reviewedByName: s.reviewed_by_name ?? undefined,
    rejectionReason: s.rejection_reason ?? undefined,
    reviewedAt: s.reviewed_at ?? undefined,
  }));
}

export async function reviewOrganizationSubmissionInSupabaseAction(
  input: { submissionId: string; decision: 'Approved' | 'Rejected'; reason?: string },
  actor: UserAccount,
): Promise<OrganizationSubmission> {
  if (!canApproveOrganizationSubmissions(actor)) {
    throw new Error('Only Super Admin accounts can approve or reject organization submissions.');
  }
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase
    .from('organization_submissions')
    .select('*, organizations(name)')
    .eq('id', input.submissionId)
    .maybeSingle();
  if (!row) throw new Error('Submission not found.');
  if (row.status === 'Approved' || row.status === 'Rejected') {
    throw new Error(`Submission has already been ${row.status.toLowerCase()}.`);
  }
  if (row.submitted_by_id && row.submitted_by_id === actor.id) {
    throw new Error('Self-approval is not allowed. Another Super Admin must review this submission.');
  }
  if (input.decision === 'Rejected' && !input.reason?.trim()) {
    throw new Error('A rejection reason is required when rejecting a submission.');
  }

  const stamp = nowStamp();
  const proposed = (row.proposed_payload ?? {}) as Record<string, unknown>;

  if (input.decision === 'Approved') {
    if (row.submission_type === 'domain_create') {
      await supabase.from('organization_domains').insert({
        id: makeUid('dom'),
        organization_id: row.organization_id,
        name: String(proposed.name ?? 'Domain'),
        description: String(proposed.description ?? ''),
        lead_member_id: proposed.leadMemberId ? String(proposed.leadMemberId) : null,
        lead_user_id: proposed.leadUserId ? String(proposed.leadUserId) : null,
        lead_name: proposed.leadName ? String(proposed.leadName) : null,
        lead_email: proposed.leadEmail ? String(proposed.leadEmail) : null,
        status: proposed.status === 'Inactive' ? 'Inactive' : 'Active',
        approval_status: 'Approved',
        submitted_by_id: row.submitted_by_id,
        submitted_by_name: row.submitted_by_name,
        reviewed_by_id: actor.id,
        reviewed_by_name: actor.name,
      });
    } else if (row.submission_type === 'domain_update' && row.target_entity_id) {
      await supabase
        .from('organization_domains')
        .update({
          name: String(proposed.name ?? ''),
          description: String(proposed.description ?? ''),
          status: proposed.status === 'Inactive' ? 'Inactive' : 'Active',
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.target_entity_id);
    } else if (row.submission_type === 'member_add' || row.submission_type === 'lead_assign') {
      const leadershipRole = (proposed.leadershipRole ?? 'Executive Member') as OrganizationLeadershipRole;
      await supabase.from('organization_members').insert({
        id: makeUid('omem'),
        organization_id: row.organization_id,
        name: String(proposed.name ?? ''),
        email: String(proposed.email ?? '').toLowerCase(),
        phone: proposed.phone ? String(proposed.phone) : null,
        hierarchy_tier: mapLeadershipRoleToHierarchyTier(leadershipRole),
        leadership_role: leadershipRole,
        role_title: String(proposed.roleTitle ?? leadershipRole),
        designation: String(proposed.designation ?? proposed.roleTitle ?? leadershipRole),
        domain_id: proposed.domainId ? String(proposed.domainId) : null,
        domain_name: proposed.domainName ? String(proposed.domainName) : null,
        linkedin_url: proposed.linkedinUrl ? String(proposed.linkedinUrl) : null,
        student_id: proposed.studentId ? String(proposed.studentId) : null,
        department_code: String(proposed.departmentCode ?? 'CSE'),
        academic_year: typeof proposed.academicYear === 'number' ? proposed.academicYear : null,
        bio: proposed.bio ? String(proposed.bio) : null,
        joined_date: String(proposed.joinedDate ?? new Date().toISOString().slice(0, 10)),
        status: proposed.status === 'Inactive' ? 'Inactive' : 'Active',
        approval_status: 'Approved',
        account_status: 'Not Invited',
        submitted_by_id: row.submitted_by_id,
        submitted_by_name: row.submitted_by_name,
        reviewed_by_name: actor.name,
      });
    } else if (row.submission_type === 'member_remove' && row.target_entity_id) {
      await supabase
        .from('organization_members')
        .update({ status: 'Removed', updated_at: new Date().toISOString() })
        .eq('id', row.target_entity_id);
    } else if (row.submission_type === 'member_update' && row.target_entity_id) {
      await supabase
        .from('organization_members')
        .update({
          name: typeof proposed.name === 'string' ? proposed.name : undefined,
          designation: typeof proposed.designation === 'string' ? proposed.designation : undefined,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.target_entity_id);
    } else if (row.submission_type === 'org_update') {
      await supabase
        .from('organizations')
        .update({
          tagline: typeof proposed.tagline === 'string' ? proposed.tagline : undefined,
          description: typeof proposed.description === 'string' ? proposed.description : undefined,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.organization_id);
    }
  }

  const { data: updatedSub, error } = await supabase
    .from('organization_submissions')
    .update({
      status: input.decision,
      reviewed_by_id: actor.id,
      reviewed_by_name: actor.name,
      rejection_reason: input.decision === 'Rejected' ? input.reason?.trim() ?? null : null,
      reviewed_at: stamp,
    })
    .eq('id', input.submissionId)
    .select('*')
    .single();
  if (error || !updatedSub) throw new Error(error?.message || 'Failed to review submission.');

  await recordOrgActivitySupabase(
    row.organization_id,
    actor.name,
    roleIdToAuditRole(actor.role),
    `Submission ${input.decision}`,
    `${actor.name} marked "${row.title}" as ${input.decision}.`,
  );

  return {
    id: updatedSub.id,
    organizationId: updatedSub.organization_id,
    organizationName: (row as unknown as { organizations?: { name?: string } }).organizations?.name,
    submissionType: updatedSub.submission_type as OrganizationSubmissionType,
    targetEntityId: updatedSub.target_entity_id ?? undefined,
    title: updatedSub.title,
    summary: updatedSub.summary,
    previousPayload: (updatedSub.previous_payload as Record<string, unknown> | null) ?? undefined,
    proposedPayload: (updatedSub.proposed_payload as Record<string, unknown>) ?? {},
    status: updatedSub.status as OrganizationApprovalStatus,
    submittedById: updatedSub.submitted_by_id ?? undefined,
    submittedByName: updatedSub.submitted_by_name,
    submittedAt: updatedSub.submitted_at,
    reviewedById: updatedSub.reviewed_by_id ?? undefined,
    reviewedByName: updatedSub.reviewed_by_name ?? undefined,
    rejectionReason: updatedSub.rejection_reason ?? undefined,
    reviewedAt: updatedSub.reviewed_at ?? undefined,
  };
}

export async function sendOrganizationLeadInvitationInSupabaseAction(
  input: { organizationId: string; memberId: string; baseUrl?: string },
  actor: UserAccount,
): Promise<{
  invitation: OrganizationInvitation;
  activationUrl: string;
  emailDeliveryMode: 'smtp' | 'server_queue';
  emailNote: string;
}> {
  if (actor.role !== 'super_admin') {
    throw new Error('Only Super Admin accounts can send organization lead invitations.');
  }
  const admin = createSupabaseAdminClient();
  const [orgRes, memRes] = await Promise.all([
    admin.from('organizations').select('*').eq('id', input.organizationId).maybeSingle(),
    admin
      .from('organization_members')
      .select('*')
      .eq('id', input.memberId)
      .eq('organization_id', input.organizationId)
      .maybeSingle(),
  ]);
  if (!orgRes.data) throw new Error('Organization not found.');
  if (!memRes.data) throw new Error('Organization member not found.');

  const member = memRes.data;
  const org = orgRes.data;
  const profileRole =
    member.leadership_role === 'Domain Lead' ? 'domain_lead' : 'organization_lead';
  const profileId = member.profile_id || makeUid('usr-org');

  await admin.from('profiles').upsert({
    id: profileId,
    name: member.name,
    email: member.email.toLowerCase(),
    role: profileRole,
    title: `${member.leadership_role} · ${org.name}`,
    department_code: member.department_code,
    organization_id: org.id,
    organization_name: org.name,
    domain_id: member.domain_id,
    domain_name: member.domain_name,
    student_id: member.student_id,
    phone: member.phone,
    active: true,
    has_password: false,
  });

  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const invId = makeUid('oinv');
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

  await admin.from('organization_invitations').insert({
    id: invId,
    organization_id: org.id,
    member_id: member.id,
    profile_id: profileId,
    name: member.name,
    email: member.email.toLowerCase(),
    leadership_role: member.leadership_role,
    domain_id: member.domain_id,
    domain_name: member.domain_name,
    token_hash: tokenHash,
    status: 'Pending',
    expires_at: expiresAt,
    invited_by_name: actor.name,
  });

  await admin
    .from('organization_members')
    .update({
      profile_id: profileId,
      account_status: 'Invited',
      invitation_sent_at: nowStamp(),
    })
    .eq('id', member.id);

  const activationUrl = `${(input.baseUrl ?? '').replace(/\/$/, '')}/activate/${rawToken}`;

  // Also trigger Supabase Auth invitation when email redirect is configured
  await inviteUserViaSupabaseAuth({
    profileId,
    email: member.email.toLowerCase(),
    name: member.name,
    role: profileRole,
    departmentCode: member.department_code,
    organizationId: org.id,
    organizationName: org.name,
    redirectTo: activationUrl,
  }).catch(() => undefined);

  const fullState = await loadSupabaseBuildXState(actor);
  const relayRes = await dispatchPersonalizedEmailItems(
    [
      {
        recipientName: member.name,
        recipientEmail: member.email,
        subject: `Official Invitation: ${member.leadership_role} Account · ${org.name}`,
        text: [
          `Dear ${member.name},`,
          '',
          `You have been assigned as ${member.leadership_role} for ${org.name} (${org.code}).`,
          `Activate your account here: ${activationUrl}`,
        ].join('\n'),
      },
    ],
    fullState.settings.email,
  );

  return {
    invitation: {
      id: invId,
      organizationId: org.id,
      organizationName: org.name,
      memberId: member.id,
      userId: profileId,
      name: member.name,
      email: member.email.toLowerCase(),
      leadershipRole: member.leadership_role as OrganizationLeadershipRole,
      domainId: member.domain_id ?? undefined,
      domainName: member.domain_name ?? undefined,
      status: 'Pending',
      expiresAt,
      invitedByName: actor.name,
      createdAt: new Date().toISOString(),
    },
    activationUrl,
    emailDeliveryMode: relayRes.deliveryMode,
    emailNote: relayRes.note,
  };
}

export async function inspectOrganizationInvitationTokenSupabaseAction(rawToken: string): Promise<{
  valid: boolean;
  reason?: string;
  invitation?: OrganizationInvitation;
}> {
  const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  const admin = createSupabaseAdminClient();
  const { data: row } = await admin
    .from('organization_invitations')
    .select('*, organizations(name)')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!row) return { valid: false, reason: 'Invalid or unknown activation link.' };
  const inv: OrganizationInvitation = {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: (row as unknown as { organizations?: { name?: string } }).organizations?.name,
    memberId: row.member_id ?? undefined,
    userId: row.profile_id ?? undefined,
    name: row.name,
    email: row.email,
    leadershipRole: row.leadership_role as OrganizationLeadershipRole,
    domainId: row.domain_id ?? undefined,
    domainName: row.domain_name ?? undefined,
    status: row.status as OrganizationInvitation['status'],
    expiresAt: row.expires_at,
    invitedByName: row.invited_by_name,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at ?? undefined,
  };
  if (inv.status === 'Accepted') return { valid: false, reason: 'This activation invitation has already been used.', invitation: inv };
  if (inv.status === 'Revoked') return { valid: false, reason: 'This invitation was revoked by Super Admin.', invitation: inv };
  if (inv.status === 'Expired' || new Date(inv.expiresAt).getTime() <= Date.now()) {
    return { valid: false, reason: 'This activation link has expired.', invitation: { ...inv, status: 'Expired' } };
  }
  return { valid: true, invitation: inv };
}

export async function activateOrganizationLeadAccountInSupabaseAction(input: {
  token: string;
  password: string;
}): Promise<{ user: UserAccount; invitation: OrganizationInvitation }> {
  const check = await inspectOrganizationInvitationTokenSupabaseAction(input.token);
  if (!check.valid || !check.invitation) throw new Error(check.reason ?? 'Invalid invitation link.');
  if (!input.password || input.password.trim().length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const inv = check.invitation;
  const admin = createSupabaseAdminClient();
  const role: 'organization_lead' | 'domain_lead' =
    inv.leadershipRole === 'Domain Lead' ? 'domain_lead' : 'organization_lead';
  const profileId = inv.userId || makeUid('usr-org');

  // Create or update Supabase Auth user with user's chosen password
  const { findSupabaseAuthUserByEmail } = await import('@/lib/supabase/auth');
  const existingAuthUser = await findSupabaseAuthUserByEmail(inv.email);

  let authUserId: string;
  if (existingAuthUser) {
    const { error } = await admin.auth.admin.updateUserById(existingAuthUser.id, {
      password: input.password,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);
    authUserId = existingAuthUser.id;
  } else {
    const { data: created, error } = await admin.auth.admin.createUser({
      email: inv.email.toLowerCase(),
      password: input.password,
      email_confirm: true,
      user_metadata: { name: inv.name, role, organization_id: inv.organizationId },
    });
    if (error || !created.user) throw new Error(error?.message || 'Auth activation failed.');
    authUserId = created.user.id;
  }

  const nowIso = new Date().toISOString();
  await admin.from('profiles').upsert({
    id: profileId,
    auth_user_id: authUserId,
    name: inv.name,
    email: inv.email.toLowerCase(),
    role,
    title: `${inv.leadershipRole} · ${inv.organizationName ?? inv.organizationId}`,
    organization_id: inv.organizationId,
    organization_name: inv.organizationName ?? inv.organizationId,
    domain_id: inv.domainId ?? null,
    domain_name: inv.domainName ?? null,
    active: true,
    has_password: true,
  });

  await admin
    .from('organization_invitations')
    .update({ status: 'Accepted', accepted_at: nowIso, profile_id: profileId })
    .eq('id', inv.id);

  if (inv.memberId) {
    await admin
      .from('organization_members')
      .update({ account_status: 'Activated', profile_id: profileId })
      .eq('id', inv.memberId);
  }

  const user: UserAccount = {
    id: profileId,
    name: inv.name,
    email: inv.email.toLowerCase(),
    role,
    organizationId: inv.organizationId,
    organizationName: inv.organizationName,
    domainId: inv.domainId,
    domainName: inv.domainName,
    active: true,
    hasPassword: true,
    createdAt: nowIso,
  };

  return { user, invitation: { ...inv, status: 'Accepted', acceptedAt: nowIso, userId: profileId } };
}

export async function sendOfficialOrganizationEmailsInSupabaseAction(
  orgId: string,
  input: {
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
  },
  actor: UserAccount,
): Promise<{
  batchId: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  deliveryMode: 'smtp' | 'server_queue';
  note: string;
}> {
  if (!canSendOfficialOrganizationEmails(actor)) {
    throw new Error('Only Super Admin accounts can dispatch official organization emails.');
  }
  if (!input.subject?.trim() || !input.body?.trim()) {
    throw new Error('Email subject and body are required.');
  }

  const bundle = await getOrganizationBundleFromSupabase(orgId, actor);
  if (!bundle) throw new Error('Organization not found.');

  const selectedSet = new Set(input.selectedMemberIds ?? []);
  const candidates = bundle.members.filter((m) => {
    if (m.status === 'Removed') return false;
    if (!input.allowPendingOverride && m.approvalStatus !== 'Approved') return false;
    if (input.domainId && m.domainId !== input.domainId) return false;
    if (input.academicYear && m.academicYear !== input.academicYear) return false;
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

  if (candidates.length === 0) {
    throw new Error('No eligible organization members matched the selected recipient filters.');
  }

  const fullState = await loadSupabaseBuildXState(actor);
  const items = candidates.map((m) => ({
    recipientName: m.name,
    recipientEmail: m.email,
    subject: input.subject.replace(/\{\{\s*name\s*\}\}/gi, m.name).replace(/\{\{\s*organization\s*\}\}/gi, bundle.organization.name),
    text: input.body.replace(/\{\{\s*name\s*\}\}/gi, m.name).replace(/\{\{\s*organization\s*\}\}/gi, bundle.organization.name),
  }));

  const relayRes = await dispatchPersonalizedEmailItems(items, fullState.settings.email);
  const batchId = makeUid('ebatch');

  await recordPersonalizedEmailBatchLogInSupabaseAction({
    actorUser: actor,
    subject: input.subject,
    audienceSummary: `${bundle.organization.name} (${candidates.length} members)`,
    recipients: candidates.map((c) => ({
      name: c.name,
      email: c.email,
      departmentCode: c.departmentCode,
    })),
    bodyPreview: items[0].text,
    deliveryMode: relayRes.deliveryMode,
    auditSummary: `Dispatched official email "${input.subject}" to ${candidates.length} member(s) of ${bundle.organization.name}.`,
  });

  return {
    batchId,
    totalRecipients: candidates.length,
    sentCount: relayRes.outcomes.filter((r) => r.status !== 'Failed').length,
    failedCount: relayRes.outcomes.filter((r) => r.status === 'Failed').length,
    deliveryMode: relayRes.deliveryMode,
    note: relayRes.note,
  };
}
