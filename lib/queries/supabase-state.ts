import 'server-only';

import { computeProjectSubmissionsLast6Months } from '@/lib/analytics';
import {
  createEmptyBuildXState,
  DEFAULT_PLATFORM_SETTINGS,
  SYSTEM_ROLES,
} from '@/lib/config/platform';
import {
  sanitizePrincipalForViewer,
  sanitizeStudentForViewer,
  sanitizeUserAccountForViewer,
} from '@/lib/privacy';
import { isStudentAssociatedWithProject } from '@/lib/permissions';
import { SupabaseConfigError } from '@/lib/supabase/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  AccountStatus,
  ActivityItem,
  ApprovalHistoryEntry,
  AuditActionType,
  AuditActorRole,
  AuditLogEntry,
  AuditLogScope,
  BuildXState,
  Department,
  EmailAttachmentMeta,
  EmailCampaignLog,
  EmailTemplate,
  EmailTemplateCategory,
  EventSummaryStats,
  MailMessage,
  MailRecipientRef,
  MonthlyMetric,
  NotificationItem,
  PlatformSettings,
  Principal,
  ProjectComment,
  ProjectContributor,
  ProjectDocument,
  ProjectStatus,
  ProjectSubmission,
  RoleDefinition,
  RoleId,
  Student,
  TicketSummaryStats,
  UserAccount,
} from '@/types/buildx';

export async function loadSupabaseBuildXState(
  currentUser?: UserAccount | null,
): Promise<BuildXState> {
  const empty = createEmptyBuildXState();

  if (!currentUser) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: settingsRow } = await supabase
        .from('platform_settings')
        .select('general, notifications, email, appearance')
        .eq('id', 'default')
        .maybeSingle();

      if (settingsRow) {
        const general = (settingsRow.general ?? {}) as Partial<PlatformSettings['general']>;
        return {
          ...empty,
          settings: {
            ...DEFAULT_PLATFORM_SETTINGS,
            general: { ...DEFAULT_PLATFORM_SETTINGS.general, ...general },
          },
          hasCustomPassword: true,
        };
      }
    } catch (err) {
      if (err instanceof SupabaseConfigError) {
        throw err;
      }
      // Return clean empty envelope if unauthenticated or not yet initialized
    }
    return { ...empty, hasCustomPassword: true };
  }

  const supabase = await createSupabaseServerClient();
  const isStaff = ['super_admin', 'admin', 'principal', 'hod'].includes(currentUser.role);
  const today = new Date().toISOString().slice(0, 10);

  const [
    rolesRes,
    settingsRes,
    departmentsRes,
    studentsRes,
    principalsRes,
    projectsRes,
    activitiesRes,
    notificationsRes,
    emailTemplatesRes,
    emailLogsRes,
    mailboxRes,
    auditLogsRes,
    ticketsRes,
    eventsRes,
    orgsCountRes,
    certsCountRes,
    regsCountRes,
    tasksRes,
  ] = await Promise.all([
    supabase.from('roles').select('id, name, description, permissions'),
    supabase.from('platform_settings').select('general, notifications, email, appearance').eq('id', 'default').maybeSingle(),
    supabase.from('departments').select('id, code, name, hod_name, hod_email, student_count, project_count, active').order('code'),
    supabase.from('students_safe').select('*').order('joined_date', { ascending: false }),
    isStaff ? supabase.from('principals_safe').select('*').order('name') : Promise.resolve({ data: [] }),
    supabase.from('projects').select('*').order('submitted_date', { ascending: false }),
    isStaff ? supabase.from('activity_items').select('*').order('created_at', { ascending: false }).limit(25) : Promise.resolve({ data: [] }),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30),
    isStaff ? supabase.from('email_templates').select('*').order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
    isStaff ? supabase.from('email_campaign_logs').select('*').order('created_at', { ascending: false }).limit(40) : Promise.resolve({ data: [] }),
    isStaff ? supabase.from('mail_messages').select('*').order('created_at', { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
    isStaff ? supabase.from('audit_logs').select('*').order('timestamp', { ascending: false }).limit(120) : Promise.resolve({ data: [] }),
    supabase.from('tickets').select('id, status, assigned_admin_id, ticket_type, requester_id, requester_email, department_code'),
    supabase.from('events').select('id, status, event_date'),
    supabase.from('organizations_safe').select('id', { count: 'exact', head: true }),
    supabase.from('certificates').select('id', { count: 'exact', head: true }).eq('validity_status', 'Valid'),
    supabase.from('event_registrations_safe').select('id', { count: 'exact', head: true }).in('status', ['Confirmed', 'Pending Approval']),
    supabase.from('event_tasks').select('status, due_date, assigned_admin_id'),
  ]);

  const roles: RoleDefinition[] =
    rolesRes.data && rolesRes.data.length > 0
      ? rolesRes.data.map((r) => ({
          id: r.id as RoleId,
          name: r.name,
          userCount: 0,
          description: r.description,
          permissions: (r.permissions ?? []) as RoleDefinition['permissions'],
        }))
      : SYSTEM_ROLES;

  const settingsRow = settingsRes.data;
  const settings: PlatformSettings = settingsRow
    ? {
        general: {
          ...DEFAULT_PLATFORM_SETTINGS.general,
          ...((settingsRow.general ?? {}) as Partial<PlatformSettings['general']>),
        },
        notifications: {
          ...DEFAULT_PLATFORM_SETTINGS.notifications,
          ...((settingsRow.notifications ?? {}) as Partial<PlatformSettings['notifications']>),
        },
        email: {
          ...DEFAULT_PLATFORM_SETTINGS.email,
          ...((settingsRow.email ?? {}) as Partial<PlatformSettings['email']>),
        },
        security: {
          ...DEFAULT_PLATFORM_SETTINGS.security,
          ...((settingsRow.appearance ?? {}) as Partial<PlatformSettings['security']>),
        },
      }
    : DEFAULT_PLATFORM_SETTINGS;

  const deptNameByCode = new Map<string, string>();
  const departments: Department[] = (departmentsRes.data ?? []).map((d) => {
    deptNameByCode.set(d.code, d.name);
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      establishedYear: 2020,
      hodName: d.hod_name || null,
      hodEmail: d.hod_email || null,
      studentCount: d.student_count,
      projectCount: d.project_count,
      status: d.active ? 'Active' : 'Inactive',
      building: 'Main Academic Block',
    };
  });

  const students: Student[] = (studentsRes.data ?? [])
    .map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      studentId: s.student_id,
      departmentCode: s.department_code,
      year: ([1, 2, 3, 4].includes(s.academic_year) ? s.academic_year : 1) as 1 | 2 | 3 | 4,
      status: s.status as AccountStatus,
      joinedDate: s.joined_date,
      phone: s.phone ?? undefined,
      gpa: s.gpa ?? undefined,
      projectsCount: s.projects_count,
    }))
    .map((s) => sanitizeStudentForViewer(s, currentUser));

  const principals: Principal[] = (principalsRes.data ?? [])
    .map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      institution: p.institution,
      phone: p.phone ?? undefined,
      active: p.active,
      joinedDate: p.joined_date,
    }))
    .map((p) => sanitizePrincipalForViewer(p, currentUser));

  let projects: ProjectSubmission[] = (projectsRes.data ?? []).map((p) => ({
    id: p.id,
    code: p.code,
    title: p.title,
    studentName: p.student_name,
    studentId: p.student_id ?? p.student_email,
    contributors: Array.isArray(p.team_members)
      ? (p.team_members as unknown as ProjectContributor[])
      : undefined,
    departmentCode: p.department_code,
    departmentName: deptNameByCode.get(p.department_code) ?? p.department_code,
    category: p.category,
    submittedDate: p.submitted_date,
    status: p.status as ProjectStatus,
    supervisor: p.supervisor ?? '',
    verifiedBy: p.verified_by ?? undefined,
    verifiedByRole: (p.verified_by_role as AuditActorRole | undefined) ?? undefined,
    verifiedAt: p.verified_at ?? undefined,
    verificationNote: p.verification_note ?? undefined,
    assignedTo: p.assigned_to ?? undefined,
    assignedToRole: (p.assigned_to_role as AuditActorRole | undefined) ?? undefined,
    assignedToEmail: p.assigned_to_email ?? undefined,
    assignedBy: p.assigned_by ?? undefined,
    assignedAt: p.assigned_at ?? undefined,
    abstract: p.abstract ?? '',
    documents: Array.isArray(p.documents) ? (p.documents as unknown as ProjectDocument[]) : [],
    comments: Array.isArray(p.comments) ? (p.comments as unknown as ProjectComment[]) : [],
    history: Array.isArray(p.history) ? (p.history as unknown as ApprovalHistoryEntry[]) : [],
  }));

  if (currentUser.role === 'student') {
    projects = projects.filter((p) => isStudentAssociatedWithProject(currentUser, p));
  }

  const activities: ActivityItem[] = (activitiesRes.data ?? []).map((a) => ({
    id: a.id,
    actor: a.actor,
    action: a.action,
    target: a.target,
    timeLabel: a.time_label,
  }));

  const notifications: NotificationItem[] = (notificationsRes.data ?? []).map((n) => ({
    id: n.id,
    title: n.title,
    description: n.description,
    timeLabel: n.time_label,
    read: n.read,
    targetRoute: n.target_route,
  }));

  const emailTemplates: EmailTemplate[] = (emailTemplatesRes.data ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    category: t.category as EmailTemplateCategory,
    description: t.description ?? '',
    subject: t.subject,
    body: t.body,
    createdBy: t.created_by,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  }));

  const emailLogs: EmailCampaignLog[] = (emailLogsRes.data ?? []).map((l) => ({
    id: l.id,
    subject: l.subject,
    audienceSummary: l.audience_summary,
    recipientCount: l.recipient_count,
    sentAt: l.sent_at,
    senderEmail: l.sender_email,
    status: (l.status as EmailCampaignLog['status']) || 'Sent',
    deliveryMode: (l.delivery_mode as EmailCampaignLog['deliveryMode']) ?? undefined,
    sampleRecipients: l.sample_recipients ?? [],
    attachments: Array.isArray(l.attachments) ? (l.attachments as unknown as EmailAttachmentMeta[]) : undefined,
    rolePreviews: Array.isArray(l.role_previews)
      ? (l.role_previews as unknown as EmailCampaignLog['rolePreviews'])
      : undefined,
  }));

  const mailbox: MailMessage[] = (mailboxRes.data ?? []).map((m) => ({
    id: m.id,
    folder: m.folder as MailMessage['folder'],
    fromName: m.from_name,
    fromEmail: m.from_email,
    fromRole: (m.from_role as AuditActorRole) || 'Admin',
    to: Array.isArray(m.recipients) ? (m.recipients as unknown as MailRecipientRef[]) : [],
    subject: m.subject,
    snippet: m.snippet,
    body: m.body,
    timestamp: m.sent_at,
    read: m.read,
    starred: m.starred,
    category: (m.category as MailMessage['category']) ?? undefined,
    projectCode: m.project_code ?? undefined,
    inReplyToId: m.in_reply_to_id ?? undefined,
    attachments: Array.isArray(m.attachments) ? (m.attachments as unknown as EmailAttachmentMeta[]) : undefined,
  }));

  const auditLogs: AuditLogEntry[] = (auditLogsRes.data ?? []).map((a) => ({
    id: a.id,
    timestamp: a.timestamp,
    scope: a.scope as AuditLogScope,
    actor: a.actor,
    actorRole: a.actor_role as AuditActorRole,
    action: a.action as AuditActionType,
    summary: a.summary,
    projectId: a.project_id ?? undefined,
    projectCode: a.project_code ?? undefined,
    projectTitle: a.project_title ?? undefined,
    departmentCode: a.department_code ?? undefined,
    previousStatus: (a.previous_status as ProjectStatus | undefined) ?? undefined,
    newStatus: (a.new_status as ProjectStatus | undefined) ?? undefined,
    reasonOrNote: a.reason_or_note ?? undefined,
    affectedEntity: a.affected_entity ?? undefined,
    recipientsNotified: a.recipients_notified ?? undefined,
  }));

  const visibleTickets = ticketsRes.data ?? [];
  const ticketStats: TicketSummaryStats = {
    total: visibleTickets.length,
    newCount: visibleTickets.filter((t) => t.status === 'New').length,
    unassigned: visibleTickets.filter((t) => !t.assigned_admin_id && t.status !== 'Closed').length,
    assigned: visibleTickets.filter((t) => Boolean(t.assigned_admin_id) && t.status !== 'Closed').length,
    inProgress: visibleTickets.filter((t) => t.status === 'In Progress').length,
    waitingForStudent: visibleTickets.filter((t) => t.status === 'Waiting for Student').length,
    resolved: visibleTickets.filter((t) => t.status === 'Resolved').length,
    closed: visibleTickets.filter((t) => t.status === 'Closed').length,
    reopened: visibleTickets.filter((t) => t.status === 'Reopened').length,
    projectReviews: visibleTickets.filter((t) => t.ticket_type === 'Project Review').length,
    studentSupport: visibleTickets.filter((t) => t.ticket_type === 'Student Support').length,
    teamRequests: visibleTickets.filter((t) => t.ticket_type === 'Team Request').length,
  };

  const eventRows = eventsRes.data ?? [];
  const taskRows = tasksRes.data ?? [];
  const eventStats: EventSummaryStats = {
    totalEvents: eventRows.length,
    upcomingEvents: eventRows.filter(
      (e) => (e.status === 'Published' || e.status === 'Ongoing') && e.event_date >= today,
    ).length,
    publishedEvents: eventRows.filter((e) => e.status === 'Published').length,
    activeRegistrations: regsCountRes.count ?? 0,
    completedEvents: eventRows.filter((e) => e.status === 'Completed').length,
    cancelledEvents: eventRows.filter((e) => e.status === 'Cancelled').length,
    openTasks: taskRows.filter((t) => t.status !== 'Completed').length,
    overdueTasks: taskRows.filter((t) => t.status !== 'Completed' && t.due_date < today).length,
    certificatesIssued: certsCountRes.count ?? 0,
  };

  const trend = computeProjectSubmissionsLast6Months(projects);
  const monthlyMetrics: MonthlyMetric[] = trend.map((pt) => {
    const monthProjects = projects.filter((p) => p.submittedDate.startsWith(pt.monthKey));
    return {
      month: pt.label,
      approved: monthProjects.filter((p) => p.status === 'Approved').length,
      pending: monthProjects.filter(
        (p) => p.status === 'Pending' || p.status === 'Under Review' || p.status === 'Revision Required',
      ).length,
      rejected: monthProjects.filter((p) => p.status === 'Rejected').length,
      registrations: students.filter((s) => s.joinedDate.startsWith(pt.monthKey)).length,
    };
  });

  return {
    students,
    departments,
    principals,
    projects,
    roles,
    settings,
    activities,
    notifications,
    monthlyMetrics,
    emailLogs,
    emailTemplates,
    mailbox,
    auditLogs,
    activeRolePreview: currentUser.role,
    hasCustomPassword: Boolean(currentUser.hasPassword),
    currentUser: sanitizeUserAccountForViewer(currentUser, currentUser, { allowOwn: true }),
    ticketStats,
    eventStats,
    organizationsCount: orgsCountRes.count ?? 0,
    storageHealth: {
      engine: 'supabase',
      dbPath: 'Supabase PostgreSQL (BuildX-admin)',
      isDurable: true,
    },
  };
}
