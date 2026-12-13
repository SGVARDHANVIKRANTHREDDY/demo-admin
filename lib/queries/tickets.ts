import 'server-only';

import {
  canViewTicket,
  computeTicketPermissionsForUser,
} from '@/lib/permissions';
import { canViewSupportTicketContactNumber } from '@/lib/privacy';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  AuditActorRole,
  TicketActivity,
  TicketAssignmentRecord,
  TicketAttachment,
  TicketCategory,
  TicketDetailBundle,
  TicketMessage,
  TicketPriority,
  TicketRecord,
  TicketSource,
  TicketStatus,
  TicketTeamDetails,
  TicketType,
  UserAccount,
} from '@/types/buildx';

function sanitizeTicketRowForList(ticket: TicketRecord, user: UserAccount): TicketRecord {
  if (canViewSupportTicketContactNumber(user, ticket)) {
    return ticket;
  }
  return { ...ticket, contactInfo: undefined };
}

function mapSupabaseTicketRow(row: {
  id: string;
  ticket_number: string;
  title: string;
  description: string;
  category: string;
  ticket_type: string;
  source: string;
  status: string;
  priority: string;
  requester_id: string | null;
  requester_name: string;
  requester_email: string;
  requester_role: string;
  student_id: string | null;
  department_code: string | null;
  contact_info: string | null;
  project_id: string | null;
  project_code: string | null;
  project_title: string | null;
  project_revision_count: number;
  team_details: unknown;
  assigned_admin_id: string | null;
  assigned_admin_name: string | null;
  assigned_admin_email: string | null;
  assigned_by_id: string | null;
  assigned_by_name: string | null;
  assigned_at: string | null;
  department_scope: string | null;
  due_at: string | null;
  sla_label: string | null;
  resolution_type: string | null;
  resolution_reason: string | null;
  resolved_by_id: string | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  closed_by_id: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  reopening_reason: string | null;
  reopened_by_id: string | null;
  reopened_by_name: string | null;
  reopened_at: string | null;
  escalated: boolean;
  escalated_at: string | null;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}): TicketRecord {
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
    resolutionType: (row.resolution_type as TicketRecord['resolutionType']) ?? undefined,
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

export async function listTicketsFromSupabase(user: UserAccount): Promise<TicketRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('tickets')
    .select('*')
    .order('updated_at', { ascending: false });

  return (data ?? [])
    .map(mapSupabaseTicketRow)
    .filter((ticket) => canViewTicket(user, ticket))
    .map((ticket) => sanitizeTicketRowForList(ticket, user));
}

export async function getTicketDetailFromSupabase(
  ticketId: string,
  user: UserAccount,
): Promise<TicketDetailBundle | null> {
  const supabase = await createSupabaseServerClient();
  const includeInternal = user.role === 'super_admin' || user.role === 'admin';

  const [ticketRes, msgsRes, attsRes, actsRes, assignRes, contactRes] =
    await Promise.all([
      supabase.from('tickets').select('*').eq('id', ticketId).maybeSingle(),
      supabase.from('ticket_messages').select('*').eq('ticket_id', ticketId).order('created_at'),
      supabase.from('ticket_attachments').select('*').eq('ticket_id', ticketId).order('created_at'),
      supabase.from('ticket_activities').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: false }),
      supabase.from('ticket_assignment_history').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: false }),
      supabase.rpc('get_authorized_ticket_contact', { p_ticket_id: ticketId }),
    ]);

  if (!ticketRes.data) return null;
  const ticket = mapSupabaseTicketRow(ticketRes.data);
  if (!canViewTicket(user, ticket)) return null;

  if (typeof contactRes.data === 'string' && contactRes.data.trim()) {
    ticket.contactInfo = contactRes.data;
  } else if (!canViewSupportTicketContactNumber(user, ticket)) {
    ticket.contactInfo = undefined;
  }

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

  return {
    ticket: sanitizeTicketRowForList(ticket, user),
    messages,
    attachments,
    activities,
    assignmentHistory,
    emailDeliveries: [],
    permissions: computeTicketPermissionsForUser(user, ticket),
  };
}
