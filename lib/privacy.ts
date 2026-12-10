import crypto from 'node:crypto';
import { getDb } from '@/lib/db';
import type {
  EventRegistration,
  OrganizationDetailBundle,
  OrganizationMember,
  OrganizationRecord,
  Principal,
  Student,
  TicketRecord,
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

export function canViewAllContactNumbers(viewer?: UserAccount | null): boolean {
  return Boolean(viewer?.active && viewer.role === 'super_admin');
}

export function canViewSupportTicketContactNumber(
  viewer: UserAccount | null | undefined,
  ticket: TicketRecord,
): boolean {
  if (!viewer?.active) return false;
  if (viewer.role === 'super_admin') return true;
  if (viewer.role === 'student') {
    if (ticket.requesterId && ticket.requesterId === viewer.id) return true;
    return ticket.requesterEmail.trim().toLowerCase() === viewer.email.trim().toLowerCase();
  }
  if (viewer.role === 'admin') {
    return (
      ticket.ticketType === 'Student Support' &&
      (ticket.assignedAdminId === viewer.id || ticket.createdById === viewer.id)
    );
  }
  return false;
}

export function recordAuthorizedSupportContactAccess(
  viewer: UserAccount,
  ticket: TicketRecord,
  context = 'support_ticket_detail',
): void {
  if (!ticket.contactInfo || viewer.role === 'super_admin' || viewer.role === 'student') {
    return;
  }
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO contact_access_logs (
         id, viewer_user_id, viewer_name, viewer_role,
         target_student_id, target_student_email, ticket_id, context, accessed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `cal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      viewer.id,
      viewer.name,
      viewer.role,
      ticket.studentId ?? ticket.requesterId ?? null,
      ticket.requesterEmail,
      ticket.id,
      context,
      nowStamp(),
    );
  } catch {
    // Non-fatal logging fallback
  }
}

export function sanitizeUserAccountForViewer(
  account: UserAccount,
  viewer?: UserAccount | null,
  options?: { allowOwn?: boolean },
): UserAccount {
  const allowed =
    canViewAllContactNumbers(viewer) ||
    (options?.allowOwn && viewer?.id === account.id);
  if (allowed) return account;
  const { phone: _redacted, ...rest } = account;
  void _redacted;
  return { ...rest, phone: undefined };
}

export function sanitizeStudentForViewer(
  student: Student,
  viewer?: UserAccount | null,
): Student {
  if (canViewAllContactNumbers(viewer)) return student;
  if (
    viewer?.role === 'student' &&
    student.email.trim().toLowerCase() === viewer.email.trim().toLowerCase()
  ) {
    return student;
  }
  const { phone: _redacted, ...rest } = student;
  void _redacted;
  return { ...rest, phone: undefined };
}

export function sanitizePrincipalForViewer(
  principal: Principal,
  viewer?: UserAccount | null,
): Principal {
  if (canViewAllContactNumbers(viewer)) return principal;
  const { phone: _redacted, ...rest } = principal;
  void _redacted;
  return { ...rest, phone: undefined };
}

export function sanitizeOrganizationForViewer(
  org: OrganizationRecord,
  viewer?: UserAccount | null,
): OrganizationRecord {
  if (canViewAllContactNumbers(viewer)) return org;
  const { contactPhone: _redacted, ...rest } = org;
  void _redacted;
  return { ...rest, contactPhone: undefined };
}

export function sanitizeOrganizationMemberForViewer(
  member: OrganizationMember,
  viewer?: UserAccount | null,
): OrganizationMember {
  if (canViewAllContactNumbers(viewer)) return member;
  const { phone: _redacted, ...rest } = member;
  void _redacted;
  return { ...rest, phone: undefined };
}

export function sanitizeOrganizationBundleForViewer(
  bundle: OrganizationDetailBundle,
  viewer?: UserAccount | null,
): OrganizationDetailBundle {
  return {
    ...bundle,
    organization: sanitizeOrganizationForViewer(bundle.organization, viewer),
    members: bundle.members.map((m) => sanitizeOrganizationMemberForViewer(m, viewer)),
    leads: bundle.leads.map((m) => sanitizeOrganizationMemberForViewer(m, viewer)),
    executives: bundle.executives.map((m) => sanitizeOrganizationMemberForViewer(m, viewer)),
  };
}

export function sanitizeEventRegistrationForViewer(
  reg: EventRegistration,
  viewer?: UserAccount | null,
): EventRegistration {
  if (canViewAllContactNumbers(viewer)) return reg;
  if (
    viewer?.role === 'student' &&
    reg.studentEmail.trim().toLowerCase() === viewer.email.trim().toLowerCase()
  ) {
    return reg;
  }
  const { phone: _redacted, ...rest } = reg;
  void _redacted;
  return { ...rest, phone: undefined };
}
