import type {
  AuditActorRole,
  PermissionScope,
  ProjectSubmission,
  RoleDefinition,
  RoleId,
  TicketActivity,
  TicketAttachment,
  TicketDetailBundle,
  TicketMessage,
  TicketRecord,
  UserAccount,
} from '@/types/buildx';

export function roleIdToAuditRole(role: RoleId): AuditActorRole {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'principal':
      return 'Principal';
    case 'hod':
      return 'HOD';
    case 'student':
    default:
      return 'Student';
  }
}

export function getRolePermissions(
  roles: RoleDefinition[],
  roleId: RoleId,
): PermissionScope[] {
  return roles.find((r) => r.id === roleId)?.permissions ?? [];
}

export function userHasPermission(
  roles: RoleDefinition[],
  user: UserAccount,
  scope: PermissionScope,
): boolean {
  const perms = getRolePermissions(roles, user.role);
  return perms.includes(scope);
}

export function isStudentAssociatedWithProject(
  user: UserAccount,
  project: ProjectSubmission | undefined | null,
): boolean {
  if (!project || user.role !== 'student') return false;
  if (user.studentId && project.studentId.toLowerCase() === user.studentId.toLowerCase()) {
    return true;
  }
  const lowerName = user.name.trim().toLowerCase();
  const lowerEmail = user.email.trim().toLowerCase();
  if (project.studentName.trim().toLowerCase() === lowerName) {
    return true;
  }
  return Boolean(
    project.contributors?.some(
      (c) =>
        (c.studentId &&
          user.studentId &&
          c.studentId.toLowerCase() === user.studentId.toLowerCase()) ||
        (c.email && c.email.trim().toLowerCase() === lowerEmail) ||
        c.name.trim().toLowerCase() === lowerName,
    ),
  );
}

export function isTicketOwnerForStudent(
  user: UserAccount,
  ticket: TicketRecord,
  projects: ProjectSubmission[] = [],
): boolean {
  if (user.role !== 'student') return false;
  if (ticket.requesterId && ticket.requesterId === user.id) return true;
  if (
    ticket.studentId &&
    user.studentId &&
    ticket.studentId.toLowerCase() === user.studentId.toLowerCase()
  ) {
    return true;
  }
  if (ticket.requesterEmail.trim().toLowerCase() === user.email.trim().toLowerCase()) {
    return true;
  }
  if (ticket.projectId) {
    const proj = projects.find((p) => p.id === ticket.projectId);
    if (isStudentAssociatedWithProject(user, proj)) return true;
  }
  return false;
}

export function isClosedByOtherAdmin(user: UserAccount, ticket: TicketRecord): boolean {
  if (user.role !== 'admin') return false;
  if (ticket.status !== 'Closed') return false;
  if (ticket.assignedAdminId === user.id) return false;
  if (ticket.closedById === user.id) return false;
  return true;
}

export function canViewTicket(
  user: UserAccount,
  ticket: TicketRecord,
  projects: ProjectSubmission[] = [],
): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin') return true;

  if (user.role === 'admin') {
    if (ticket.assignedAdminId === user.id) return true;
    if (ticket.createdById === user.id) return true;
    // Admins can view closed tickets handled by other Admins (read-only)
    if (ticket.status === 'Closed') return true;
    return false;
  }

  if (user.role === 'principal') {
    if (ticket.ticketType === 'Project Review') return true;
    if (ticket.requesterId === user.id || ticket.createdById === user.id) return true;
    return false;
  }

  if (user.role === 'hod') {
    if (
      ticket.ticketType === 'Project Review' &&
      user.departmentCode &&
      ticket.departmentCode === user.departmentCode
    ) {
      return true;
    }
    if (ticket.requesterId === user.id || ticket.createdById === user.id) return true;
    return false;
  }

  if (user.role === 'student') {
    return isTicketOwnerForStudent(user, ticket, projects);
  }

  return false;
}

export function canEditTicket(user: UserAccount, ticket: TicketRecord): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'admin') {
    if (isClosedByOtherAdmin(user, ticket)) return false;
    return ticket.assignedAdminId === user.id;
  }
  return false;
}

export function canAssignTicket(user: UserAccount): boolean {
  return user.active && user.role === 'super_admin';
}

export function canReopenTicket(
  user: UserAccount,
  ticket: TicketRecord,
  projects: ProjectSubmission[] = [],
): boolean {
  if (!user.active || ticket.status !== 'Closed') return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'admin') {
    // Ordinary Admin cannot reopen another Admin's closed ticket
    return ticket.assignedAdminId === user.id || ticket.closedById === user.id;
  }
  if (user.role === 'student') {
    return isTicketOwnerForStudent(user, ticket, projects);
  }
  return false;
}

export function canReplyToTicket(
  user: UserAccount,
  ticket: TicketRecord,
  projects: ProjectSubmission[] = [],
): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'admin') {
    if (isClosedByOtherAdmin(user, ticket)) return false;
    return ticket.assignedAdminId === user.id;
  }
  if (user.role === 'principal') {
    return ticket.ticketType === 'Project Review' && ticket.status !== 'Closed';
  }
  if (user.role === 'hod') {
    return (
      ticket.ticketType === 'Project Review' &&
      Boolean(user.departmentCode && ticket.departmentCode === user.departmentCode) &&
      ticket.status !== 'Closed'
    );
  }
  if (user.role === 'student') {
    return isTicketOwnerForStudent(user, ticket, projects) && ticket.status !== 'Closed';
  }
  return false;
}

export function canAddInternalNote(user: UserAccount, ticket: TicketRecord): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'admin') {
    if (isClosedByOtherAdmin(user, ticket)) return false;
    return ticket.assignedAdminId === user.id;
  }
  return false;
}

export function canViewAttachment(
  user: UserAccount,
  ticket: TicketRecord,
  attachment: TicketAttachment,
  projects: ProjectSubmission[] = [],
): boolean {
  if (!canViewTicket(user, ticket, projects)) return false;
  if (user.role === 'student' && attachment.visibility !== 'public') return false;
  if ((user.role === 'hod' || user.role === 'principal') && attachment.visibility !== 'public') {
    return false;
  }
  return true;
}

export function computeTicketPermissionsForUser(
  user: UserAccount,
  ticket: TicketRecord,
  projects: ProjectSubmission[] = [],
): TicketDetailBundle['permissions'] {
  const readOnlyClosedOther = isClosedByOtherAdmin(user, ticket);
  const editable = canEditTicket(user, ticket);
  return {
    canEdit: editable,
    canAssign: canAssignTicket(user),
    canReply: canReplyToTicket(user, ticket, projects),
    canInternalNote: canAddInternalNote(user, ticket),
    canResolve: editable && ticket.status !== 'Closed',
    canClose: editable && ticket.status !== 'Closed',
    canReopen: canReopenTicket(user, ticket, projects),
    canEscalate:
      user.active &&
      (user.role === 'super_admin' || (user.role === 'admin' && editable)) &&
      ticket.status !== 'Closed',
    canReviewProject:
      user.active &&
      ticket.ticketType === 'Project Review' &&
      (user.role === 'super_admin' ||
        user.role === 'admin' ||
        user.role === 'principal' ||
        (user.role === 'hod' &&
          Boolean(user.departmentCode && ticket.departmentCode === user.departmentCode))),
    isReadOnlyClosedByOtherAdmin: readOnlyClosedOther,
  };
}

export function sanitizeMessagesForViewer(
  messages: TicketMessage[],
  user: UserAccount,
): TicketMessage[] {
  if (user.role === 'super_admin' || user.role === 'admin') {
    return messages;
  }
  // Students, HODs, and Principals must never see private internal staff notes
  return messages.filter((m) => m.visibility === 'public');
}

export function sanitizeAttachmentsForViewer(
  attachments: TicketAttachment[],
  user: UserAccount,
): TicketAttachment[] {
  if (user.role === 'super_admin' || user.role === 'admin') {
    return attachments;
  }
  return attachments.filter((a) => a.visibility === 'public');
}

export function sanitizeActivitiesForViewer(
  activities: TicketActivity[],
  user: UserAccount,
): TicketActivity[] {
  if (user.role === 'super_admin' || user.role === 'admin') {
    return activities;
  }
  // Strip internal note events and redact internal-only details from student/non-admin views
  return activities.filter(
    (act) =>
      act.action !== 'Internal Note Added' &&
      act.action !== 'Email Delivery Failed',
  );
}

export function sanitizeTicketForViewer(
  bundle: TicketDetailBundle,
  user: UserAccount,
  projects: ProjectSubmission[] = [],
): TicketDetailBundle {
  const isStaffAdmin = user.role === 'super_admin' || user.role === 'admin';
  return {
    ...bundle,
    ticket: isStaffAdmin
      ? bundle.ticket
      : {
          ...bundle.ticket,
          assignedById: undefined,
          assignedByName: undefined,
        },
    messages: sanitizeMessagesForViewer(bundle.messages, user),
    attachments: sanitizeAttachmentsForViewer(bundle.attachments, user),
    activities: sanitizeActivitiesForViewer(bundle.activities, user),
    assignmentHistory: isStaffAdmin ? bundle.assignmentHistory : [],
    emailDeliveries: isStaffAdmin ? bundle.emailDeliveries : [],
    permissions: computeTicketPermissionsForUser(user, bundle.ticket, projects),
  };
}

