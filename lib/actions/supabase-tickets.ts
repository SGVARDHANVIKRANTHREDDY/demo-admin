import 'server-only';

import crypto from 'node:crypto';
import { buildRoleFormattedDispatches } from '@/lib/analytics';
import { dispatchEmailsThroughRelay } from '@/lib/email-transport';
import {
  canAddInternalNote,
  canAssignTicket,
  canEditTicket,
  canReopenTicket,
  canReplyToTicket,
  canViewAttachment,
  canViewTicket,
  computeTicketPermissionsForUser,
  isClosedByOtherAdmin,
  roleIdToAuditRole,
} from '@/lib/permissions';
import { canViewSupportTicketContactNumber } from '@/lib/privacy';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { listSupabaseAllProfiles } from '@/lib/supabase/auth';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import { computeTicketSummaryStats, validateCreateTicketInput } from '@/lib/tickets-helpers';
import type {
  AuditActionType,
  AuditActorRole,
  ProjectStatus,
  ProjectSubmission,
  TicketActivity,
  TicketAssignmentRecord,
  TicketAttachment,
  TicketCategory,
  TicketDetailBundle,
  TicketEmailDelivery,
  TicketMessage,
  TicketPriority,
  TicketQueueTab,
  TicketRecord,
  TicketResolutionType,
  TicketSource,
  TicketStatus,
  TicketSummaryStats,
  TicketTeamDetails,
  TicketType,
  UserAccount,
} from '@/types/buildx';
import type { Database, Json } from '@/types/database';

type TicketRow = Database['public']['Tables']['tickets']['Row'];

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

function mapTicketRow(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    title: row.title,
    description: row.description,
    category: row.category as TicketCategory,
    ticketType: row.ticket_type as TicketType,
    source: row.source as TicketSource,
    status: row.status as TicketStatus,
    priority: row.priority as TicketPriority,
    requesterId: row.requester_id ?? undefined,
    requesterName: row.requester_name,
    requesterEmail: row.requester_email,
    requesterRole: row.requester_role as TicketRecord['requesterRole'],
    studentId: row.student_id ?? undefined,
    departmentCode: row.department_code ?? undefined,
    contactInfo: row.contact_info ?? undefined,
    projectId: row.project_id ?? undefined,
    projectCode: row.project_code ?? undefined,
    projectTitle: row.project_title ?? undefined,
    projectRevisionCount: row.project_revision_count,
    teamDetails: (row.team_details as TicketTeamDetails | null) ?? undefined,
    assignedAdminId: row.assigned_admin_id ?? undefined,
    assignedAdminName: row.assigned_admin_name ?? undefined,
    assignedAdminEmail: row.assigned_admin_email ?? undefined,
    assignedById: row.assigned_by_id ?? undefined,
    assignedByName: row.assigned_by_name ?? undefined,
    assignedAt: row.assigned_at ?? undefined,
    departmentScope: row.department_scope ?? undefined,
    dueAt: row.due_at ?? undefined,
    slaLabel: row.sla_label ?? undefined,
    resolutionType: (row.resolution_type as TicketResolutionType | null) ?? undefined,
    resolutionReason: row.resolution_reason ?? undefined,
    resolvedById: row.resolved_by_id ?? undefined,
    resolvedByName: row.resolved_by_name ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    closedById: row.closed_by_id ?? undefined,
    closedByName: row.closed_by_name ?? undefined,
    closedAt: row.closed_at ?? undefined,
    reopeningReason: row.reopening_reason ?? undefined,
    reopenedById: row.reopened_by_id ?? undefined,
    reopenedByName: row.reopened_by_name ?? undefined,
    reopenedAt: row.reopened_at ?? undefined,
    escalated: row.escalated,
    escalatedAt: row.escalated_at ?? undefined,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sanitizeTicketForList(ticket: TicketRecord, user: UserAccount): TicketRecord {
  if (canViewSupportTicketContactNumber(user, ticket)) {
    return ticket;
  }
  return { ...ticket, contactInfo: undefined };
}

async function allocateTicketNumberSupabase(): Promise<string> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('allocate_next_code', {
    p_prefix: 'BX-TKT',
    p_pad: 6,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Failed to allocate unique ticket number.');
  }
  return data;
}

async function insertTicketActivitySupabase(input: {
  ticketId: string;
  actorId?: string;
  actorName: string;
  actorRole: AuditActorRole;
  action: string;
  previousValue?: string;
  newValue?: string;
  reasonOrNote?: string;
}): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from('ticket_activities').insert({
    id: makeUid('tact'),
    ticket_id: input.ticketId,
    actor_id: input.actorId ?? null,
    actor_name: input.actorName,
    actor_role: input.actorRole,
    action: input.action,
    previous_value: input.previousValue ?? null,
    new_value: input.newValue ?? null,
    reason_or_note: input.reasonOrNote ?? null,
  });
}

async function appendAuditAndNotifySupabase(input: {
  actor: UserAccount;
  action: AuditActionType;
  summary: string;
  departmentCode?: string;
  reasonOrNote?: string;
  affectedEntity?: string;
  notification?: { title: string; description: string; targetRoute: string };
}): Promise<void> {
  const admin = createSupabaseAdminClient();
  const stamp = nowStamp();
  await admin.from('audit_logs').insert({
    id: makeUid('aud'),
    timestamp: stamp,
    scope:
      input.actor.role === 'student'
        ? 'student'
        : input.actor.role === 'principal' || input.actor.role === 'hod'
          ? 'principal_hod'
          : 'admin',
    actor: input.actor.name,
    actor_role: roleIdToAuditRole(input.actor.role),
    action: input.action,
    summary: input.summary,
    department_code: input.departmentCode ?? null,
    reason_or_note: input.reasonOrNote ?? null,
    affected_entity: input.affectedEntity ?? null,
  });

  if (input.notification) {
    await admin.from('notifications').insert({
      id: makeUid('not'),
      title: input.notification.title,
      description: input.notification.description,
      time_label: 'Just now',
      read: false,
      target_route: input.notification.targetRoute,
    });
  }
}

export async function dispatchTicketEmailSupabase(
  ticket: TicketRecord,
  eventType: string,
  recipients: Array<{
    name: string;
    email: string;
    role: 'Student' | 'HOD' | 'Principal' | 'Custom';
    departmentCode?: string;
  }>,
  subject: string,
  body: string,
  simulateFailure?: boolean,
): Promise<TicketEmailDelivery> {
  const admin = createSupabaseAdminClient();
  const state = await loadSupabaseBuildXState(null);
  const validRecipients = recipients.filter((r) => r.email && r.email.includes('@'));
  const deliveryId = makeUid('teml');

  if (validRecipients.length === 0) {
    const emptyDelivery: TicketEmailDelivery = {
      id: deliveryId,
      ticketId: ticket.id,
      eventType,
      recipients: [],
      subject,
      deliveryMode: 'server_queue',
      status: 'queued',
      retryCount: 0,
      createdAt: nowStamp(),
      lastAttemptAt: nowStamp(),
    };
    await admin.from('ticket_email_deliveries').insert({
      id: deliveryId,
      ticket_id: ticket.id,
      event_type: eventType,
      recipients: [] as unknown as Json,
      subject,
      delivery_mode: 'server_queue',
      status: 'queued',
    });
    return emptyDelivery;
  }

  let deliveryMode: TicketEmailDelivery['deliveryMode'] = 'server_queue';
  let status: TicketEmailDelivery['status'] = 'queued';
  let errorMessage: string | undefined;

  try {
    if (simulateFailure) {
      throw new Error('Simulated email delivery failure.');
    }
    const planned = buildRoleFormattedDispatches(validRecipients, {
      subject,
      body,
      senderName: state.settings.email.senderName,
      platformName: state.settings.general.platformName,
    });
    const relay = await dispatchEmailsThroughRelay(
      planned.dispatches,
      subject,
      state.settings.email,
    );
    deliveryMode = relay.deliveryMode;
    status = relay.deliveryMode === 'smtp' ? 'sent' : 'queued';
  } catch (err) {
    deliveryMode = 'failed';
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Email dispatch error';
  }

  const recipientEmails = validRecipients.map((r) => r.email);
  await admin.from('ticket_email_deliveries').insert({
    id: deliveryId,
    ticket_id: ticket.id,
    event_type: eventType,
    recipients: recipientEmails as unknown as Json,
    subject,
    delivery_mode: deliveryMode,
    status,
    error_message: errorMessage ?? null,
  });

  return {
    id: deliveryId,
    ticketId: ticket.id,
    eventType,
    recipients: recipientEmails,
    subject,
    deliveryMode,
    status,
    errorMessage,
    retryCount: 0,
    createdAt: nowStamp(),
    lastAttemptAt: nowStamp(),
  };
}

export async function getRawTicketByIdSupabase(ticketId: string): Promise<TicketRecord | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('tickets')
    .select('*')
    .or(`id.eq.${ticketId},ticket_number.eq.${ticketId}`)
    .maybeSingle();
  return data ? mapTicketRow(data) : null;
}

export async function getAllRawTicketsSupabase(): Promise<TicketRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('tickets')
    .select('*')
    .order('updated_at', { ascending: false });
  return (data ?? []).map(mapTicketRow);
}

export async function listTicketsForUserSupabase(
  user: UserAccount,
  filters?: {
    queue?: TicketQueueTab;
    query?: string;
    ticketType?: 'all' | TicketType;
    category?: 'all' | TicketCategory;
    priority?: 'all' | TicketPriority;
    status?: 'all' | TicketStatus;
    departmentCode?: string;
    assignedAdminId?: string;
    source?: 'all' | TicketSource;
    fromDate?: string;
    toDate?: string;
    closedRevivedSubTab?: 'all' | 'Closed' | 'Reopened';
  },
): Promise<{ tickets: TicketRecord[]; stats: TicketSummaryStats; visibleTotal: number }> {
  const supabase = await createSupabaseServerClient();
  const [ticketsRes, projectsRes] = await Promise.all([
    supabase.from('tickets').select('*').order('updated_at', { ascending: false }),
    supabase.from('projects').select('id, code, title, department_code, student_id, student_name, contributors:team_members, category, submitted_date, status, supervisor, abstract, documents, comments, history'),
  ]);

  const projects: ProjectSubmission[] = (projectsRes.data ?? []).map((p) => ({
    id: p.id,
    code: p.code,
    title: p.title,
    category: p.category,
    studentName: p.student_name,
    studentId: p.student_id ?? '',
    contributors: Array.isArray(p.contributors) ? (p.contributors as unknown as ProjectSubmission['contributors']) : undefined,
    departmentCode: p.department_code,
    departmentName: p.department_code,
    supervisor: p.supervisor ?? '',
    submittedDate: p.submitted_date,
    status: p.status as ProjectStatus,
    abstract: p.abstract ?? '',
    documents: [],
    comments: [],
    history: [],
  }));

  const visibleAll = (ticketsRes.data ?? [])
    .map(mapTicketRow)
    .filter((t) => canViewTicket(user, t, projects));

  const stats = computeTicketSummaryStats(visibleAll);
  const queue = filters?.queue ?? 'all';
  const q = filters?.query?.trim().toLowerCase() ?? '';

  const filtered = visibleAll
    .filter((t) => {
      if (queue === 'unassigned') return !t.assignedAdminId && t.status !== 'Closed';
      if (queue === 'project-reviews') return t.ticketType === 'Project Review';
      if (queue === 'student-support') return t.ticketType === 'Student Support';
      if (queue === 'team-requests') return t.ticketType === 'Team Request';
      if (queue === 'closed-revived') {
        if (filters?.closedRevivedSubTab === 'Closed') return t.status === 'Closed';
        if (filters?.closedRevivedSubTab === 'Reopened') return t.status === 'Reopened';
        return t.status === 'Closed' || t.status === 'Reopened';
      }
      return true;
    })
    .filter((t) => {
      if (filters?.ticketType && filters.ticketType !== 'all' && t.ticketType !== filters.ticketType) return false;
      if (filters?.category && filters.category !== 'all' && t.category !== filters.category) return false;
      if (filters?.priority && filters.priority !== 'all' && t.priority !== filters.priority) return false;
      if (filters?.status && filters.status !== 'all' && t.status !== filters.status) return false;
      if (filters?.departmentCode && filters.departmentCode !== 'all' && t.departmentCode !== filters.departmentCode) return false;
      if (filters?.assignedAdminId && filters.assignedAdminId !== 'all') {
        if (filters.assignedAdminId === '__unassigned__') {
          if (t.assignedAdminId) return false;
        } else if (t.assignedAdminId !== filters.assignedAdminId) {
          return false;
        }
      }
      if (filters?.source && filters.source !== 'all' && t.source !== filters.source) return false;
      if (filters?.fromDate && t.createdAt.slice(0, 10) < filters.fromDate) return false;
      if (filters?.toDate && t.createdAt.slice(0, 10) > filters.toDate) return false;
      if (q) {
        const hay = `${t.ticketNumber} ${t.title} ${t.requesterName} ${t.requesterEmail} ${t.departmentCode ?? ''} ${t.projectCode ?? ''} ${t.assignedAdminName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((t) => sanitizeTicketForList(t, user));

  return { tickets: filtered, stats, visibleTotal: visibleAll.length };
}

export async function getTicketSummaryStatsForUserSupabase(
  user: UserAccount,
): Promise<TicketSummaryStats> {
  const { stats } = await listTicketsForUserSupabase(user);
  return stats;
}

export async function getTicketDetailBundleForUserSupabase(
  ticketId: string,
  user: UserAccount,
): Promise<
  | { status: 200; bundle: TicketDetailBundle }
  | { status: 403 | 404; error: string }
> {
  const rawTicket = await getRawTicketByIdSupabase(ticketId);
  if (!rawTicket) return { status: 404, error: 'Ticket not found.' };
  const resolvedId = rawTicket.id;

  const supabase = await createSupabaseServerClient();
  const [msgsRes, attsRes, actsRes, assignRes, deliveriesRes, contactRes] =
    await Promise.all([
      supabase.from('ticket_messages').select('*').eq('ticket_id', resolvedId).order('created_at'),
      supabase.from('ticket_attachments').select('*').eq('ticket_id', resolvedId).order('created_at'),
      supabase.from('ticket_activities').select('*').eq('ticket_id', resolvedId).order('created_at', { ascending: false }),
      supabase.from('ticket_assignment_history').select('*').eq('ticket_id', resolvedId).order('created_at', { ascending: false }),
      supabase.from('ticket_email_deliveries').select('*').eq('ticket_id', resolvedId).order('created_at', { ascending: false }),
      supabase.rpc('get_authorized_ticket_contact', { p_ticket_id: resolvedId }),
    ]);

  const ticket = rawTicket;
  const fullState = await loadSupabaseBuildXState(user);

  if (!canViewTicket(user, ticket, fullState.projects)) {
    return { status: 403, error: 'You do not have permission to view this ticket.' };
  }

  if (typeof contactRes.data === 'string' && contactRes.data.trim()) {
    ticket.contactInfo = contactRes.data;
  } else if (!canViewSupportTicketContactNumber(user, ticket)) {
    ticket.contactInfo = undefined;
  }

  const includeInternal = user.role === 'super_admin' || user.role === 'admin';
  const messages: TicketMessage[] = (msgsRes.data ?? [])
    .filter((m) => includeInternal || m.visibility === 'public')
    .map((m) => ({
      id: m.id,
      ticketId: m.ticket_id,
      authorId: m.author_id ?? undefined,
      authorName: m.author_name,
      authorRole: m.author_role as AuditActorRole,
      visibility: m.visibility as TicketMessage['visibility'],
      messageType: m.message_type as TicketMessage['messageType'],
      body: m.body,
      createdAt: m.created_at,
    }));

  const attachments: TicketAttachment[] = (attsRes.data ?? [])
    .filter((a) => includeInternal || a.visibility === 'public')
    .map((a) => ({
      id: a.id,
      ticketId: a.ticket_id,
      messageId: a.message_id ?? undefined,
      fileName: a.file_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      uploadedById: a.uploaded_by_id ?? undefined,
      uploadedByName: a.uploaded_by_name,
      uploadedByRole: a.uploaded_by_role as AuditActorRole,
      visibility: a.visibility as TicketAttachment['visibility'],
      createdAt: a.created_at,
    }));

  const activities: TicketActivity[] = (actsRes.data ?? []).map((a) => ({
    id: a.id,
    ticketId: a.ticket_id,
    actorId: a.actor_id ?? undefined,
    actorName: a.actor_name,
    actorRole: a.actor_role as AuditActorRole,
    action: a.action,
    previousValue: a.previous_value ?? undefined,
    newValue: a.new_value ?? undefined,
    reasonOrNote: a.reason_or_note ?? undefined,
    createdAt: a.created_at,
  }));

  const assignmentHistory: TicketAssignmentRecord[] = (assignRes.data ?? []).map((h) => ({
    id: h.id,
    ticketId: h.ticket_id,
    previousAssigneeId: h.previous_assignee_id ?? undefined,
    previousAssigneeName: h.previous_assignee_name ?? undefined,
    newAssigneeId: h.new_assignee_id ?? undefined,
    newAssigneeName: h.new_assignee_name ?? undefined,
    assignedById: h.assigned_by_id ?? undefined,
    assignedByName: h.assigned_by_name,
    note: h.note ?? undefined,
    createdAt: h.created_at,
  }));

  const emailDeliveries: TicketEmailDelivery[] =
    user.role === 'super_admin' || user.role === 'admin'
      ? (deliveriesRes.data ?? []).map((d) => ({
          id: d.id,
          ticketId: d.ticket_id,
          eventType: d.event_type,
          recipients: Array.isArray(d.recipients) ? (d.recipients as string[]) : [],
          subject: d.subject,
          deliveryMode: d.delivery_mode as TicketEmailDelivery['deliveryMode'],
          status: d.status as TicketEmailDelivery['status'],
          errorMessage: d.error_message ?? undefined,
          retryCount: d.retry_count,
          createdAt: d.created_at,
          lastAttemptAt: d.last_attempt_at,
        }))
      : [];

  const linkedProject = ticket.projectId
    ? fullState.projects.find((p) => p.id === ticket.projectId) ?? null
    : null;

  return {
    status: 200,
    bundle: {
      ticket: sanitizeTicketForList(ticket, user),
      messages,
      attachments,
      activities,
      assignmentHistory,
      emailDeliveries,
      linkedProject,
      permissions: computeTicketPermissionsForUser(user, ticket, fullState.projects),
    },
  };
}

export async function createTicketInSupabase(
  input: {
    title: string;
    description: string;
    category: TicketCategory;
    ticketType: TicketType;
    source: TicketSource;
    priority: TicketPriority;
    requesterId?: string;
    requesterName: string;
    requesterEmail: string;
    requesterRole?: TicketRecord['requesterRole'];
    studentId?: string;
    departmentCode?: string;
    contactInfo?: string;
    projectId?: string;
    teamDetails?: TicketTeamDetails;
    assignedAdminId?: string;
    attachments?: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  },
  actorUser: UserAccount,
): Promise<
  | { ok: true; ticket: TicketRecord; duplicatePrevented?: boolean }
  | { ok: false; status: number; error: string; errors?: Record<string, string> }
> {
  const validation = validateCreateTicketInput({
    title: input.title,
    description: input.description,
    ticketType: input.ticketType,
    category: input.category,
    priority: input.priority,
    source: input.source,
    requesterName: input.requesterName,
    requesterEmail: input.requesterEmail,
    projectId: input.projectId,
    teamRequestType: input.teamDetails?.requestType,
  });
  if (!validation.valid) {
    return {
      ok: false,
      status: 400,
      error: Object.values(validation.errors)[0] ?? 'Validation failed.',
      errors: validation.errors,
    };
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const state = await loadSupabaseBuildXState(actorUser);
  const linkedProject = input.projectId
    ? state.projects.find((p) => p.id === input.projectId || p.code === input.projectId)
    : undefined;

  if (input.ticketType === 'Project Review' && linkedProject) {
    const { data: existing } = await admin
      .from('tickets')
      .select('*')
      .eq('project_id', linkedProject.id)
      .eq('ticket_type', 'Project Review')
      .maybeSingle();
    if (existing) {
      return { ok: true, ticket: mapTicketRow(existing), duplicatePrevented: true };
    }
  }

  let assignee: UserAccount | undefined;
  if (input.assignedAdminId && actorUser.role === 'super_admin') {
    const allProfiles = await listSupabaseAllProfiles();
    assignee = allProfiles.find(
      (p) => p.id === input.assignedAdminId && p.active && (p.role === 'admin' || p.role === 'super_admin'),
    );
  }

  const stamp = nowStamp();
  const ticketId = makeUid('tkt');
  const ticketNumber = await allocateTicketNumberSupabase();
  const status: TicketStatus = assignee ? 'Assigned' : 'New';
  const requesterRole: TicketRecord['requesterRole'] =
    input.requesterRole ?? (actorUser.role === 'student' ? 'Student' : 'Admin');

  const insertPayload: Database['public']['Tables']['tickets']['Insert'] = {
    id: ticketId,
    ticket_number: ticketNumber,
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category,
    ticket_type: input.ticketType,
    source: input.source,
    status,
    priority: input.priority,
    requester_id: input.requesterId ?? (actorUser.role === 'student' ? actorUser.id : null),
    requester_name: input.requesterName.trim(),
    requester_email: input.requesterEmail.trim().toLowerCase(),
    requester_role: requesterRole,
    student_id: input.studentId?.trim() ?? actorUser.studentId ?? null,
    department_code: input.departmentCode?.trim() || linkedProject?.departmentCode || actorUser.departmentCode || null,
    contact_info: input.contactInfo?.trim() || null,
    project_id: linkedProject?.id ?? input.projectId ?? null,
    project_code: linkedProject?.code ?? null,
    project_title: linkedProject?.title ?? null,
    project_revision_count: 0,
    team_details: (input.teamDetails ?? null) as Json,
    assigned_admin_id: assignee?.id ?? null,
    assigned_admin_name: assignee?.name ?? null,
    assigned_admin_email: assignee?.email ?? null,
    assigned_by_id: assignee ? actorUser.id : null,
    assigned_by_name: assignee ? actorUser.name : null,
    assigned_at: assignee ? stamp : null,
    department_scope: input.departmentCode?.trim() || linkedProject?.departmentCode || 'ALL',
    escalated: false,
    created_by_id: actorUser.id,
    created_by_name: actorUser.name,
  };

  const { data: createdRow, error } = await supabase
    .from('tickets')
    .insert(insertPayload)
    .select('*')
    .single();
  if (error || !createdRow) {
    return { ok: false, status: 400, error: error?.message ?? 'Failed to create ticket.' };
  }

  await supabase.from('ticket_messages').insert({
    id: makeUid('tmsg'),
    ticket_id: ticketId,
    author_id: actorUser.id,
    author_name: input.requesterName.trim(),
    author_role: requesterRole,
    visibility: 'public',
    message_type: 'reply',
    body: input.description.trim(),
  });

  if (input.attachments && input.attachments.length > 0) {
    await supabase.from('ticket_attachments').insert(
      input.attachments.map((att) => ({
        id: att.id,
        ticket_id: ticketId,
        file_name: att.fileName,
        mime_type: att.mimeType,
        size_bytes: att.sizeBytes,
        uploaded_by_id: actorUser.id,
        uploaded_by_name: actorUser.name,
        uploaded_by_role: roleIdToAuditRole(actorUser.role),
        visibility: 'public',
      })),
    );
  }

  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Created',
    newValue: status,
    reasonOrNote: `${input.ticketType} (${input.source}) created`,
  });

  if (assignee) {
    await admin.from('ticket_assignment_history').insert({
      id: makeUid('tasgn'),
      ticket_id: ticketId,
      new_assignee_id: assignee.id,
      new_assignee_name: assignee.name,
      assigned_by_id: actorUser.id,
      assigned_by_name: actorUser.name,
      note: 'Initial assignment on ticket creation',
    });
  }

  const created = mapTicketRow(createdRow);
  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Created',
    summary: `Created ${created.ticketNumber}: ${created.title}`,
    departmentCode: created.departmentCode,
    affectedEntity: created.ticketNumber,
    notification: {
      title: `New Ticket ${created.ticketNumber}`,
      description: `${created.title} (${created.category})`,
      targetRoute: `/tickets/${created.id}`,
    },
  });

  return { ok: true, ticket: sanitizeTicketForList(created, actorUser) };
}

export async function ensureLinkedProjectReviewTicketSupabase(
  project: ProjectSubmission,
  actorUser: UserAccount,
  requesterEmail?: string,
): Promise<{ ticket: TicketRecord; created: boolean }> {
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('tickets')
    .select('*')
    .eq('project_id', project.id)
    .eq('ticket_type', 'Project Review')
    .maybeSingle();
  if (existing) {
    return { ticket: mapTicketRow(existing), created: false };
  }

  const ticketNumber = await allocateTicketNumberSupabase();
  const ticketId = `tkt-proj-${project.id}`;
  const { data: created, error } = await admin
    .from('tickets')
    .insert({
      id: ticketId,
      ticket_number: ticketNumber,
      title: `Project Review: ${project.title}`,
      description: project.abstract || `Automated review ticket linked to project ${project.code}.`,
      category: 'Project Review',
      ticket_type: 'Project Review',
      source: 'Project Upload',
      status: 'New',
      priority: 'Normal',
      requester_id: actorUser.id,
      requester_name: project.studentName,
      requester_email: (requesterEmail || actorUser.email).toLowerCase(),
      requester_role: 'Student',
      student_id: project.studentId,
      department_code: project.departmentCode,
      project_id: project.id,
      project_code: project.code,
      project_title: project.title,
      project_revision_count: 0,
      created_by_id: actorUser.id,
      created_by_name: actorUser.name,
    })
    .select('*')
    .single();
  if (error || !created) {
    throw new Error(error?.message || 'Failed to create linked project ticket.');
  }

  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Created',
    newValue: 'New',
    reasonOrNote: `Auto-linked to project ${project.code}`,
  });

  return { ticket: mapTicketRow(created), created: true };
}

export async function syncProjectDecisionToLinkedTicketSupabase(
  project: ProjectSubmission,
  projectStatus: ProjectStatus,
  note: string | undefined,
  actorUser?: UserAccount | null,
): Promise<TicketRecord | undefined> {
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('tickets')
    .select('*')
    .eq('project_id', project.id)
    .eq('ticket_type', 'Project Review')
    .maybeSingle();

  if (!existing) return undefined;
  const actorName = actorUser?.name ?? 'Admin Reviewer';
  const actorRole = roleIdToAuditRole(actorUser?.role ?? 'admin');

  const statusNote = note ? `Project status updated to ${projectStatus}: ${note}` : `Project status updated to ${projectStatus}`;
  await insertTicketActivitySupabase({
    ticketId: existing.id,
    actorId: actorUser?.id,
    actorName,
    actorRole,
    action: 'Project Decision Synced',
    previousValue: project.status,
    newValue: projectStatus,
    reasonOrNote: statusNote,
  });

  await admin.from('ticket_messages').insert({
    id: makeUid('tmsg'),
    ticket_id: existing.id,
    author_id: actorUser?.id ?? null,
    author_name: actorName,
    author_role: actorRole,
    visibility: 'public',
    message_type: 'system',
    body: statusNote,
  });

  return mapTicketRow(existing);
}

export async function syncProjectCommentToLinkedTicketSupabase(
  project: ProjectSubmission,
  commentText: string,
  actorUser?: UserAccount | null,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('tickets')
    .select('id')
    .eq('project_id', project.id)
    .eq('ticket_type', 'Project Review')
    .maybeSingle();
  if (!existing) return;

  await admin.from('ticket_messages').insert({
    id: makeUid('tmsg'),
    ticket_id: existing.id,
    author_id: actorUser?.id ?? null,
    author_name: actorUser?.name ?? 'Reviewer',
    author_role: roleIdToAuditRole(actorUser?.role ?? 'admin'),
    visibility: 'public',
    message_type: 'reply',
    body: commentText,
  });
}

export async function recordProjectRevisionOnLinkedTicketSupabase(
  project: ProjectSubmission,
  revisionNote: string,
  documentName: string,
  actorUser: UserAccount,
): Promise<TicketRecord> {
  const admin = createSupabaseAdminClient();
  const { ticket } = await ensureLinkedProjectReviewTicketSupabase(
    project,
    actorUser,
    actorUser.email,
  );
  const nextStatus: TicketStatus = ticket.status === 'Closed' ? 'Reopened' : 'In Progress';
  const nextRevCount = (ticket.projectRevisionCount ?? 0) + 1;

  const { data: updated, error } = await admin
    .from('tickets')
    .update({
      status: nextStatus,
      project_revision_count: nextRevCount,
      reopening_reason: ticket.status === 'Closed' ? `Student uploaded revision: ${documentName}` : ticket.reopeningReason ?? null,
      reopened_at: ticket.status === 'Closed' ? nowStamp() : ticket.reopenedAt ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticket.id)
    .select('*')
    .single();
  if (error || !updated) throw new Error(error?.message || 'Failed to sync project revision.');

  await insertTicketActivitySupabase({
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Project Revision Submitted',
    previousValue: ticket.status,
    newValue: nextStatus,
    reasonOrNote: `Uploaded ${documentName}: ${revisionNote}`,
  });

  return mapTicketRow(updated);
}

export async function assignTicketInSupabase(
  ticketId: string,
  assigneeId: string,
  note: string | undefined,
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  if (!canAssignTicket(actorUser)) {
    return { ok: false, status: 403, error: 'Only Super Admin can assign or reassign tickets.' };
  }
  const supabase = await createSupabaseServerClient();
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };

  const profiles = await listSupabaseAllProfiles();
  const cleanId = assigneeId.trim();
  const targetAdmin = cleanId
    ? profiles.find((u) => u.id === cleanId && u.active && (u.role === 'admin' || u.role === 'super_admin'))
    : undefined;
  if (cleanId && !targetAdmin) {
    return { ok: false, status: 400, error: 'Selected Admin account is not active or valid.' };
  }

  const stamp = nowStamp();
  const nextStatus: TicketStatus =
    existing.status === 'Closed'
      ? 'Closed'
      : targetAdmin
        ? existing.status === 'New'
          ? 'Assigned'
          : existing.status
        : 'New';

  const { data: updatedRow, error } = await supabase
    .from('tickets')
    .update({
      assigned_admin_id: targetAdmin?.id ?? null,
      assigned_admin_name: targetAdmin?.name ?? null,
      assigned_admin_email: targetAdmin?.email ?? null,
      assigned_by_id: actorUser.id,
      assigned_by_name: actorUser.name,
      assigned_at: targetAdmin ? stamp : null,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error || !updatedRow) {
    return { ok: false, status: 400, error: error?.message ?? 'Assignment failed.' };
  }

  await supabase.from('ticket_assignment_history').insert({
    id: makeUid('tasgn'),
    ticket_id: ticketId,
    previous_assignee_id: existing.assignedAdminId ?? null,
    previous_assignee_name: existing.assignedAdminName ?? null,
    new_assignee_id: targetAdmin?.id ?? null,
    new_assignee_name: targetAdmin?.name ?? null,
    assigned_by_id: actorUser.id,
    assigned_by_name: actorUser.name,
    note: note?.trim() ?? null,
  });

  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: existing.assignedAdminId ? 'Ticket Reassigned' : 'Ticket Assigned',
    previousValue: existing.assignedAdminName ?? 'Unassigned',
    newValue: targetAdmin?.name ?? 'Unassigned',
    reasonOrNote: note?.trim(),
  });

  const updated = mapTicketRow(updatedRow);
  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Assigned',
    summary: `Assigned ${updated.ticketNumber} to ${targetAdmin?.name ?? 'Unassigned'}`,
    departmentCode: updated.departmentCode,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function bulkAssignTicketsInSupabase(
  ticketIds: string[],
  assigneeId: string,
  note: string | undefined,
  actorUser: UserAccount,
): Promise<{ ok: true; updatedCount: number } | { ok: false; status: number; error: string }> {
  if (!canAssignTicket(actorUser)) {
    return { ok: false, status: 403, error: 'Only Super Admin can bulk assign tickets.' };
  }
  let count = 0;
  for (const id of ticketIds) {
    const res = await assignTicketInSupabase(id, assigneeId, note, actorUser);
    if (!res.ok) return res;
    count += 1;
  }
  return { ok: true, updatedCount: count };
}

export async function updateTicketPriorityInSupabase(
  ticketId: string,
  priority: TicketPriority,
  actorUser: UserAccount,
  note?: string,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, existing)) {
    return {
      ok: false,
      status: 403,
      error: isClosedByOtherAdmin(actorUser, existing)
        ? 'Closed tickets handled by another Admin are read-only.'
        : 'Permission denied.',
    };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tickets')
    .update({ priority, updated_at: new Date().toISOString() })
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Update failed.' };

  await insertTicketActivitySupabase({
    ticketId: existing.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Priority Updated',
    previousValue: existing.priority,
    newValue: priority,
    reasonOrNote: note?.trim(),
  });

  return { ok: true, ticket: mapTicketRow(data) };
}

export async function updateTicketStatusInSupabase(
  ticketId: string,
  status: TicketStatus,
  note: string | undefined,
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  if (status === 'Closed') {
    return closeTicketInSupabase(ticketId, { resolutionReason: note ?? '' }, actorUser);
  }
  if (status === 'Reopened') {
    return reopenTicketInSupabase(ticketId, { reopeningReason: note ?? '' }, actorUser);
  }
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, existing)) {
    return { ok: false, status: 403, error: 'Permission denied.' };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tickets')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Update failed.' };

  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Status Updated',
    previousValue: existing.status,
    newValue: status,
    reasonOrNote: note?.trim(),
  });

  const updated = mapTicketRow(data);
  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Updated',
    summary: `Updated ${updated.ticketNumber} status to ${status}`,
    departmentCode: updated.departmentCode,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function escalateTicketInSupabase(
  ticketId: string,
  reason: string,
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, existing) && actorUser.role !== 'super_admin') {
    return { ok: false, status: 403, error: 'Permission denied.' };
  }
  const stamp = nowStamp();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tickets')
    .update({
      escalated: true,
      escalated_at: stamp,
      priority: existing.priority === 'Urgent' ? 'Urgent' : 'High',
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Escalation failed.' };

  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Escalated',
    previousValue: existing.priority,
    newValue: 'High / Escalated',
    reasonOrNote: reason.trim(),
  });

  return { ok: true, ticket: mapTicketRow(data) };
}

export async function addTicketMessageInSupabase(
  ticketId: string,
  input: {
    body: string;
    visibility: 'public' | 'internal';
    messageType?: 'reply' | 'internal_note' | 'info_request';
    requestMoreInfo?: boolean;
    attachments?: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
    simulateEmailFailure?: boolean;
  },
  actorUser: UserAccount,
): Promise<
  | {
      ok: true;
      message: TicketMessage;
      ticket: TicketRecord;
      emailDelivery?: TicketEmailDelivery | null;
    }
  | { ok: false; status: number; error: string }
> {
  const ticket = await getRawTicketByIdSupabase(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  const resolvedId = ticket.id;

  const cleanBody = input.body.trim();
  if (!cleanBody) return { ok: false, status: 400, error: 'Message body cannot be empty.' };

  const messageType =
    input.messageType ??
    (input.visibility === 'internal'
      ? 'internal_note'
      : input.requestMoreInfo
        ? 'info_request'
        : 'reply');

  const fullState = await loadSupabaseBuildXState(actorUser);
  if (input.visibility === 'internal' || messageType === 'internal_note') {
    if (!canAddInternalNote(actorUser, ticket)) {
      return { ok: false, status: 403, error: 'Not authorized to add internal notes.' };
    }
  } else if (!canReplyToTicket(actorUser, ticket, fullState.projects)) {
    return { ok: false, status: 403, error: 'Not authorized to reply to this ticket.' };
  }

  const supabase = await createSupabaseServerClient();
  const msgId = makeUid('tmsg');
  const actorRole = roleIdToAuditRole(actorUser.role);
  const { data: msgRow, error } = await supabase
    .from('ticket_messages')
    .insert({
      id: msgId,
      ticket_id: resolvedId,
      author_id: actorUser.id,
      author_name: actorUser.name,
      author_role: actorRole,
      visibility: input.visibility,
      message_type: messageType,
      body: cleanBody,
    })
    .select('*')
    .single();
  if (error || !msgRow) {
    return { ok: false, status: 400, error: error?.message ?? 'Failed to add message.' };
  }

  if (input.attachments && input.attachments.length > 0) {
    await supabase.from('ticket_attachments').insert(
      input.attachments.map((att) => ({
        id: att.id,
        ticket_id: resolvedId,
        message_id: msgId,
        file_name: att.fileName,
        mime_type: att.mimeType,
        size_bytes: att.sizeBytes,
        uploaded_by_id: actorUser.id,
        uploaded_by_name: actorUser.name,
        uploaded_by_role: actorRole,
        visibility: input.visibility,
      })),
    );
  }

  let nextStatus = ticket.status;
  if (messageType === 'info_request') {
    nextStatus = 'Waiting for Student';
  } else if (actorUser.role === 'student' && ticket.status === 'Waiting for Student') {
    nextStatus = 'In Progress';
  }

  const { data: updatedTicketRow } = await supabase
    .from('tickets')
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq('id', resolvedId)
    .select('*')
    .single();

  await insertTicketActivitySupabase({
    ticketId: resolvedId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole,
    action: input.visibility === 'internal' ? 'Internal Note Added' : 'Reply Sent',
    previousValue: ticket.status,
    newValue: nextStatus,
  });

  const updatedTicket = updatedTicketRow ? mapTicketRow(updatedTicketRow) : ticket;
  let emailDelivery: TicketEmailDelivery | null = null;
  if (input.visibility === 'public' && actorUser.role !== 'student') {
    emailDelivery = await dispatchTicketEmailSupabase(
      updatedTicket,
      messageType === 'info_request' ? 'info_requested' : 'public_reply',
      [
        {
          name: updatedTicket.requesterName,
          email: updatedTicket.requesterEmail,
          role: updatedTicket.requesterRole === 'Student' ? 'Student' : 'Custom',
        },
      ],
      `[${updatedTicket.ticketNumber}] ${messageType === 'info_request' ? 'Action Required' : 'Update'}: ${updatedTicket.title}`,
      `${actorUser.name} posted an update:\n\n${cleanBody}`,
      input.simulateEmailFailure,
    );
  }

  return {
    ok: true,
    message: {
      id: msgRow.id,
      ticketId: msgRow.ticket_id,
      authorId: msgRow.author_id ?? undefined,
      authorName: msgRow.author_name,
      authorRole: msgRow.author_role as AuditActorRole,
      visibility: msgRow.visibility as TicketMessage['visibility'],
      messageType: msgRow.message_type as TicketMessage['messageType'],
      body: msgRow.body,
      createdAt: msgRow.created_at,
    },
    ticket: updatedTicket,
    emailDelivery,
  };
}

export async function resolveTicketInSupabase(
  ticketId: string,
  input: { resolutionType: TicketResolutionType; resolutionReason: string },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, existing)) {
    return { ok: false, status: 403, error: 'You do not have permission to resolve this ticket.' };
  }
  if (existing.status === 'Closed') {
    return { ok: false, status: 400, error: 'Ticket is already closed.' };
  }
  const cleanReason = input.resolutionReason.trim();
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'Provide a resolution summary or reason.' };
  }

  const stamp = nowStamp();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tickets')
    .update({
      status: 'Resolved',
      resolution_type: input.resolutionType,
      resolution_reason: cleanReason,
      resolved_by_id: actorUser.id,
      resolved_by_name: actorUser.name,
      resolved_at: stamp,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Resolve failed.' };

  const updated = mapTicketRow(data);
  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Resolved',
    previousValue: existing.status,
    newValue: 'Resolved',
    reasonOrNote: `${input.resolutionType}: ${cleanReason}`,
  });

  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Resolved',
    summary: `Resolved ${updated.ticketNumber} (${input.resolutionType})`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function closeTicketInSupabase(
  ticketId: string,
  input: { resolutionType?: TicketResolutionType; resolutionReason: string },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, existing)) {
    return { ok: false, status: 403, error: 'You do not have permission to close this ticket.' };
  }
  if (existing.status === 'Closed') {
    return { ok: false, status: 400, error: 'Ticket is already closed.' };
  }
  const cleanReason = input.resolutionReason.trim();
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'A mandatory closure reason is required to close a ticket.' };
  }

  const stamp = nowStamp();
  const resolutionType = input.resolutionType ?? existing.resolutionType ?? 'Resolved';
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tickets')
    .update({
      status: 'Closed',
      resolution_type: resolutionType,
      resolution_reason: cleanReason,
      resolved_by_id: existing.resolvedById ?? actorUser.id,
      resolved_by_name: existing.resolvedByName ?? actorUser.name,
      resolved_at: existing.resolvedAt ?? stamp,
      closed_by_id: actorUser.id,
      closed_by_name: actorUser.name,
      closed_at: stamp,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Close failed.' };

  const updated = mapTicketRow(data);
  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Closed',
    previousValue: existing.status,
    newValue: 'Closed',
    reasonOrNote: cleanReason,
  });

  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Closed',
    summary: `Closed ${updated.ticketNumber}: ${cleanReason}`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function reopenTicketInSupabase(
  ticketId: string,
  input: { reopeningReason: string },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (existing.status !== 'Closed') {
    return { ok: false, status: 400, error: 'Only closed tickets can be reopened.' };
  }
  const fullState = await loadSupabaseBuildXState(actorUser);
  if (!canReopenTicket(actorUser, existing, fullState.projects)) {
    return { ok: false, status: 403, error: 'You do not have permission to reopen this closed ticket.' };
  }
  const cleanReason = input.reopeningReason.trim();
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'A mandatory reopening reason is required to reopen a closed ticket.' };
  }

  const stamp = nowStamp();
  const supabase = await createSupabaseServerClient();
  // Preserve prior resolution_type, resolution_reason, and closed_* fields!
  const { data, error } = await supabase
    .from('tickets')
    .update({
      status: 'Reopened',
      reopening_reason: cleanReason,
      reopened_by_id: actorUser.id,
      reopened_by_name: actorUser.name,
      reopened_at: stamp,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error || !data) return { ok: false, status: 400, error: error?.message ?? 'Reopen failed.' };

  const updated = mapTicketRow(data);
  await insertTicketActivitySupabase({
    ticketId,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Reopened',
    previousValue: 'Closed',
    newValue: 'Reopened',
    reasonOrNote: cleanReason,
  });

  await appendAuditAndNotifySupabase({
    actor: actorUser,
    action: 'Ticket Reopened',
    summary: `Reopened ${updated.ticketNumber}: ${cleanReason}`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function retryTicketEmailDeliveryInSupabase(
  ticketId: string,
  deliveryId: string,
  actorUser: UserAccount,
): Promise<{ ok: true; delivery: TicketEmailDelivery } | { ok: false; status: number; error: string }> {
  const existing = await getRawTicketByIdSupabase(ticketId);
  if (!existing) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (actorUser.role !== 'super_admin' && !canEditTicket(actorUser, existing)) {
    return { ok: false, status: 403, error: 'Permission denied.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase
    .from('ticket_email_deliveries')
    .select('*')
    .eq('id', deliveryId)
    .eq('ticket_id', ticketId)
    .maybeSingle();
  if (!row) return { ok: false, status: 404, error: 'Email delivery log not found.' };

  const recipients = Array.isArray(row.recipients) ? (row.recipients as string[]) : [];
  const state = await loadSupabaseBuildXState(actorUser);
  let deliveryMode: TicketEmailDelivery['deliveryMode'] = 'server_queue';
  let status: TicketEmailDelivery['status'] = 'queued';
  let errorMessage: string | null = null;

  try {
    const { dispatchPersonalizedEmailItems } = await import('@/lib/email-transport');
    const relay = await dispatchPersonalizedEmailItems(
      recipients.map((email) => ({
        recipientEmail: email,
        subject: row.subject,
        text: `Follow-up notification for ticket ${existing.ticketNumber}: ${existing.title}`,
      })),
      state.settings.email,
    );
    deliveryMode = relay.deliveryMode;
    status = relay.deliveryMode === 'smtp' ? 'sent' : 'queued';
  } catch (err) {
    deliveryMode = 'failed';
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Retry failed';
  }

  const { data: updated } = await supabase
    .from('ticket_email_deliveries')
    .update({
      delivery_mode: deliveryMode,
      status,
      error_message: errorMessage,
      retry_count: row.retry_count + 1,
      last_attempt_at: new Date().toISOString(),
    })
    .eq('id', deliveryId)
    .select('*')
    .single();

  return {
    ok: true,
    delivery: {
      id: updated?.id ?? row.id,
      ticketId,
      eventType: row.event_type,
      recipients,
      subject: row.subject,
      deliveryMode,
      status,
      errorMessage: errorMessage ?? undefined,
      retryCount: updated?.retry_count ?? row.retry_count + 1,
      createdAt: row.created_at,
      lastAttemptAt: updated?.last_attempt_at ?? nowStamp(),
    },
  };
}

export async function getTicketAttachmentWithPermissionCheckSupabase(
  attachmentId: string,
  actorUser: UserAccount,
): Promise<{ ok: true; attachment: TicketAttachment } | { ok: false; status: number; error: string }> {
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase
    .from('ticket_attachments')
    .select('*')
    .eq('id', attachmentId)
    .maybeSingle();
  if (!row) return { ok: false, status: 404, error: 'Attachment metadata not found.' };

  const ticket = await getRawTicketByIdSupabase(row.ticket_id);
  if (!ticket) return { ok: false, status: 404, error: 'Parent ticket not found.' };

  const att: TicketAttachment = {
    id: row.id,
    ticketId: row.ticket_id,
    messageId: row.message_id ?? undefined,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    uploadedById: row.uploaded_by_id ?? undefined,
    uploadedByName: row.uploaded_by_name,
    uploadedByRole: row.uploaded_by_role as AuditActorRole,
    visibility: row.visibility as TicketAttachment['visibility'],
    createdAt: row.created_at,
  };

  const state = await loadSupabaseBuildXState(actorUser);
  if (!canViewAttachment(actorUser, ticket, att, state.projects)) {
    return { ok: false, status: 403, error: 'You do not have permission to download this attachment.' };
  }

  return { ok: true, attachment: att };
}
