import 'server-only';

import {
  mapHierarchyTierToLeadershipRole,
  partitionOrganizationPeople,
} from '@/lib/organizations-helpers';
import {
  sanitizeOrganizationBundleForViewer,
  sanitizeOrganizationForViewer,
} from '@/lib/privacy';
import { createSupabaseServerClient } from '@/lib/supabase/server';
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

export async function listOrganizationsFromSupabase(
  viewer?: UserAccount | null,
): Promise<OrganizationRecord[]> {
  const supabase = await createSupabaseServerClient();

  const [orgsRes, membersRes, domainsRes, submissionsRes, eventsRes] =
    await Promise.all([
      supabase.from('organizations_safe').select('*').order('name'),
      supabase
        .from('organization_members_safe')
        .select('organization_id, leadership_role, status, approval_status'),
      supabase
        .from('organization_domains')
        .select('organization_id, approval_status'),
      supabase
        .from('organization_submissions')
        .select('organization_id, status'),
      supabase.from('events').select('organization_id'),
    ]);

  const memberStats = new Map<
    string,
    { leads: number; execs: number; total: number }
  >();
  for (const m of membersRes.data ?? []) {
    if (m.status === 'Removed' || m.approval_status !== 'Approved') continue;
    const prev = memberStats.get(m.organization_id) ?? {
      leads: 0,
      execs: 0,
      total: 0,
    };
    prev.total += 1;
    if (
      m.leadership_role === 'Main Lead' ||
      m.leadership_role === 'Co-Lead' ||
      m.leadership_role === 'Domain Lead'
    ) {
      prev.leads += 1;
    } else {
      prev.execs += 1;
    }
    memberStats.set(m.organization_id, prev);
  }

  const domainCounts = new Map<string, number>();
  for (const d of domainsRes.data ?? []) {
    if (d.approval_status === 'Approved') {
      domainCounts.set(d.organization_id, (domainCounts.get(d.organization_id) ?? 0) + 1);
    }
  }

  const subCounts = new Map<string, number>();
  for (const s of submissionsRes.data ?? []) {
    if (s.status === 'Pending Approval') {
      subCounts.set(s.organization_id, (subCounts.get(s.organization_id) ?? 0) + 1);
    }
  }

  const eventCounts = new Map<string, number>();
  for (const e of eventsRes.data ?? []) {
    if (e.organization_id) {
      eventCounts.set(e.organization_id, (eventCounts.get(e.organization_id) ?? 0) + 1);
    }
  }

  return (orgsRes.data ?? [])
    .map((row): OrganizationRecord => {
      const m = memberStats.get(row.id) ?? { leads: 0, execs: 0, total: 0 };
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
        contactPhone: row.contact_phone ?? undefined,
        location: row.location,
        foundedYear: row.founded_year,
        bannerUrl: row.banner_url ?? undefined,
        bannerFileName: row.banner_file_name ?? undefined,
        status: row.status as OrganizationStatus,
        approvalStatus: row.approval_status as OrganizationApprovalStatus,
        createdById: row.created_by_id ?? undefined,
        createdByName: row.created_by_name,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        leadsCount: m.leads,
        domainsCount: domainCounts.get(row.id) ?? 0,
        executivesCount: m.execs,
        studentsCount: m.execs,
        membersCount: m.total,
        pendingSubmissionsCount: subCounts.get(row.id) ?? 0,
        eventsCount: eventCounts.get(row.id) ?? 0,
      };
    })
    .map((org) => sanitizeOrganizationForViewer(org, viewer));
}

export async function getOrganizationBundleFromSupabase(
  orgId: string,
  viewer?: UserAccount | null,
): Promise<OrganizationDetailBundle | null> {
  const supabase = await createSupabaseServerClient();

  const [orgRes, domainsRes, membersRes, submissionsRes, invitationsRes, activitiesRes, eventsRes] =
    await Promise.all([
      supabase.from('organizations_safe').select('*').eq('id', orgId).maybeSingle(),
      supabase.from('organization_domains').select('*').eq('organization_id', orgId).order('name'),
      supabase.from('organization_members_safe').select('*').eq('organization_id', orgId).order('name'),
      supabase.from('organization_submissions').select('*').eq('organization_id', orgId).order('submitted_at', { ascending: false }),
      supabase.from('organization_invitations').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }),
      supabase.from('organization_activities').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(40),
      supabase.from('events').select('*').eq('organization_id', orgId).order('event_date', { ascending: false }),
    ]);

  const row = orgRes.data;
  if (!row) return null;

  const members: OrganizationMember[] = (membersRes.data ?? []).map((m) => {
    const tier = m.hierarchy_tier as OrganizationHierarchyTier;
    return {
      id: m.id,
      organizationId: m.organization_id,
      userId: m.profile_id ?? undefined,
      name: m.name,
      email: m.email,
      phone: m.phone ?? undefined,
      hierarchyTier: tier,
      leadershipRole: (m.leadership_role || mapHierarchyTierToLeadershipRole(tier)) as OrganizationLeadershipRole,
      roleTitle: m.role_title,
      designation: m.designation ?? undefined,
      domainId: m.domain_id ?? undefined,
      domainName: m.domain_name ?? undefined,
      linkedinUrl: m.linkedin_url ?? undefined,
      studentId: m.student_id ?? undefined,
      departmentCode: m.department_code,
      academicYear:
        m.academic_year && [1, 2, 3, 4].includes(m.academic_year)
          ? (m.academic_year as 1 | 2 | 3 | 4)
          : undefined,
      bio: m.bio ?? undefined,
      joinedDate: m.joined_date,
      status: m.status as OrganizationMember['status'],
      approvalStatus: m.approval_status as OrganizationApprovalStatus,
      accountStatus: m.account_status as OrganizationMember['accountStatus'],
      invitationSentAt: m.invitation_sent_at ?? undefined,
      submittedById: m.submitted_by_id ?? undefined,
      submittedByName: m.submitted_by_name ?? undefined,
      reviewedByName: m.reviewed_by_name ?? undefined,
      rejectionReason: m.rejection_reason ?? undefined,
    };
  });

  const domains: OrganizationDomain[] = (domainsRes.data ?? []).map((d) => ({
    id: d.id,
    organizationId: d.organization_id,
    name: d.name,
    description: d.description,
    leadMemberId: d.lead_member_id ?? undefined,
    leadUserId: d.lead_user_id ?? undefined,
    leadName: d.lead_name ?? undefined,
    leadEmail: d.lead_email ?? undefined,
    status: d.status as OrganizationDomain['status'],
    approvalStatus: d.approval_status as OrganizationApprovalStatus,
    submittedById: d.submitted_by_id ?? undefined,
    submittedByName: d.submitted_by_name ?? undefined,
    reviewedById: d.reviewed_by_id ?? undefined,
    reviewedByName: d.reviewed_by_name ?? undefined,
    rejectionReason: d.rejection_reason ?? undefined,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  }));

  const submissions: OrganizationSubmission[] = (submissionsRes.data ?? []).map((s) => ({
    id: s.id,
    organizationId: s.organization_id,
    organizationName: row.name,
    submissionType: s.submission_type as OrganizationSubmissionType,
    targetEntityId: s.target_entity_id ?? undefined,
    title: s.title,
    summary: s.summary,
    previousPayload: (s.previous_payload as Record<string, unknown> | null) ?? undefined,
    proposedPayload: (s.proposed_payload as Record<string, unknown>) ?? {},
    status: s.status as OrganizationApprovalStatus,
    submittedById: s.submitted_by_id ?? '',
    submittedByName: s.submitted_by_name,
    submittedAt: s.submitted_at,
    reviewedById: s.reviewed_by_id ?? undefined,
    reviewedByName: s.reviewed_by_name ?? undefined,
    rejectionReason: s.rejection_reason ?? undefined,
    reviewedAt: s.reviewed_at ?? undefined,
  }));

  const activities: OrganizationActivityLog[] = (activitiesRes.data ?? []).map((a) => ({
    id: a.id,
    organizationId: a.organization_id,
    actorName: a.actor_name,
    actorRole: a.actor_role as AuditActorRole,
    action: a.action,
    summary: a.summary,
    createdAt: a.created_at,
  }));

  const partitioned = partitionOrganizationPeople(members);
  const org: OrganizationRecord = {
    id: row.id,
    code: row.code,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    category: row.category,
    departmentScope: row.department_scope,
    facultyAdvisor: row.faculty_advisor,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone ?? undefined,
    location: row.location,
    foundedYear: row.founded_year,
    bannerUrl: row.banner_url ?? undefined,
    bannerFileName: row.banner_file_name ?? undefined,
    status: row.status as OrganizationStatus,
    approvalStatus: row.approval_status as OrganizationApprovalStatus,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    leadsCount: partitioned.leads.length,
    domainsCount: domains.filter((d) => d.approvalStatus === 'Approved').length,
    executivesCount: partitioned.executives.length,
    studentsCount: partitioned.executives.length,
    membersCount: partitioned.leads.length + partitioned.executives.length,
    pendingSubmissionsCount: submissions.filter((s) => s.status === 'Pending Approval').length,
    eventsCount: (eventsRes.data ?? []).length,
  };

  const events: EventRecord[] = (eventsRes.data ?? []).map((e) => ({
    id: e.id,
    eventCode: e.event_code,
    name: e.name,
    description: e.description,
    category: e.category as EventRecord['category'],
    eventType: e.event_type as EventRecord['eventType'],
    status: e.status as EventRecord['status'],
    departmentCode: e.department_code ?? undefined,
    eligibleDepartments: e.eligible_departments ?? [],
    organizationId: e.organization_id ?? undefined,
    organizationName: row.name,
    associationName: e.association_name ?? row.name,
    eligibleBranches: e.eligible_branches ?? [],
    eligibilityMode: e.eligibility_mode as EventRecord['eligibilityMode'],
    eligibilityNotes: e.eligibility_notes ?? undefined,
    posterUrl: e.poster_url ?? undefined,
    posterFileName: e.poster_file_name ?? undefined,
    eventDate: e.event_date,
    startTime: e.start_time,
    endTime: e.end_time,
    venue: e.venue,
    registrationOpenDate: e.registration_open_date,
    registrationCloseDate: e.registration_close_date,
    maxCapacity: e.max_capacity,
    requireApproval: e.require_approval,
    organizerName: e.organizer_name,
    organizerEmail: e.organizer_email,
    primaryOrganizerUserId: e.primary_organizer_user_id ?? undefined,
    primaryOrganizerMemberId: e.primary_organizer_member_id ?? undefined,
    contactInfo: e.contact_info,
    instructions: e.instructions ?? undefined,
    assignedAdminIds: e.assigned_admin_ids ?? [],
    assignedAdminNames: e.assigned_admin_names ?? [],
    certificateEligibilityRule: e.certificate_eligibility_rule as EventRecord['certificateEligibilityRule'],
    defaultCertificateTemplateId: e.default_certificate_template_id ?? undefined,
    customFields: Array.isArray(e.custom_fields) ? (e.custom_fields as unknown as EventRecord['customFields']) : [],
    reminderConfig: (e.reminder_config as unknown as EventRecord['reminderConfig']) ?? {
      hours24: true,
      hours2: true,
      onRegistrationOpen: true,
    },
    publishedAt: e.published_at ?? undefined,
    cancelledReason: e.cancelled_reason ?? undefined,
    createdById: e.created_by_id ?? undefined,
    createdByName: e.created_by_name,
    createdAt: e.created_at,
    updatedAt: e.updated_at,
  }));

  const invitations: OrganizationInvitation[] = (invitationsRes.data ?? []).map((inv) => ({
    id: inv.id,
    organizationId: inv.organization_id,
    organizationName: row.name,
    memberId: inv.member_id ?? undefined,
    userId: inv.profile_id ?? undefined,
    name: inv.name,
    email: inv.email,
    leadershipRole: inv.leadership_role as OrganizationLeadershipRole,
    domainId: inv.domain_id ?? undefined,
    domainName: inv.domain_name ?? undefined,
    status: inv.status as OrganizationInvitation['status'],
    expiresAt: inv.expires_at,
    invitedByName: inv.invited_by_name,
    createdAt: inv.created_at,
    acceptedAt: inv.accepted_at ?? undefined,
  }));

  const bundle: OrganizationDetailBundle = {
    organization: org,
    leads: partitioned.leads,
    executives: partitioned.executives,
    members: partitioned.orderedAll,
    domains,
    submissions,
    invitations,
    events,
    activities,
  };

  return sanitizeOrganizationBundleForViewer(bundle, viewer);
}
