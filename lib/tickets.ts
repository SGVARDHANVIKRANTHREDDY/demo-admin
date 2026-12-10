import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { buildRoleFormattedDispatches } from '@/lib/analytics';
import { getUserRecordById, stripUserSecrets } from '@/lib/auth';
import { allocateNextTicketNumber, getDb } from '@/lib/db';
import { dispatchEmailsThroughRelay } from '@/lib/email-transport';
import {
  canAddInternalNote,
  canAssignTicket,
  canEditTicket,
  canReopenTicket,
  canReplyToTicket,
  canViewAttachment,
  canViewTicket,
  roleIdToAuditRole,
  sanitizeTicketForViewer,
} from '@/lib/permissions';
import {
  canViewAllContactNumbers,
  canViewSupportTicketContactNumber,
  recordAuthorizedSupportContactAccess,
} from '@/lib/privacy';
import {
  computeTicketSummaryStats,
  filterTickets,
  type TicketFilterCriteria,
  validateCreateTicketInput,
} from '@/lib/tickets-helpers';
import type {
  AuditActionType,
  AuditLogEntry,
  BuildXState,
  NotificationItem,
  ProjectStatus,
  ProjectSubmission,
  TeamRequestType,
  TicketActivity,
  TicketAssignmentRecord,
  TicketAttachment,
  TicketCategory,
  TicketDetailBundle,
  TicketEmailDelivery,
  TicketMessage,
  TicketPriority,
  TicketRecord,
  TicketResolutionType,
  TicketSource,
  TicketStatus,
  TicketSummaryStats,
  TicketTeamDetails,
  TicketType,
  UserAccount,
} from '@/types/buildx';

function nowStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function readStateFromDb(db: DatabaseSync): BuildXState {
  const row = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('buildx_state') as { value_json: string } | undefined;
  if (!row) {
    throw new Error('BuildX state is not initialized.');
  }
  return JSON.parse(row.value_json) as BuildXState;
}

function saveStateToDb(db: DatabaseSync, state: BuildXState): void {
  db.prepare('UPDATE app_state_kv SET value_json = ?, updated_at = ? WHERE key = ?').run(
    JSON.stringify(state),
    nowStamp(),
    'buildx_state',
  );
}

function appendSystemAuditAndNotification(
  db: DatabaseSync,
  options: {
    actor: UserAccount;
    action: AuditActionType;
    summary: string;
    departmentCode?: string;
    projectId?: string;
    projectCode?: string;
    projectTitle?: string;
    reasonOrNote?: string;
    affectedEntity?: string;
    notification?: {
      title: string;
      description: string;
      targetRoute: string;
    };
  },
): void {
  const state = readStateFromDb(db);
  const stamp = nowStamp();
  const nextNum = 1001 + state.auditLogs.length;
  const scope =
    options.actor.role === 'student'
      ? 'student'
      : options.actor.role === 'hod' || options.actor.role === 'principal'
        ? 'principal_hod'
        : 'admin';

  const auditEntry: AuditLogEntry = {
    id: `AUD-${nextNum}`,
    timestamp: stamp,
    scope,
    actor: options.actor.name,
    actorRole: roleIdToAuditRole(options.actor.role),
    action: options.action,
    summary: options.summary,
    projectId: options.projectId,
    projectCode: options.projectCode,
    projectTitle: options.projectTitle,
    departmentCode: options.departmentCode,
    reasonOrNote: options.reasonOrNote,
    affectedEntity: options.affectedEntity,
  };

  let notifications: NotificationItem[] = state.notifications;
  if (options.notification) {
    notifications = [
      {
        id: makeId('not'),
        title: options.notification.title,
        description: options.notification.description,
        timeLabel: 'Just now',
        read: false,
        targetRoute: options.notification.targetRoute,
      },
      ...state.notifications.slice(0, 29),
    ];
  }

  saveStateToDb(db, {
    ...state,
    auditLogs: [auditEntry, ...state.auditLogs],
    notifications,
    activities: [
      {
        id: makeId('act'),
        actor: options.actor.name,
        action: options.action.toLowerCase(),
        target: options.affectedEntity || options.summary,
        timeLabel: 'Just now',
      },
      ...state.activities.slice(0, 14),
    ],
  });
}

function mapTicketRow(row: Record<string, unknown>): TicketRecord {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    title: String(row.title),
    description: String(row.description),
    category: row.category as TicketCategory,
    ticketType: row.ticket_type as TicketType,
    source: row.source as TicketSource,
    status: row.status as TicketStatus,
    priority: row.priority as TicketPriority,
    requesterId: row.requester_id ? String(row.requester_id) : undefined,
    requesterName: String(row.requester_name),
    requesterEmail: String(row.requester_email),
    requesterRole: row.requester_role as TicketRecord['requesterRole'],
    studentId: row.student_id ? String(row.student_id) : undefined,
    departmentCode: row.department_code ? String(row.department_code) : undefined,
    contactInfo: row.contact_info ? String(row.contact_info) : undefined,
    projectId: row.project_id ? String(row.project_id) : undefined,
    projectCode: row.project_code ? String(row.project_code) : undefined,
    projectTitle: row.project_title ? String(row.project_title) : undefined,
    projectRevisionCount: Number(row.project_revision_count ?? 0),
    teamDetails: row.team_details_json
      ? (JSON.parse(String(row.team_details_json)) as TicketTeamDetails)
      : undefined,
    assignedAdminId: row.assigned_admin_id ? String(row.assigned_admin_id) : undefined,
    assignedAdminName: row.assigned_admin_name ? String(row.assigned_admin_name) : undefined,
    assignedAdminEmail: row.assigned_admin_email ? String(row.assigned_admin_email) : undefined,
    assignedById: row.assigned_by_id ? String(row.assigned_by_id) : undefined,
    assignedByName: row.assigned_by_name ? String(row.assigned_by_name) : undefined,
    assignedAt: row.assigned_at ? String(row.assigned_at) : undefined,
    departmentScope: row.department_scope ? String(row.department_scope) : undefined,
    dueAt: row.due_at ? String(row.due_at) : undefined,
    slaLabel: row.sla_label ? String(row.sla_label) : undefined,
    resolutionType: row.resolution_type
      ? (String(row.resolution_type) as TicketResolutionType)
      : undefined,
    resolutionReason: row.resolution_reason ? String(row.resolution_reason) : undefined,
    resolvedById: row.resolved_by_id ? String(row.resolved_by_id) : undefined,
    resolvedByName: row.resolved_by_name ? String(row.resolved_by_name) : undefined,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : undefined,
    closedById: row.closed_by_id ? String(row.closed_by_id) : undefined,
    closedByName: row.closed_by_name ? String(row.closed_by_name) : undefined,
    closedAt: row.closed_at ? String(row.closed_at) : undefined,
    reopeningReason: row.reopening_reason ? String(row.reopening_reason) : undefined,
    reopenedById: row.reopened_by_id ? String(row.reopened_by_id) : undefined,
    reopenedByName: row.reopened_by_name ? String(row.reopened_by_name) : undefined,
    reopenedAt: row.reopened_at ? String(row.reopened_at) : undefined,
    escalated: Boolean(row.escalated),
    escalatedAt: row.escalated_at ? String(row.escalated_at) : undefined,
    createdById: row.created_by_id ? String(row.created_by_id) : undefined,
    createdByName: row.created_by_name ? String(row.created_by_name) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapMessageRow(row: Record<string, unknown>): TicketMessage {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    authorId: row.author_id ? String(row.author_id) : undefined,
    authorName: String(row.author_name),
    authorRole: row.author_role as TicketMessage['authorRole'],
    visibility: row.visibility as 'public' | 'internal',
    messageType: row.message_type as TicketMessage['messageType'],
    body: String(row.body),
    createdAt: String(row.created_at),
  };
}

function mapAttachmentRow(row: Record<string, unknown>): TicketAttachment {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    messageId: row.message_id ? String(row.message_id) : undefined,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    uploadedById: row.uploaded_by_id ? String(row.uploaded_by_id) : undefined,
    uploadedByName: String(row.uploaded_by_name),
    uploadedByRole: row.uploaded_by_role as TicketAttachment['uploadedByRole'],
    visibility: row.visibility as 'public' | 'internal',
    createdAt: String(row.created_at),
  };
}

function mapActivityRow(row: Record<string, unknown>): TicketActivity {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    actorId: row.actor_id ? String(row.actor_id) : undefined,
    actorName: String(row.actor_name),
    actorRole: row.actor_role as TicketActivity['actorRole'],
    action: String(row.action),
    previousValue: row.previous_value ? String(row.previous_value) : undefined,
    newValue: row.new_value ? String(row.new_value) : undefined,
    reasonOrNote: row.reason_or_note ? String(row.reason_or_note) : undefined,
    createdAt: String(row.created_at),
  };
}

function mapAssignmentRow(row: Record<string, unknown>): TicketAssignmentRecord {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    previousAssigneeId: row.previous_assignee_id ? String(row.previous_assignee_id) : undefined,
    previousAssigneeName: row.previous_assignee_name ? String(row.previous_assignee_name) : undefined,
    newAssigneeId: row.new_assignee_id ? String(row.new_assignee_id) : undefined,
    newAssigneeName: row.new_assignee_name ? String(row.new_assignee_name) : undefined,
    assignedById: row.assigned_by_id ? String(row.assigned_by_id) : undefined,
    assignedByName: String(row.assigned_by_name),
    note: row.note ? String(row.note) : undefined,
    createdAt: String(row.created_at),
  };
}

function mapEmailDeliveryRow(row: Record<string, unknown>): TicketEmailDelivery {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    eventType: String(row.event_type),
    recipients: JSON.parse(String(row.recipients_json)) as string[],
    subject: String(row.subject),
    deliveryMode: row.delivery_mode as TicketEmailDelivery['deliveryMode'],
    status: row.status as TicketEmailDelivery['status'],
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    retryCount: Number(row.retry_count ?? 0),
    createdAt: String(row.created_at),
    lastAttemptAt: String(row.last_attempt_at),
  };
}

function insertTicketActivity(
  db: DatabaseSync,
  input: {
    ticketId: string;
    actorId?: string;
    actorName: string;
    actorRole: TicketActivity['actorRole'];
    action: string;
    previousValue?: string;
    newValue?: string;
    reasonOrNote?: string;
    createdAt?: string;
  },
): void {
  db.prepare(`
    INSERT INTO ticket_activities (
      id, ticket_id, actor_id, actor_name, actor_role, action, previous_value, new_value, reason_or_note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    makeId('tact'),
    input.ticketId,
    input.actorId ?? null,
    input.actorName,
    input.actorRole,
    input.action,
    input.previousValue ?? null,
    input.newValue ?? null,
    input.reasonOrNote ?? null,
    input.createdAt ?? nowStamp(),
  );
}

export async function dispatchTicketEmailSafely(
  ticket: TicketRecord,
  eventType: string,
  recipients: Array<{ name: string; email: string; role: 'Student' | 'HOD' | 'Principal' | 'Custom'; departmentCode?: string }>,
  subject: string,
  body: string,
  options?: { simulateFailure?: boolean },
): Promise<TicketEmailDelivery | null> {
  if (recipients.length === 0) return null;

  const db = getDb();
  const state = readStateFromDb(db);
  const stamp = nowStamp();
  const deliveryId = makeId('temail');
  const ticketUrlPath = `/tickets/${ticket.id}`;
  const fullBody = `${body.trim()}\n\nTicket Reference: ${ticket.ticketNumber} (${ticketUrlPath})\nStatus: ${ticket.status} · Priority: ${ticket.priority}`;

  const planned = buildRoleFormattedDispatches(recipients, {
    subject,
    body: fullBody,
    senderName: state.settings.email.senderName,
    platformName: state.settings.general.platformName,
  });

  let deliveryMode: TicketEmailDelivery['deliveryMode'] = 'server_queue';
  let status: TicketEmailDelivery['status'] = 'queued';
  let errorMessage: string | undefined;

  try {
    if (options?.simulateFailure) {
      throw new Error('Simulated SMTP transport failure');
    }
    const relayRes = await dispatchEmailsThroughRelay(
      planned.dispatches,
      subject,
      state.settings.email,
    );
    deliveryMode = relayRes.deliveryMode;
    status = relayRes.deliveryMode === 'smtp' ? 'sent' : 'queued';
  } catch (err) {
    deliveryMode = 'failed';
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Email delivery failed';
  }

  db.prepare(`
    INSERT INTO ticket_email_deliveries (
      id, ticket_id, event_type, recipients_json, subject, delivery_mode, status, error_message, retry_count, created_at, last_attempt_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    deliveryId,
    ticket.id,
    eventType,
    JSON.stringify(recipients.map((r) => r.email)),
    subject,
    deliveryMode,
    status,
    errorMessage ?? null,
    0,
    stamp,
    stamp,
  );

  // Also record into emailLogs when dispatched/queued (never creates a new ticket!)
  if (status !== 'failed') {
    const latestState = readStateFromDb(db);
    const logDeliveryMode: 'smtp' | 'server_queue' =
      deliveryMode === 'smtp' ? 'smtp' : 'server_queue';
    saveStateToDb(db, {
      ...latestState,
      emailLogs: [
        {
          id: `mail-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          subject,
          audienceSummary: `${ticket.ticketNumber} (${recipients.map((r) => r.name).join(', ')})`,
          recipientCount: recipients.length,
          sentAt: stamp,
          senderEmail: latestState.settings.email.senderEmail,
          status: 'Sent',
          deliveryMode: logDeliveryMode,
          sampleRecipients: recipients.slice(0, 3).map((r) => r.email),
        },
        ...latestState.emailLogs,
      ],
    });
  } else {
    insertTicketActivity(db, {
      ticketId: ticket.id,
      actorName: 'System Mailer',
      actorRole: 'Admin',
      action: 'Email Delivery Failed',
      reasonOrNote: errorMessage,
      createdAt: stamp,
    });
  }

  return {
    id: deliveryId,
    ticketId: ticket.id,
    eventType,
    recipients: recipients.map((r) => r.email),
    subject,
    deliveryMode,
    status,
    errorMessage,
    retryCount: 0,
    createdAt: stamp,
    lastAttemptAt: stamp,
  };
}

export function getRawTicketById(ticketId: string): TicketRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM tickets WHERE id = ? OR ticket_number = ?')
    .get(ticketId, ticketId) as Record<string, unknown> | undefined;
  return row ? mapTicketRow(row) : null;
}

export function getAllRawTickets(): TicketRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM tickets ORDER BY updated_at DESC, created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapTicketRow);
}

export function listTicketsForUser(
  user: UserAccount,
  criteria: TicketFilterCriteria = {},
): {
  tickets: TicketRecord[];
  stats: TicketSummaryStats;
  visibleTotal: number;
} {
  const db = getDb();
  const state = readStateFromDb(db);
  const all = getAllRawTickets();
  const visible = all.filter((t) => canViewTicket(user, t, state.projects));
  const stats = computeTicketSummaryStats(visible);
  const filtered = filterTickets(visible, criteria).map((t) => {
    const isRequester =
      (t.requesterId && t.requesterId === user.id) ||
      t.requesterEmail.toLowerCase() === user.email.toLowerCase();
    if (canViewAllContactNumbers(user) || isRequester) {
      return t;
    }
    return {
      ...t,
      contactInfo: undefined,
    };
  });
  return {
    tickets: filtered,
    stats,
    visibleTotal: visible.length,
  };
}

export function getTicketSummaryStatsForUser(user: UserAccount): TicketSummaryStats {
  const db = getDb();
  const state = readStateFromDb(db);
  const all = getAllRawTickets();
  const visible = all.filter((t) => canViewTicket(user, t, state.projects));
  return computeTicketSummaryStats(visible);
}

export function getTicketDetailBundleForUser(
  ticketId: string,
  user: UserAccount,
): { status: 200; bundle: TicketDetailBundle } | { status: 403 | 404; error: string } {
  const db = getDb();
  const state = readStateFromDb(db);
  const ticket = getRawTicketById(ticketId);
  if (!ticket) {
    return { status: 404, error: 'Ticket not found.' };
  }
  if (!canViewTicket(user, ticket, state.projects)) {
    return { status: 403, error: 'You do not have permission to view this ticket.' };
  }

  const messages = (
    db
      .prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY created_at ASC')
      .all(ticket.id) as Array<Record<string, unknown>>
  ).map(mapMessageRow);

  const attachments = (
    db
      .prepare('SELECT * FROM ticket_attachments WHERE ticket_id = ? ORDER BY created_at DESC')
      .all(ticket.id) as Array<Record<string, unknown>>
  ).map(mapAttachmentRow);

  const activities = (
    db
      .prepare('SELECT * FROM ticket_activities WHERE ticket_id = ? ORDER BY created_at DESC')
      .all(ticket.id) as Array<Record<string, unknown>>
  ).map(mapActivityRow);

  const assignmentHistory = (
    db
      .prepare('SELECT * FROM ticket_assignment_history WHERE ticket_id = ? ORDER BY created_at DESC')
      .all(ticket.id) as Array<Record<string, unknown>>
  ).map(mapAssignmentRow);

  const emailDeliveries = (
    db
      .prepare('SELECT * FROM ticket_email_deliveries WHERE ticket_id = ? ORDER BY created_at DESC')
      .all(ticket.id) as Array<Record<string, unknown>>
  ).map(mapEmailDeliveryRow);

  const linkedProject = ticket.projectId
    ? state.projects.find((p) => p.id === ticket.projectId) ?? null
    : null;

  const isRequester =
    (ticket.requesterId && ticket.requesterId === user.id) ||
    ticket.requesterEmail.toLowerCase() === user.email.toLowerCase();
  const canViewContact =
    canViewAllContactNumbers(user) ||
    isRequester ||
    canViewSupportTicketContactNumber(user, ticket);

  if (
    canViewContact &&
    !canViewAllContactNumbers(user) &&
    !isRequester &&
    ticket.contactInfo
  ) {
    recordAuthorizedSupportContactAccess(user, ticket, 'ticket_detail_api');
  }

  const sanitizedTicket: TicketRecord = canViewContact
    ? ticket
    : { ...ticket, contactInfo: undefined };

  const rawBundle: TicketDetailBundle = {
    ticket: sanitizedTicket,
    messages,
    attachments,
    activities,
    assignmentHistory,
    emailDeliveries,
    linkedProject,
    permissions: {
      canEdit: false,
      canAssign: false,
      canReply: false,
      canInternalNote: false,
      canResolve: false,
      canClose: false,
      canReopen: false,
      canEscalate: false,
      canReviewProject: false,
      isReadOnlyClosedByOtherAdmin: false,
    },
  };

  return {
    status: 200,
    bundle: sanitizeTicketForViewer(rawBundle, user, state.projects),
  };
}

export async function createTicketOnServer(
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
    attachments?: Array<{
      id: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    }>;
  },
  actorUser: UserAccount,
): Promise<{
  ok: true;
  ticket: TicketRecord;
  duplicatePrevented?: boolean;
} | {
  ok: false;
  status: number;
  error: string;
  errors?: Record<string, string>;
}> {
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
      error: Object.values(validation.errors)[0] ?? 'Invalid ticket payload.',
      errors: validation.errors,
    };
  }

  // Students can only create tickets for themselves and cannot assign admins directly
  if (actorUser.role === 'student') {
    if (input.ticketType === 'Project Review') {
      return {
        ok: false,
        status: 403,
        error: 'Project Review tickets are automatically created from project submissions.',
      };
    }
    if (input.assignedAdminId) {
      return {
        ok: false,
        status: 403,
        error: 'Students cannot assign tickets to administrators.',
      };
    }
  }

  if (input.assignedAdminId && !canAssignTicket(actorUser)) {
    return {
      ok: false,
      status: 403,
      error: 'Only Super Admin can assign tickets upon creation.',
    };
  }

  const db = getDb();
  const state = readStateFromDb(db);
  const stamp = nowStamp();

  // Prevent duplicate Project Review tickets
  if (input.ticketType === 'Project Review' && input.projectId) {
    const existing = db
      .prepare("SELECT * FROM tickets WHERE project_id = ? AND ticket_type = 'Project Review'")
      .get(input.projectId) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        ok: true,
        ticket: mapTicketRow(existing),
        duplicatePrevented: true,
      };
    }
  }

  const linkedProject = input.projectId
    ? state.projects.find((p) => p.id === input.projectId)
    : undefined;

  if (input.projectId && !linkedProject) {
    return { ok: false, status: 404, error: 'Linked project not found.' };
  }

  let assignee: UserAccount | undefined;
  if (input.assignedAdminId) {
    const found = getUserRecordById(input.assignedAdminId);
    if (!found || !found.active || (found.role !== 'admin' && found.role !== 'super_admin')) {
      return { ok: false, status: 400, error: 'Selected assignee must be an active Admin account.' };
    }
    assignee = stripUserSecrets(found);
  }

  const requesterId =
    actorUser.role === 'student' ? actorUser.id : input.requesterId;
  const requesterName =
    actorUser.role === 'student' ? actorUser.name : input.requesterName.trim();
  const requesterEmail =
    actorUser.role === 'student' ? actorUser.email : input.requesterEmail.trim();
  const requesterRole: TicketRecord['requesterRole'] =
    actorUser.role === 'student'
      ? 'Student'
      : (input.requesterRole ?? 'Student');
  const studentId =
    actorUser.role === 'student'
      ? actorUser.studentId ?? input.studentId
      : input.studentId?.trim() || undefined;
  const departmentCode =
    input.departmentCode?.trim() ||
    linkedProject?.departmentCode ||
    actorUser.departmentCode ||
    undefined;

  const ticketId = makeId('tkt');
  let ticketNumber = '';
  const initialStatus: TicketStatus = assignee ? 'Assigned' : 'New';
  const slaLabel =
    input.priority === 'Urgent'
      ? '4h SLA'
      : input.priority === 'High'
        ? '12h SLA'
        : '24h SLA';

  db.exec('BEGIN IMMEDIATE;');
  try {
    ticketNumber = allocateNextTicketNumber(db);
    db.prepare(`
      INSERT INTO tickets (
        id, ticket_number, title, description, category, ticket_type, source, status, priority,
        requester_id, requester_name, requester_email, requester_role, student_id, department_code,
        contact_info, project_id, project_code, project_title, project_revision_count,
        team_details_json, assigned_admin_id, assigned_admin_name, assigned_admin_email,
        assigned_by_id, assigned_by_name, assigned_at, department_scope, due_at, sla_label,
        escalated, created_by_id, created_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticketId,
      ticketNumber,
      input.title.trim(),
      input.description.trim(),
      input.category,
      input.ticketType,
      input.source,
      initialStatus,
      input.priority,
      requesterId ?? null,
      requesterName,
      requesterEmail,
      requesterRole,
      studentId ?? null,
      departmentCode ?? null,
      input.contactInfo?.trim() || null,
      linkedProject?.id ?? null,
      linkedProject?.code ?? null,
      linkedProject?.title ?? null,
      0,
      input.teamDetails ? JSON.stringify(input.teamDetails) : null,
      assignee?.id ?? null,
      assignee?.name ?? null,
      assignee?.email ?? null,
      assignee ? actorUser.id : null,
      assignee ? actorUser.name : null,
      assignee ? stamp : null,
      departmentCode ?? null,
      null,
      slaLabel,
      input.priority === 'Urgent' ? 1 : 0,
      actorUser.id,
      actorUser.name,
      stamp,
      stamp,
    );

    insertTicketActivity(db, {
      ticketId,
      actorId: actorUser.id,
      actorName: actorUser.name,
      actorRole: roleIdToAuditRole(actorUser.role),
      action: 'Ticket Created',
      newValue: initialStatus,
      reasonOrNote: `Created ${input.ticketType} ticket via ${input.source}.`,
      createdAt: stamp,
    });

    if (assignee) {
      db.prepare(`
        INSERT INTO ticket_assignment_history (
          id, ticket_id, previous_assignee_id, previous_assignee_name, new_assignee_id, new_assignee_name,
          assigned_by_id, assigned_by_name, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        makeId('tah'),
        ticketId,
        null,
        null,
        assignee.id,
        assignee.name,
        actorUser.id,
        actorUser.name,
        'Assigned on ticket creation.',
        stamp,
      );
      insertTicketActivity(db, {
        ticketId,
        actorId: actorUser.id,
        actorName: actorUser.name,
        actorRole: roleIdToAuditRole(actorUser.role),
        action: 'Ticket Assigned',
        newValue: assignee.name,
        createdAt: stamp,
      });
    }

    if (input.attachments && input.attachments.length > 0) {
      for (const att of input.attachments) {
        db.prepare(`
          INSERT INTO ticket_attachments (
            id, ticket_id, message_id, file_name, mime_type, size_bytes,
            uploaded_by_id, uploaded_by_name, uploaded_by_role, visibility, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          att.id,
          ticketId,
          null,
          att.fileName,
          att.mimeType,
          att.sizeBytes,
          actorUser.id,
          actorUser.name,
          roleIdToAuditRole(actorUser.role),
          'public',
          stamp,
        );
      }
      insertTicketActivity(db, {
        ticketId,
        actorId: actorUser.id,
        actorName: actorUser.name,
        actorRole: roleIdToAuditRole(actorUser.role),
        action: 'Attachment Uploaded',
        newValue: `${input.attachments.length} file(s)`,
        createdAt: stamp,
      });
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const created = getRawTicketById(ticketId)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Created',
    summary: `Created ${created.ticketNumber}: ${created.title} (${created.ticketType})`,
    departmentCode: created.departmentCode,
    projectId: created.projectId,
    projectCode: created.projectCode,
    projectTitle: created.projectTitle,
    affectedEntity: created.ticketNumber,
    notification: {
      title: `New Ticket ${created.ticketNumber}`,
      description: `${created.title} (${created.ticketType}) submitted by ${created.requesterName}.`,
      targetRoute: `/tickets/${created.id}`,
    },
  });

  await dispatchTicketEmailSafely(
    created,
    'ticket_created',
    [
      {
        name: created.requesterName,
        email: created.requesterEmail,
        role: created.requesterRole === 'Student' ? 'Student' : 'Custom',
        departmentCode: created.departmentCode,
      },
      ...(assignee
        ? [
            {
              name: assignee.name,
              email: assignee.email,
              role: 'Custom' as const,
              departmentCode: assignee.departmentCode,
            },
          ]
        : []),
    ],
    `[${created.ticketNumber}] Ticket Received: ${created.title}`,
    `Your ${created.ticketType} ticket "${created.title}" has been logged with priority ${created.priority}.`,
  );

  return { ok: true, ticket: created };
}

export function ensureLinkedProjectReviewTicketSync(
  db: DatabaseSync,
  project: ProjectSubmission,
  actorUser: UserAccount,
  requesterEmail?: string,
): { ticket: TicketRecord; created: boolean } {
  const existing = db
    .prepare("SELECT * FROM tickets WHERE project_id = ? AND ticket_type = 'Project Review'")
    .get(project.id) as Record<string, unknown> | undefined;
  if (existing) {
    return { ticket: mapTicketRow(existing), created: false };
  }

  const stamp = nowStamp();
  const ticketId = makeId('tkt');
  let ticketNumber = '';

  const studentRow = db
    .prepare('SELECT * FROM users WHERE lower(student_id) = ? OR lower(name) = ? LIMIT 1')
    .get(project.studentId.toLowerCase(), project.studentName.toLowerCase()) as
    | Record<string, unknown>
    | undefined;

  const resolvedEmail =
    requesterEmail?.trim() ||
    (studentRow?.email ? String(studentRow.email) : undefined) ||
    `${project.studentName.toLowerCase().replace(/[^a-z]+/g, '.')}@student.buildx.edu`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    // Re-check inside IMMEDIATE transaction to guarantee zero duplicates under concurrency
    const doubleCheck = db
      .prepare("SELECT * FROM tickets WHERE project_id = ? AND ticket_type = 'Project Review'")
      .get(project.id) as Record<string, unknown> | undefined;
    if (doubleCheck) {
      db.exec('COMMIT;');
      return { ticket: mapTicketRow(doubleCheck), created: false };
    }

    ticketNumber = allocateNextTicketNumber(db);
    db.prepare(`
      INSERT INTO tickets (
        id, ticket_number, title, description, category, ticket_type, source, status, priority,
        requester_id, requester_name, requester_email, requester_role, student_id, department_code,
        project_id, project_code, project_title, project_revision_count, department_scope, sla_label,
        created_by_id, created_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticketId,
      ticketNumber,
      `Project Review: ${project.title}`,
      `Linked Project Review ticket for ${project.code} (${project.title}) submitted in ${project.departmentCode}. Abstract: ${project.abstract}`,
      'Project Submission',
      'Project Review',
      'Project Upload',
      'New',
      'Normal',
      studentRow?.id ? String(studentRow.id) : null,
      project.studentName,
      resolvedEmail,
      'Student',
      project.studentId,
      project.departmentCode,
      project.id,
      project.code,
      project.title,
      0,
      project.departmentCode,
      '72h Review SLA',
      actorUser.id,
      actorUser.name,
      stamp,
      stamp,
    );

    insertTicketActivity(db, {
      ticketId,
      actorId: actorUser.id,
      actorName: actorUser.name,
      actorRole: roleIdToAuditRole(actorUser.role),
      action: 'Ticket Created',
      newValue: 'New',
      reasonOrNote: `Automatically created linked Project Review ticket for ${project.code}.`,
      createdAt: stamp,
    });

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { ticket: getRawTicketById(ticketId)!, created: true };
}

export function syncProjectDecisionToLinkedTicket(
  db: DatabaseSync,
  project: ProjectSubmission,
  newProjectStatus: ProjectStatus,
  note: string | undefined,
  actorUser: UserAccount,
): TicketRecord {
  const { ticket } = ensureLinkedProjectReviewTicketSync(db, project, actorUser);
  const stamp = nowStamp();

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: `Project Decision: ${newProjectStatus}`,
    previousValue: project.status,
    newValue: newProjectStatus,
    reasonOrNote: note,
    createdAt: stamp,
  });

  if (note?.trim()) {
    db.prepare(`
      INSERT INTO ticket_messages (
        id, ticket_id, author_id, author_name, author_role, visibility, message_type, body, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      makeId('tmsg'),
      ticket.id,
      actorUser.id,
      actorUser.name,
      roleIdToAuditRole(actorUser.role),
      'public',
      newProjectStatus === 'Revision Required' ? 'info_request' : 'reply',
      `[Project Review Decision: ${newProjectStatus}] ${note.trim()}`,
      stamp,
    );
  }

  // Keep project status and ticket status independent while advancing ticket workflow appropriately
  let nextTicketStatus: TicketStatus = ticket.status;
  if (newProjectStatus === 'Revision Required' && ticket.status !== 'Closed') {
    nextTicketStatus = 'Waiting for Student';
  } else if (
    newProjectStatus === 'Under Review' &&
    (ticket.status === 'New' || ticket.status === 'Assigned')
  ) {
    nextTicketStatus = 'In Progress';
  }

  if (nextTicketStatus !== ticket.status) {
    insertTicketActivity(db, {
      ticketId: ticket.id,
      actorId: actorUser.id,
      actorName: actorUser.name,
      actorRole: roleIdToAuditRole(actorUser.role),
      action: 'Status Changed',
      previousValue: ticket.status,
      newValue: nextTicketStatus,
      reasonOrNote: `Synced workflow stage after project moved to ${newProjectStatus}.`,
      createdAt: stamp,
    });
  }

  db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(
    nextTicketStatus,
    stamp,
    ticket.id,
  );

  return getRawTicketById(ticket.id)!;
}

export function syncProjectCommentToLinkedTicket(
  db: DatabaseSync,
  project: ProjectSubmission,
  commentText: string,
  actorUser: UserAccount,
): TicketRecord {
  const { ticket } = ensureLinkedProjectReviewTicketSync(db, project, actorUser);
  const stamp = nowStamp();

  db.prepare(`
    INSERT INTO ticket_messages (
      id, ticket_id, author_id, author_name, author_role, visibility, message_type, body, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    makeId('tmsg'),
    ticket.id,
    actorUser.id,
    actorUser.name,
    roleIdToAuditRole(actorUser.role),
    'public',
    'reply',
    commentText.trim(),
    stamp,
  );

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Public Reply Added',
    reasonOrNote: `Review comment synced from ${project.code}.`,
    createdAt: stamp,
  });

  db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').run(stamp, ticket.id);
  return getRawTicketById(ticket.id)!;
}

export function recordProjectRevisionOnLinkedTicket(
  db: DatabaseSync,
  project: ProjectSubmission,
  revisionNote: string,
  documentName: string,
  actorUser: UserAccount,
): TicketRecord {
  const { ticket } = ensureLinkedProjectReviewTicketSync(db, project, actorUser);
  const stamp = nowStamp();
  const nextRevisionCount = (ticket.projectRevisionCount ?? 0) + 1;

  // Never create a duplicate ticket; update/reopen the same linked ticket
  const prevStatus = ticket.status;
  const nextStatus: TicketStatus =
    prevStatus === 'Closed' || prevStatus === 'Resolved'
      ? 'Reopened'
      : prevStatus === 'Waiting for Student'
        ? ticket.assignedAdminId
          ? 'In Progress'
          : 'New'
        : prevStatus;

  db.prepare(`
    UPDATE tickets
    SET status = ?,
        project_revision_count = ?,
        reopening_reason = COALESCE(?, reopening_reason),
        reopened_by_id = CASE WHEN ? = 'Reopened' THEN ? ELSE reopened_by_id END,
        reopened_by_name = CASE WHEN ? = 'Reopened' THEN ? ELSE reopened_by_name END,
        reopened_at = CASE WHEN ? = 'Reopened' THEN ? ELSE reopened_at END,
        updated_at = ?
    WHERE id = ?
  `).run(
    nextStatus,
    nextRevisionCount,
    nextStatus === 'Reopened' ? `Revision #${nextRevisionCount}: ${revisionNote}` : null,
    nextStatus,
    actorUser.id,
    nextStatus,
    actorUser.name,
    nextStatus,
    stamp,
    stamp,
    ticket.id,
  );

  db.prepare(`
    INSERT INTO ticket_messages (
      id, ticket_id, author_id, author_name, author_role, visibility, message_type, body, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    makeId('tmsg'),
    ticket.id,
    actorUser.id,
    actorUser.name,
    roleIdToAuditRole(actorUser.role),
    'public',
    'reply',
    `Revised document uploaded (${documentName}, Revision #${nextRevisionCount}): ${revisionNote}`,
    stamp,
  );

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Project Revision Submitted',
    previousValue: prevStatus,
    newValue: nextStatus,
    reasonOrNote: `${documentName} · ${revisionNote}`,
    createdAt: stamp,
  });

  return getRawTicketById(ticket.id)!;
}

export async function assignTicketOnServer(
  ticketId: string,
  assigneeId: string,
  actorUser: UserAccount,
  note?: string,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  if (!canAssignTicket(actorUser)) {
    return { ok: false, status: 403, error: 'Only Super Admin can assign or reassign tickets.' };
  }

  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) {
    return { ok: false, status: 404, error: 'Ticket not found.' };
  }

  const assigneeRow = getUserRecordById(assigneeId);
  if (
    !assigneeRow ||
    !assigneeRow.active ||
    (assigneeRow.role !== 'admin' && assigneeRow.role !== 'super_admin')
  ) {
    return { ok: false, status: 400, error: 'Select an active Admin or Super Admin account.' };
  }
  const assignee = stripUserSecrets(assigneeRow);

  const stamp = nowStamp();
  const isReassign = Boolean(ticket.assignedAdminId);
  const nextStatus: TicketStatus =
    ticket.status === 'New' ? 'Assigned' : ticket.status;

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      UPDATE tickets
      SET assigned_admin_id = ?, assigned_admin_name = ?, assigned_admin_email = ?,
          assigned_by_id = ?, assigned_by_name = ?, assigned_at = ?,
          status = ?, updated_at = ?
      WHERE id = ?
    `).run(
      assignee.id,
      assignee.name,
      assignee.email,
      actorUser.id,
      actorUser.name,
      stamp,
      nextStatus,
      stamp,
      ticket.id,
    );

    db.prepare(`
      INSERT INTO ticket_assignment_history (
        id, ticket_id, previous_assignee_id, previous_assignee_name, new_assignee_id, new_assignee_name,
        assigned_by_id, assigned_by_name, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      makeId('tah'),
      ticket.id,
      ticket.assignedAdminId ?? null,
      ticket.assignedAdminName ?? null,
      assignee.id,
      assignee.name,
      actorUser.id,
      actorUser.name,
      note?.trim() || null,
      stamp,
    );

    insertTicketActivity(db, {
      ticketId: ticket.id,
      actorId: actorUser.id,
      actorName: actorUser.name,
      actorRole: roleIdToAuditRole(actorUser.role),
      action: isReassign ? 'Ticket Reassigned' : 'Ticket Assigned',
      previousValue: ticket.assignedAdminName ?? 'Unassigned',
      newValue: assignee.name,
      reasonOrNote: note?.trim(),
      createdAt: stamp,
    });

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const updated = getRawTicketById(ticket.id)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Assigned',
    summary: `${isReassign ? 'Reassigned' : 'Assigned'} ${updated.ticketNumber} to ${assignee.name}`,
    departmentCode: updated.departmentCode,
    projectId: updated.projectId,
    projectCode: updated.projectCode,
    reasonOrNote: note?.trim(),
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Ticket Assigned: ${updated.ticketNumber}`,
      description: `${updated.title} assigned to ${assignee.name} by ${actorUser.name}.`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  await dispatchTicketEmailSafely(
    updated,
    isReassign ? 'ticket_reassigned' : 'ticket_assigned',
    [
      {
        name: assignee.name,
        email: assignee.email,
        role: 'Custom',
        departmentCode: assignee.departmentCode,
      },
    ],
    `[${updated.ticketNumber}] Ticket Assigned to You: ${updated.title}`,
    `${actorUser.name} assigned ticket ${updated.ticketNumber} ("${updated.title}") to you.${note?.trim() ? `\n\nAssignment note: ${note.trim()}` : ''}`,
  );

  return { ok: true, ticket: updated };
}

export async function bulkAssignTicketsOnServer(
  ticketIds: string[],
  assigneeId: string,
  actorUser: UserAccount,
  note?: string,
): Promise<{ ok: true; updatedCount: number } | { ok: false; status: number; error: string }> {
  if (!canAssignTicket(actorUser)) {
    return { ok: false, status: 403, error: 'Only Super Admin can bulk-assign tickets.' };
  }
  if (ticketIds.length === 0) {
    return { ok: false, status: 400, error: 'Select at least one ticket to assign.' };
  }

  let updatedCount = 0;
  for (const tid of ticketIds) {
    const res = await assignTicketOnServer(tid, assigneeId, actorUser, note);
    if (!res.ok) return res;
    updatedCount += 1;
  }
  return { ok: true, updatedCount };
}

export async function updateTicketPriorityOnServer(
  ticketId: string,
  priority: TicketPriority,
  actorUser: UserAccount,
  note?: string,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to update priority for this ticket.',
    };
  }

  if (ticket.priority === priority) return { ok: true, ticket };

  const stamp = nowStamp();
  db.prepare('UPDATE tickets SET priority = ?, updated_at = ? WHERE id = ?').run(
    priority,
    stamp,
    ticket.id,
  );
  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Priority Changed',
    previousValue: ticket.priority,
    newValue: priority,
    reasonOrNote: note?.trim(),
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;
  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Updated',
    summary: `Changed ${updated.ticketNumber} priority from ${ticket.priority} to ${priority}`,
    departmentCode: updated.departmentCode,
    affectedEntity: updated.ticketNumber,
  });

  return { ok: true, ticket: updated };
}

export async function updateTicketStatusOnServer(
  ticketId: string,
  newStatus: TicketStatus,
  actorUser: UserAccount,
  note?: string,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  if (newStatus === 'Closed') {
    return closeTicketOnServer(ticketId, { resolutionReason: note ?? '' }, actorUser);
  }
  if (newStatus === 'Reopened') {
    return reopenTicketOnServer(ticketId, { reopeningReason: note ?? '' }, actorUser);
  }

  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to change the status of this ticket.',
    };
  }
  if (ticket.status === 'Closed') {
    return {
      ok: false,
      status: 400,
      error: 'Closed tickets must be reopened with a mandatory reason before changing status.',
    };
  }

  const stamp = nowStamp();
  db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(
    newStatus,
    stamp,
    ticket.id,
  );

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Status Changed',
    previousValue: ticket.status,
    newValue: newStatus,
    reasonOrNote: note?.trim(),
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Updated',
    summary: `Changed ${updated.ticketNumber} status from ${ticket.status} to ${newStatus}`,
    departmentCode: updated.departmentCode,
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Ticket ${updated.ticketNumber} → ${newStatus}`,
      description: `${updated.title} status updated by ${actorUser.name}.`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  await dispatchTicketEmailSafely(
    updated,
    'status_changed',
    [
      {
        name: updated.requesterName,
        email: updated.requesterEmail,
        role: updated.requesterRole === 'Student' ? 'Student' : 'Custom',
        departmentCode: updated.departmentCode,
      },
    ],
    `[${updated.ticketNumber}] Status Updated to ${newStatus}`,
    `Your ticket "${updated.title}" has been updated from ${ticket.status} to ${newStatus}.${note?.trim() ? `\n\nNote: ${note.trim()}` : ''}`,
  );

  return { ok: true, ticket: updated };
}

export async function escalateTicketOnServer(
  ticketId: string,
  actorUser: UserAccount,
  reason: string,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return { ok: false, status: 403, error: 'You do not have permission to escalate this ticket.' };
  }
  if (ticket.status === 'Closed') {
    return { ok: false, status: 400, error: 'Closed tickets cannot be escalated.' };
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'Provide an escalation reason.' };
  }

  const stamp = nowStamp();
  const nextPriority: TicketPriority =
    ticket.priority === 'Low' || ticket.priority === 'Normal' ? 'High' : ticket.priority;

  db.prepare(
    'UPDATE tickets SET escalated = 1, escalated_at = ?, priority = ?, updated_at = ? WHERE id = ?',
  ).run(stamp, nextPriority, stamp, ticket.id);

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Escalated',
    previousValue: ticket.priority,
    newValue: `Escalated (${nextPriority})`,
    reasonOrNote: cleanReason,
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;
  const superAdmin = getUserRecordById('usr-super-1');

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Updated',
    summary: `Escalated ${updated.ticketNumber} (${cleanReason})`,
    departmentCode: updated.departmentCode,
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Escalated Ticket ${updated.ticketNumber}`,
      description: `${updated.title} escalated by ${actorUser.name}: ${cleanReason}`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  if (superAdmin) {
    await dispatchTicketEmailSafely(
      updated,
      'ticket_escalated',
      [{ name: superAdmin.name, email: superAdmin.email, role: 'Custom' }],
      `[ESCALATED] [${updated.ticketNumber}] ${updated.title}`,
      `${actorUser.name} escalated ticket ${updated.ticketNumber}.\n\nReason: ${cleanReason}`,
    );
  }

  return { ok: true, ticket: updated };
}

export async function addTicketMessageOnServer(
  ticketId: string,
  input: {
    body: string;
    visibility: 'public' | 'internal';
    requestMoreInfo?: boolean;
    attachments?: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
    simulateEmailFailure?: boolean;
  },
  actorUser: UserAccount,
): Promise<{
  ok: true;
  ticket: TicketRecord;
  message: TicketMessage;
  emailDelivery?: TicketEmailDelivery | null;
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const db = getDb();
  const state = readStateFromDb(db);
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };

  const cleanBody = input.body.trim();
  if (!cleanBody) {
    return { ok: false, status: 400, error: 'Message body cannot be empty.' };
  }

  if (input.visibility === 'internal') {
    if (!canAddInternalNote(actorUser, ticket)) {
      return {
        ok: false,
        status: 403,
        error: 'You are not authorized to add private internal notes on this ticket.',
      };
    }
  } else {
    if (!canReplyToTicket(actorUser, ticket, state.projects)) {
      return {
        ok: false,
        status: 403,
        error: 'You are not authorized to reply on this ticket.',
      };
    }
  }

  const stamp = nowStamp();
  const msgId = makeId('tmsg');
  const messageType: TicketMessage['messageType'] =
    input.visibility === 'internal'
      ? 'internal_note'
      : input.requestMoreInfo
        ? 'info_request'
        : 'reply';

  let nextStatus = ticket.status;
  if (input.visibility === 'public') {
    if (input.requestMoreInfo && actorUser.role !== 'student') {
      nextStatus = 'Waiting for Student';
    } else if (actorUser.role === 'student' && ticket.status === 'Waiting for Student') {
      nextStatus = ticket.assignedAdminId ? 'In Progress' : 'New';
    }
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      INSERT INTO ticket_messages (
        id, ticket_id, author_id, author_name, author_role, visibility, message_type, body, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgId,
      ticket.id,
      actorUser.id,
      actorUser.name,
      roleIdToAuditRole(actorUser.role),
      input.visibility,
      messageType,
      cleanBody,
      stamp,
    );

    if (input.attachments && input.attachments.length > 0) {
      for (const att of input.attachments) {
        db.prepare(`
          INSERT INTO ticket_attachments (
            id, ticket_id, message_id, file_name, mime_type, size_bytes,
            uploaded_by_id, uploaded_by_name, uploaded_by_role, visibility, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          att.id,
          ticket.id,
          msgId,
          att.fileName,
          att.mimeType,
          att.sizeBytes,
          actorUser.id,
          actorUser.name,
          roleIdToAuditRole(actorUser.role),
          input.visibility,
          stamp,
        );
      }
      insertTicketActivity(db, {
        ticketId: ticket.id,
        actorId: actorUser.id,
        actorName: actorUser.name,
        actorRole: roleIdToAuditRole(actorUser.role),
        action: 'Attachment Uploaded',
        newValue: `${input.attachments.length} file(s)`,
        createdAt: stamp,
      });
    }

    if (nextStatus !== ticket.status) {
      db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        stamp,
        ticket.id,
      );
      insertTicketActivity(db, {
        ticketId: ticket.id,
        actorId: actorUser.id,
        actorName: actorUser.name,
        actorRole: roleIdToAuditRole(actorUser.role),
        action: input.requestMoreInfo ? 'Information Requested' : 'Status Changed',
        previousValue: ticket.status,
        newValue: nextStatus,
        createdAt: stamp,
      });
    } else {
      db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').run(stamp, ticket.id);
    }

    insertTicketActivity(db, {
      ticketId: ticket.id,
      actorId: actorUser.id,
      actorName: actorUser.name,
      actorRole: roleIdToAuditRole(actorUser.role),
      action:
        input.visibility === 'internal'
          ? 'Internal Note Added'
          : input.requestMoreInfo
            ? 'Information Requested'
            : 'Public Reply Added',
      reasonOrNote: input.visibility === 'internal' ? 'Private staff note recorded' : undefined,
      createdAt: stamp,
    });

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const updated = getRawTicketById(ticket.id)!;
  const savedMessage = mapMessageRow(
    db.prepare('SELECT * FROM ticket_messages WHERE id = ?').get(msgId) as Record<string, unknown>,
  );

  // CRITICAL: Private internal notes must NEVER be emailed or exposed in student-facing notifications!
  let emailDelivery: TicketEmailDelivery | null = null;
  if (input.visibility === 'public') {
    const recipients: Array<{
      name: string;
      email: string;
      role: 'Student' | 'HOD' | 'Principal' | 'Custom';
      departmentCode?: string;
    }> = [];

    if (actorUser.role === 'student') {
      if (updated.assignedAdminEmail && updated.assignedAdminName) {
        recipients.push({
          name: updated.assignedAdminName,
          email: updated.assignedAdminEmail,
          role: 'Custom',
        });
      } else {
        const superAdmin = getUserRecordById('usr-super-1');
        if (superAdmin) {
          recipients.push({ name: superAdmin.name, email: superAdmin.email, role: 'Custom' });
        }
      }
    } else {
      recipients.push({
        name: updated.requesterName,
        email: updated.requesterEmail,
        role: updated.requesterRole === 'Student' ? 'Student' : 'Custom',
        departmentCode: updated.departmentCode,
      });
    }

    appendSystemAuditAndNotification(db, {
      actor: actorUser,
      action: 'Ticket Updated',
      summary: `${actorUser.name} ${input.requestMoreInfo ? 'requested information on' : 'replied to'} ${updated.ticketNumber}`,
      departmentCode: updated.departmentCode,
      affectedEntity: updated.ticketNumber,
      notification: {
        title: input.requestMoreInfo
          ? `More Info Requested: ${updated.ticketNumber}`
          : `New Reply on ${updated.ticketNumber}`,
        description: `${actorUser.name} posted a reply on "${updated.title}".`,
        targetRoute: `/tickets/${updated.id}`,
      },
    });

    emailDelivery = await dispatchTicketEmailSafely(
      updated,
      input.requestMoreInfo ? 'more_info_requested' : 'public_reply',
      recipients,
      `[${updated.ticketNumber}] ${input.requestMoreInfo ? 'Additional Information Requested' : 'New Reply'}: ${updated.title}`,
      `${actorUser.name} (${roleIdToAuditRole(actorUser.role)}) wrote:\n\n${cleanBody}`,
      { simulateFailure: input.simulateEmailFailure },
    );
  } else {
    appendSystemAuditAndNotification(db, {
      actor: actorUser,
      action: 'Ticket Updated',
      summary: `Added internal staff note on ${updated.ticketNumber}`,
      departmentCode: updated.departmentCode,
      affectedEntity: updated.ticketNumber,
    });
  }

  return { ok: true, ticket: updated, message: savedMessage, emailDelivery };
}

export async function resolveTicketOnServer(
  ticketId: string,
  input: {
    resolutionType: TicketResolutionType;
    resolutionReason: string;
  },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return { ok: false, status: 403, error: 'You do not have permission to resolve this ticket.' };
  }
  if (ticket.status === 'Closed') {
    return { ok: false, status: 400, error: 'Ticket is already closed.' };
  }
  const cleanReason = input.resolutionReason.trim();
  if (!cleanReason) {
    return { ok: false, status: 400, error: 'Provide a resolution summary or reason.' };
  }

  const stamp = nowStamp();
  db.prepare(`
    UPDATE tickets
    SET status = 'Resolved',
        resolution_type = ?,
        resolution_reason = ?,
        resolved_by_id = ?,
        resolved_by_name = ?,
        resolved_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    input.resolutionType,
    cleanReason,
    actorUser.id,
    actorUser.name,
    stamp,
    stamp,
    ticket.id,
  );

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Resolved',
    previousValue: ticket.status,
    newValue: 'Resolved',
    reasonOrNote: `${input.resolutionType}: ${cleanReason}`,
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Resolved',
    summary: `Resolved ${updated.ticketNumber} (${input.resolutionType})`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Ticket Resolved: ${updated.ticketNumber}`,
      description: `${updated.title} marked Resolved (${input.resolutionType}).`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  await dispatchTicketEmailSafely(
    updated,
    'ticket_resolved',
    [
      {
        name: updated.requesterName,
        email: updated.requesterEmail,
        role: updated.requesterRole === 'Student' ? 'Student' : 'Custom',
        departmentCode: updated.departmentCode,
      },
    ],
    `[${updated.ticketNumber}] Ticket Resolved: ${updated.title}`,
    `Your ticket "${updated.title}" has been marked Resolved (${input.resolutionType}).\n\nResolution notes:\n${cleanReason}`,
  );

  return { ok: true, ticket: updated };
}

export async function closeTicketOnServer(
  ticketId: string,
  input: {
    resolutionType?: TicketResolutionType;
    resolutionReason: string;
  },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return { ok: false, status: 403, error: 'You do not have permission to close this ticket.' };
  }
  if (ticket.status === 'Closed') {
    return { ok: false, status: 400, error: 'Ticket is already closed.' };
  }

  const cleanReason = input.resolutionReason.trim();
  if (!cleanReason) {
    return {
      ok: false,
      status: 400,
      error: 'A mandatory resolution/closure reason is required to close a ticket.',
    };
  }

  const stamp = nowStamp();
  const resolutionType = input.resolutionType ?? ticket.resolutionType ?? 'Fixed';

  db.prepare(`
    UPDATE tickets
    SET status = 'Closed',
        resolution_type = ?,
        resolution_reason = ?,
        resolved_by_id = COALESCE(resolved_by_id, ?),
        resolved_by_name = COALESCE(resolved_by_name, ?),
        resolved_at = COALESCE(resolved_at, ?),
        closed_by_id = ?,
        closed_by_name = ?,
        closed_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    resolutionType,
    cleanReason,
    actorUser.id,
    actorUser.name,
    stamp,
    actorUser.id,
    actorUser.name,
    stamp,
    stamp,
    ticket.id,
  );

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Closed',
    previousValue: ticket.status,
    newValue: 'Closed',
    reasonOrNote: cleanReason,
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Closed',
    summary: `Closed ${updated.ticketNumber} (${resolutionType})`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Ticket Closed: ${updated.ticketNumber}`,
      description: `${updated.title} closed by ${actorUser.name}.`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  await dispatchTicketEmailSafely(
    updated,
    'ticket_closed',
    [
      {
        name: updated.requesterName,
        email: updated.requesterEmail,
        role: updated.requesterRole === 'Student' ? 'Student' : 'Custom',
        departmentCode: updated.departmentCode,
      },
    ],
    `[${updated.ticketNumber}] Ticket Closed: ${updated.title}`,
    `Your ticket "${updated.title}" has been closed.\n\nClosure Reason:\n${cleanReason}`,
  );

  return { ok: true, ticket: updated };
}

export async function reopenTicketOnServer(
  ticketId: string,
  input: { reopeningReason: string },
  actorUser: UserAccount,
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const state = readStateFromDb(db);
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (ticket.status !== 'Closed') {
    return { ok: false, status: 400, error: 'Only closed tickets can be reopened.' };
  }
  if (!canReopenTicket(actorUser, ticket, state.projects)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to reopen this closed ticket.',
    };
  }

  const cleanReason = input.reopeningReason.trim();
  if (!cleanReason) {
    return {
      ok: false,
      status: 400,
      error: 'A mandatory reopening reason is required to reopen a closed ticket.',
    };
  }

  const stamp = nowStamp();
  // IMPORTANT: Preserve previous resolution_type, resolution_reason, closed_by_*, and closed_at!
  db.prepare(`
    UPDATE tickets
    SET status = 'Reopened',
        reopening_reason = ?,
        reopened_by_id = ?,
        reopened_by_name = ?,
        reopened_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(cleanReason, actorUser.id, actorUser.name, stamp, stamp, ticket.id);

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Ticket Reopened',
    previousValue: 'Closed',
    newValue: 'Reopened',
    reasonOrNote: cleanReason,
    createdAt: stamp,
  });

  const updated = getRawTicketById(ticket.id)!;

  appendSystemAuditAndNotification(db, {
    actor: actorUser,
    action: 'Ticket Reopened',
    summary: `Reopened ${updated.ticketNumber}: ${cleanReason}`,
    departmentCode: updated.departmentCode,
    reasonOrNote: cleanReason,
    affectedEntity: updated.ticketNumber,
    notification: {
      title: `Ticket Reopened: ${updated.ticketNumber}`,
      description: `${updated.title} reopened by ${actorUser.name}: ${cleanReason}`,
      targetRoute: `/tickets/${updated.id}`,
    },
  });

  const recipients: Array<{ name: string; email: string; role: 'Student' | 'Custom' }> = [];
  if (updated.assignedAdminEmail && updated.assignedAdminName) {
    recipients.push({
      name: updated.assignedAdminName,
      email: updated.assignedAdminEmail,
      role: 'Custom',
    });
  }
  const superAdmin = getUserRecordById('usr-super-1');
  if (superAdmin && !recipients.some((r) => r.email === superAdmin.email)) {
    recipients.push({ name: superAdmin.name, email: superAdmin.email, role: 'Custom' });
  }

  await dispatchTicketEmailSafely(
    updated,
    'ticket_reopened',
    recipients,
    `[${updated.ticketNumber}] Ticket Reopened: ${updated.title}`,
    `Ticket ${updated.ticketNumber} ("${updated.title}") was reopened by ${actorUser.name}.\n\nReopening Reason:\n${cleanReason}\n\nPrevious Closure Reason (preserved): ${updated.resolutionReason ?? 'N/A'}`,
  );

  return { ok: true, ticket: updated };
}

export async function retryTicketEmailDeliveryOnServer(
  ticketId: string,
  deliveryId: string,
  actorUser: UserAccount,
): Promise<{ ok: true; delivery: TicketEmailDelivery } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const ticket = getRawTicketById(ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (!canEditTicket(actorUser, ticket)) {
    return { ok: false, status: 403, error: 'Not authorized to retry delivery on this ticket.' };
  }

  const row = db
    .prepare('SELECT * FROM ticket_email_deliveries WHERE id = ? AND ticket_id = ?')
    .get(deliveryId, ticket.id) as Record<string, unknown> | undefined;
  if (!row) return { ok: false, status: 404, error: 'Email delivery record not found.' };

  const existing = mapEmailDeliveryRow(row);
  const state = readStateFromDb(db);
  const stamp = nowStamp();

  const recipients = existing.recipients.map((email) => ({
    name: email.split('@')[0] || email,
    email,
    role: 'Custom' as const,
  }));

  const planned = buildRoleFormattedDispatches(recipients, {
    subject: existing.subject,
    body: `Notification retry for ticket ${ticket.ticketNumber} (${ticket.title}). Current status: ${ticket.status}.`,
    senderName: state.settings.email.senderName,
    platformName: state.settings.general.platformName,
  });

  let deliveryMode: TicketEmailDelivery['deliveryMode'] = 'server_queue';
  let status: TicketEmailDelivery['status'] = 'queued';
  let errorMessage: string | undefined;

  try {
    const relayRes = await dispatchEmailsThroughRelay(
      planned.dispatches,
      existing.subject,
      state.settings.email,
    );
    deliveryMode = relayRes.deliveryMode;
    status = relayRes.deliveryMode === 'smtp' ? 'sent' : 'queued';
  } catch (err) {
    deliveryMode = 'failed';
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Retry failed';
  }

  const nextRetry = existing.retryCount + 1;
  db.prepare(`
    UPDATE ticket_email_deliveries
    SET delivery_mode = ?, status = ?, error_message = ?, retry_count = ?, last_attempt_at = ?
    WHERE id = ?
  `).run(deliveryMode, status, errorMessage ?? null, nextRetry, stamp, existing.id);

  insertTicketActivity(db, {
    ticketId: ticket.id,
    actorId: actorUser.id,
    actorName: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    action: 'Email Retry Attempted',
    previousValue: existing.status,
    newValue: status,
    createdAt: stamp,
  });

  const updatedRow = db
    .prepare('SELECT * FROM ticket_email_deliveries WHERE id = ?')
    .get(existing.id) as Record<string, unknown>;
  return { ok: true, delivery: mapEmailDeliveryRow(updatedRow) };
}

export function getTicketAttachmentWithPermissionCheck(
  attachmentId: string,
  user: UserAccount,
): { ok: true; attachment: TicketAttachment } | { ok: false; status: number; error: string } {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM ticket_attachments WHERE id = ?')
    .get(attachmentId) as Record<string, unknown> | undefined;
  if (!row) return { ok: false, status: 404, error: 'Ticket attachment not found.' };

  const attachment = mapAttachmentRow(row);
  const ticket = getRawTicketById(attachment.ticketId);
  if (!ticket) return { ok: false, status: 404, error: 'Parent ticket not found.' };

  const state = readStateFromDb(db);
  if (!canViewAttachment(user, ticket, attachment, state.projects)) {
    return { ok: false, status: 403, error: 'You do not have permission to access this attachment.' };
  }

  return { ok: true, attachment };
}

export type { TeamRequestType };
