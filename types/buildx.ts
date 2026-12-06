export type AccountStatus = 'Active' | 'Inactive' | 'Suspended';
export type DepartmentStatus = 'Active' | 'Inactive';
export type ProjectStatus =
  | 'Pending'
  | 'Under Review'
  | 'Revision Required'
  | 'Approved'
  | 'Rejected';

export const PERMISSION_SCOPES = [
  'dashboard:read',
  'students:read',
  'projects:review',
  'projects:approve',
  'projects:publish',
  'certificates:issue',
  'certificates:revoke',
  'email:read',
  'email:send',
  'email:broadcast',
  'crm:write',
  'tickets:write',
  'tickets:read_all',
  'tickets:read_assigned',
  'tickets:read_department',
  'tickets:read_own',
  'tickets:create',
  'tickets:assign',
  'tickets:reply',
  'tickets:internal_note',
  'tickets:resolve',
  'tickets:close',
  'tickets:reopen',
  'tickets:manage',
  'tickets:review_project',
  'roles:write',
  'audit:read',
  'feature_flags:write',
  'settings:write',
] as const;

export type PermissionScope = (typeof PERMISSION_SCOPES)[number];
export type RoleId = 'super_admin' | 'admin' | 'principal' | 'hod' | 'student';

export interface Student {
  id: string;
  name: string;
  email: string;
  studentId: string;
  departmentCode: string;
  year: 1 | 2 | 3 | 4;
  status: AccountStatus;
  joinedDate: string; // ISO YYYY-MM-DD
  phone?: string;
  gpa?: string;
  projectsCount: number;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  establishedYear: number;
  hodName: string | null;
  hodEmail: string | null;
  studentCount: number;
  projectCount: number;
  status: DepartmentStatus;
  building: string;
}

export interface Principal {
  id: string;
  name: string;
  email: string;
  institution: string;
  phone: string;
  joinedDate: string; // ISO YYYY-MM-DD
  active: boolean;
}

export interface ProjectDocument {
  id: string;
  name: string;
  sizeLabel: string;
  pages: number;
  summary: string;
}

export interface ProjectComment {
  id: string;
  author: string;
  role: string;
  text: string;
  timestamp: string;
}

export interface ApprovalHistoryEntry {
  id: string;
  action: string;
  actor: string;
  timestamp: string;
  note?: string;
}

export interface ProjectContributor {
  name: string;
  studentId?: string;
  email?: string;
  role?: string;
}

export interface ProjectSubmission {
  id: string;
  code: string;
  title: string;
  category: string;
  studentName: string;
  studentId: string;
  contributors?: ProjectContributor[];
  departmentCode: string;
  departmentName: string;
  supervisor: string;
  submittedDate: string; // ISO YYYY-MM-DD
  status: ProjectStatus;
  verifiedBy?: string;
  verifiedByRole?: AuditActorRole;
  verifiedAt?: string;
  verificationNote?: string;
  assignedTo?: string;
  assignedToRole?: AuditActorRole;
  assignedToEmail?: string;
  assignedBy?: string;
  assignedAt?: string;
  abstract: string;
  documents: ProjectDocument[];
  comments: ProjectComment[];
  history: ApprovalHistoryEntry[];
}

export interface RoleDefinition {
  id: RoleId;
  name: string;
  userCount: number;
  description: string;
  permissions: PermissionScope[];
}

export interface PlatformSettings {
  general: {
    platformName: string;
    supportEmail: string;
    academicYear: string;
    timezone: string;
    institutionAddress: string;
  };
  notifications: {
    newSubmissions: boolean;
    approvalDecisions: boolean;
    newRegistrations: boolean;
  };
  email: {
    smtpHost: string;
    port: number;
    senderName: string;
    senderEmail: string;
  };
  security: {
    minPasswordLength: number;
    sessionTimeoutMinutes: number;
    requireTwoFactor: boolean;
    requireSpecialChars: boolean;
    lockAfterFailedAttempts: boolean;
  };
}

export interface ActivityItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  timeLabel: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timeLabel: string;
  read: boolean;
  targetRoute: string;
}

export interface MonthlyMetric {
  month: string;
  approved: number;
  pending: number;
  rejected: number;
  registrations: number;
}

export interface EmailAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface EmailCampaignLog {
  id: string;
  subject: string;
  audienceSummary: string;
  recipientCount: number;
  sentAt: string;
  senderEmail: string;
  status: 'Sent';
  deliveryMode?: 'smtp' | 'server_queue';
  sampleRecipients: string[];
  attachments?: EmailAttachmentMeta[];
  rolePreviews?: {
    role: string;
    recipientEmail: string;
    formattedEmail: string;
  }[];
}

export type AuditLogScope = 'student' | 'admin' | 'principal_hod';
export type AuditActorRole = 'Student' | 'Admin' | 'Super Admin' | 'Principal' | 'HOD';

export type AuditActionType =
  | 'Submitted'
  | 'Approved'
  | 'Rejected'
  | 'Revision Required'
  | 'Under Review'
  | 'Comment Added'
  | 'Project Updated'
  | 'Account Updated'
  | 'Settings Updated'
  | 'Email Sent'
  | 'Access & Roles'
  | 'Ticket Created'
  | 'Ticket Assigned'
  | 'Ticket Updated'
  | 'Ticket Resolved'
  | 'Ticket Closed'
  | 'Ticket Reopened';

export interface AuditLogEntry {
  id: string;
  timestamp: string; // YYYY-MM-DD HH:mm
  scope: AuditLogScope;
  actor: string;
  actorRole: AuditActorRole;
  action: AuditActionType;
  summary: string;
  projectId?: string;
  projectCode?: string;
  projectTitle?: string;
  departmentCode?: string;
  previousStatus?: ProjectStatus;
  newStatus?: ProjectStatus;
  reasonOrNote?: string;
  affectedEntity?: string;
  recipientsNotified?: number;
}

export type MailFolder = 'inbox' | 'sent' | 'drafts' | 'trash';

export interface MailRecipientRef {
  name: string;
  email: string;
  role?: 'Student' | 'HOD' | 'Principal' | 'Custom';
  departmentCode?: string;
}

export interface MailMessage {
  id: string;
  folder: MailFolder;
  originalFolder?: 'inbox' | 'sent' | 'drafts';
  fromName: string;
  fromEmail: string;
  fromRole?: string;
  to: MailRecipientRef[];
  subject: string;
  body: string;
  snippet: string;
  timestamp: string; // YYYY-MM-DD HH:mm
  read: boolean;
  starred: boolean;
  category?: string;
  projectCode?: string;
  inReplyToId?: string;
  recipientCount?: number;
  deliveryMode?: 'smtp' | 'server_queue';
  attachments?: EmailAttachmentMeta[];
}

export type EmailTemplateCategory =
  | 'Academic Notice'
  | 'Project Review'
  | 'Event Invitation'
  | 'Compliance'
  | 'External Outreach'
  | 'General';

export interface EmailTemplate {
  id: string;
  title: string;
  category: EmailTemplateCategory;
  description: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: RoleId;
  title?: string;
  departmentCode?: string;
  departmentScopes?: string[];
  studentId?: string;
  active: boolean;
  hasPassword?: boolean;
  createdAt: string;
}

export type TicketType =
  | 'Project Review'
  | 'Student Support'
  | 'Team Request';

export type TicketSource =
  | 'Student Portal'
  | 'Project Upload'
  | 'Phone'
  | 'Admin Created'
  | 'System Generated'
  | 'Team Request'
  | 'Other';

export type TicketPriority = 'Low' | 'Normal' | 'High' | 'Urgent';

export type TicketStatus =
  | 'New'
  | 'Assigned'
  | 'In Progress'
  | 'Waiting for Student'
  | 'Resolved'
  | 'Closed'
  | 'Reopened';

export type TicketCategory =
  | 'Project Submission'
  | 'Project Revision'
  | 'Login Problems'
  | 'Registration Problems'
  | 'Project Upload Failures'
  | 'File Upload Errors'
  | 'Website Errors'
  | 'Technical Problems'
  | 'Profile Problems'
  | 'Incorrect Project Information'
  | 'Approval Questions'
  | 'Team Member Addition'
  | 'Team Member Removal'
  | 'Team Information Change'
  | 'Team Corrections'
  | 'Team Assistance'
  | 'Other';

export type TeamRequestType =
  | 'Add Member'
  | 'Remove Member'
  | 'Update Team Info'
  | 'Team Correction'
  | 'Team Assistance'
  | 'Other';

export type TicketResolutionType =
  | 'Approved'
  | 'Rejected'
  | 'Fixed'
  | 'Answered'
  | 'Team Updated'
  | 'Duplicate'
  | 'No Action Needed'
  | 'Other';

export type TicketQueueTab =
  | 'all'
  | 'unassigned'
  | 'project-reviews'
  | 'student-support'
  | 'team-requests'
  | 'closed-revived';

export interface TicketTeamDetails {
  requestType: TeamRequestType;
  targetMemberName?: string;
  targetMemberStudentId?: string;
  targetMemberEmail?: string;
  targetMemberRole?: string;
  requestedChanges?: string;
}

export interface TicketRecord {
  id: string;
  ticketNumber: string;
  title: string;
  description: string;
  category: TicketCategory;
  ticketType: TicketType;
  source: TicketSource;
  status: TicketStatus;
  priority: TicketPriority;
  // Requester
  requesterId?: string;
  requesterName: string;
  requesterEmail: string;
  requesterRole: AuditActorRole;
  studentId?: string;
  departmentCode?: string;
  contactInfo?: string;
  // Project relationship
  projectId?: string;
  projectCode?: string;
  projectTitle?: string;
  projectRevisionCount?: number;
  // Team request metadata
  teamDetails?: TicketTeamDetails;
  // Management & assignment
  assignedAdminId?: string;
  assignedAdminName?: string;
  assignedAdminEmail?: string;
  assignedById?: string;
  assignedByName?: string;
  assignedAt?: string;
  departmentScope?: string;
  dueAt?: string;
  slaLabel?: string;
  escalated?: boolean;
  escalatedAt?: string;
  // Resolution & Closure & Reopening
  resolutionType?: TicketResolutionType;
  resolutionReason?: string;
  resolvedById?: string;
  resolvedByName?: string;
  resolvedAt?: string;
  closedById?: string;
  closedByName?: string;
  closedAt?: string;
  reopeningReason?: string;
  reopenedById?: string;
  reopenedByName?: string;
  reopenedAt?: string;
  // Audit timestamps
  createdById?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  authorId?: string;
  authorName: string;
  authorRole: AuditActorRole;
  visibility: 'public' | 'internal';
  messageType: 'reply' | 'internal_note' | 'info_request' | 'system';
  body: string;
  createdAt: string;
}

export interface TicketAttachment {
  id: string;
  ticketId: string;
  messageId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById?: string;
  uploadedByName: string;
  uploadedByRole: AuditActorRole;
  visibility: 'public' | 'internal';
  createdAt: string;
}

export interface TicketActivity {
  id: string;
  ticketId: string;
  actorId?: string;
  actorName: string;
  actorRole: AuditActorRole;
  action: string;
  previousValue?: string;
  newValue?: string;
  reasonOrNote?: string;
  createdAt: string;
}

export interface TicketAssignmentRecord {
  id: string;
  ticketId: string;
  previousAssigneeId?: string;
  previousAssigneeName?: string;
  newAssigneeId?: string;
  newAssigneeName?: string;
  assignedById?: string;
  assignedByName: string;
  note?: string;
  createdAt: string;
}

export interface TicketEmailDelivery {
  id: string;
  ticketId: string;
  eventType: string;
  recipients: string[];
  subject: string;
  deliveryMode: 'smtp' | 'server_queue' | 'failed';
  status: 'sent' | 'queued' | 'failed';
  errorMessage?: string;
  retryCount: number;
  createdAt: string;
  lastAttemptAt: string;
}

export interface TicketDetailBundle {
  ticket: TicketRecord;
  messages: TicketMessage[];
  attachments: TicketAttachment[];
  activities: TicketActivity[];
  assignmentHistory: TicketAssignmentRecord[];
  emailDeliveries: TicketEmailDelivery[];
  linkedProject?: ProjectSubmission | null;
  permissions: {
    canEdit: boolean;
    canAssign: boolean;
    canReply: boolean;
    canInternalNote: boolean;
    canResolve: boolean;
    canClose: boolean;
    canReopen: boolean;
    canEscalate: boolean;
    canReviewProject: boolean;
    isReadOnlyClosedByOtherAdmin: boolean;
  };
}

export interface TicketSummaryStats {
  total: number;
  newCount: number;
  unassigned: number;
  assigned: number;
  inProgress: number;
  waitingForStudent: number;
  resolved: number;
  closed: number;
  reopened: number;
  projectReviews: number;
  studentSupport: number;
  teamRequests: number;
}

export interface StorageHealthInfo {
  engine: 'sqlite';
  dbPath: string;
  isDurable: boolean;
  warning?: string;
}

export interface BuildXState {
  students: Student[];
  departments: Department[];
  principals: Principal[];
  projects: ProjectSubmission[];
  roles: RoleDefinition[];
  settings: PlatformSettings;
  activities: ActivityItem[];
  notifications: NotificationItem[];
  monthlyMetrics: MonthlyMetric[];
  emailLogs: EmailCampaignLog[];
  emailTemplates: EmailTemplate[];
  mailbox: MailMessage[];
  auditLogs: AuditLogEntry[];
  activeRolePreview: RoleId;
  passwordLastUpdated?: string;
  hasCustomPassword?: boolean;
  currentUser?: UserAccount;
  ticketStats?: TicketSummaryStats;
  storageHealth?: StorageHealthInfo;
}
