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
  | 'Event Created'
  | 'Event Updated'
  | 'Event Deleted';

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

export type CampusEventStatus = 'Draft' | 'Published';
export type CampusEventLifecycle = 'Draft' | 'Upcoming' | 'Ongoing' | 'Completed';

export interface EventFacilitator {
  id: string;
  name: string;
  role: string;
  departmentCode: string;
  email?: string;
}

export interface CampusEvent {
  id: string;
  title: string;
  category: string;
  description: string;
  departmentCode: string;
  hostingClub: string;
  collaboratingClubs: string[];
  facilitators: EventFacilitator[];
  venue: string;
  capacity: number;
  startAt: string; // YYYY-MM-DD HH:mm
  endAt: string; // YYYY-MM-DD HH:mm
  status: CampusEventStatus;
  bannerImageId?: string;
  bannerImageUrl?: string;
  bannerFileName?: string;
  createdBy: string;
  createdAt: string; // YYYY-MM-DD HH:mm
  updatedAt: string; // YYYY-MM-DD HH:mm
}

export interface BuildXState {
  students: Student[];
  departments: Department[];
  principals: Principal[];
  projects: ProjectSubmission[];
  events: CampusEvent[];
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
}
