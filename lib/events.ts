import crypto from 'node:crypto';
import {
  allocateNextEventCode,
  allocateNextRegistrationRef,
  getDb,
  seedInitialEventsAndCertificates,
} from '@/lib/db';
import { getUserRecordById } from '@/lib/auth';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import {
  canCreateOrPublishEvent,
  canManageEvent,
  canManageEventRegistrationsAndAttendance,
  canManageEventTasks,
  canUpdateEventTask,
  canViewEvent,
  hasEventPermission,
  isStudentEligibleForEvent,
  roleIdToAuditRole,
} from '@/lib/permissions';
import { sanitizeEventRegistrationForViewer } from '@/lib/privacy';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import {
  appendBuildXNotificationAndAudit,
  formatNowTimestamp,
  readBuildXRawState,
} from '@/lib/server-store';
import type {
  CertificateCategory,
  EventActivityLog,
  EventAttendanceStatus,
  EventCategory,
  EventCoordinatorAssignment,
  EventCustomFieldDef,
  EventEligibilityMode,
  EventManagerPermission,
  EventOrganizerType,
  EventRecord,
  EventRegistration,
  EventRegistrationStatus,
  EventReminderConfig,
  EventStatus,
  EventSummaryStats,
  EventTask,
  EventTaskActivity,
  EventTaskPriority,
  EventTaskStatus,
  EventType,
  UserAccount,
} from '@/types/buildx';

interface EventRow {
  id: string;
  event_code: string;
  name: string;
  description: string;
  category: EventCategory;
  event_type: EventType;
  status: EventStatus;
  department_code: string | null;
  eligible_departments_json: string;
  organization_id: string | null;
  association_name: string | null;
  eligible_branches_json: string;
  eligibility_mode: EventEligibilityMode;
  eligibility_notes: string | null;
  poster_url: string | null;
  poster_file_name: string | null;
  event_date: string;
  start_time: string;
  end_time: string;
  venue: string;
  registration_open_date: string;
  registration_close_date: string;
  max_capacity: number;
  require_approval: number;
  organizer_name: string;
  organizer_email: string;
  primary_organizer_user_id?: string | null;
  primary_organizer_member_id?: string | null;
  primary_organizer_type?: string | null;
  contact_info: string;
  instructions: string | null;
  assigned_admin_ids_json: string;
  assigned_admin_names_json: string;
  certificate_eligibility_rule: 'present_only' | 'registered_or_present';
  default_certificate_template_id: string | null;
  custom_fields_json: string;
  reminder_config_json: string;
  published_at: string | null;
  cancelled_reason: string | null;
  created_by_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface RegistrationRow {
  id: string;
  event_id: string;
  registration_ref: string;
  student_id: string | null;
  student_roll_number: string;
  student_name: string;
  student_email: string;
  student_email_lower: string;
  department_code: string;
  academic_year: number;
  phone: string | null;
  status: EventRegistrationStatus;
  attendance_status: EventAttendanceStatus;
  attendance_marked_at: string | null;
  attendance_marked_by_name: string | null;
  qr_check_in_token: string;
  certificate_category: CertificateCategory | null;
  custom_answers_json: string | null;
  registered_at: string;
  updated_at: string;
}

interface TaskRow {
  id: string;
  event_id: string;
  event_name?: string;
  title: string;
  description: string;
  assigned_admin_id: string | null;
  assigned_admin_name: string | null;
  assigned_admin_email: string | null;
  priority: EventTaskPriority;
  start_date: string;
  due_date: string;
  status: EventTaskStatus;
  completion_notes: string | null;
  created_by_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeAggregateCounts(eventId: string): {
  registrationCount: number;
  presentCount: number;
  certificatesIssuedCount: number;
} {
  const db = getDb();
  const regAgg = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status IN ('Confirmed', 'Pending Approval') THEN 1 ELSE 0 END) AS active_cnt,
         SUM(CASE WHEN attendance_status = 'Present' AND status = 'Confirmed' THEN 1 ELSE 0 END) AS present_cnt
       FROM event_registrations
       WHERE event_id = ?`,
    )
    .get(eventId) as { active_cnt: number | null; present_cnt: number | null };

  const certAgg = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM certificates WHERE event_id = ? AND validity_status = 'Valid'`,
    )
    .get(eventId) as { cnt: number };

  return {
    registrationCount: Number(regAgg?.active_cnt ?? 0),
    presentCount: Number(regAgg?.present_cnt ?? 0),
    certificatesIssuedCount: Number(certAgg?.cnt ?? 0),
  };
}

function listEventCoordinatorsForEvent(eventId: string): EventCoordinatorAssignment[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM event_coordinators WHERE event_id = ? ORDER BY created_at ASC')
    .all(eventId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : undefined,
    memberId: r.member_id ? String(r.member_id) : undefined,
    name: String(r.name),
    email: String(r.email),
    roleLabel: String(r.role_label ?? 'Coordinator'),
    organizerType: (r.organizer_type ? String(r.organizer_type) : 'admin') as EventOrganizerType,
    permissions: parseJsonSafe<EventManagerPermission[]>(String(r.permissions_json ?? '[]'), []),
  }));
}

function resolveOrganizationNameForEvent(organizationId?: string | null): string | undefined {
  const trimmed = organizationId?.trim();
  if (!trimmed) return undefined;
  const row = getDb()
    .prepare('SELECT name FROM organizations WHERE id = ?')
    .get(trimmed) as { name?: string } | undefined;
  return row?.name ? String(row.name) : undefined;
}

function validateAndSyncEventOrganizationAndCoordinators(
  eventId: string,
  organizationId: string | undefined,
  coordinators: EventCoordinatorAssignment[] | undefined,
  actor: UserAccount,
): void {
  const db = getDb();
  if (organizationId?.trim()) {
    const orgRow = db
      .prepare('SELECT id FROM organizations WHERE id = ?')
      .get(organizationId.trim()) as { id?: string } | undefined;
    if (!orgRow) {
      throw new Error('Selected organization does not exist.');
    }
  }
  if (coordinators !== undefined) {
    const now = formatNowTimestamp();
    db.prepare('DELETE FROM event_coordinators WHERE event_id = ?').run(eventId);
    const ins = db.prepare(
      `INSERT INTO event_coordinators (
        id, event_id, user_id, member_id, name, email, role_label, organizer_type, permissions_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of coordinators) {
      if (!c.name?.trim() || !c.email?.trim()) continue;
      ins.run(
        c.id?.trim() || `ecoord-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        eventId,
        c.userId?.trim() || null,
        c.memberId?.trim() || null,
        c.name.trim(),
        c.email.trim(),
        c.roleLabel?.trim() || 'Coordinator',
        c.organizerType || 'admin',
        JSON.stringify(Array.isArray(c.permissions) ? c.permissions : []),
        now,
      );
    }
  }
}

function mapEventRow(row: EventRow): EventRecord {
  const counts = computeAggregateCounts(row.id);
  const organizationName = resolveOrganizationNameForEvent(row.organization_id);
  const coordinators = listEventCoordinatorsForEvent(row.id);
  return {
    id: row.id,
    eventCode: row.event_code,
    name: row.name,
    description: row.description,
    category: row.category,
    eventType: row.event_type,
    status: row.status,
    departmentCode: row.department_code ?? undefined,
    eligibleDepartments: parseJsonSafe<string[]>(row.eligible_departments_json, []),
    organizationId: row.organization_id ?? undefined,
    organizationName,
    associationName: row.association_name ?? organizationName ?? undefined,
    eligibleBranches: parseJsonSafe<string[]>(row.eligible_branches_json, []),
    eligibilityMode: row.eligibility_mode,
    eligibilityNotes: row.eligibility_notes ?? undefined,
    posterUrl: row.poster_url ?? undefined,
    posterFileName: row.poster_file_name ?? undefined,
    eventDate: row.event_date,
    startTime: row.start_time,
    endTime: row.end_time,
    venue: row.venue,
    registrationOpenDate: row.registration_open_date,
    registrationCloseDate: row.registration_close_date,
    maxCapacity: row.max_capacity,
    requireApproval: row.require_approval === 1,
    organizerName: row.organizer_name,
    organizerEmail: row.organizer_email,
    primaryOrganizerUserId: row.primary_organizer_user_id ?? undefined,
    primaryOrganizerMemberId: row.primary_organizer_member_id ?? undefined,
    primaryOrganizerType: (row.primary_organizer_type ?? undefined) as EventOrganizerType | undefined,
    coordinators,
    contactInfo: row.contact_info,
    instructions: row.instructions ?? undefined,
    assignedAdminIds: parseJsonSafe<string[]>(row.assigned_admin_ids_json, []),
    assignedAdminNames: parseJsonSafe<string[]>(row.assigned_admin_names_json, []),
    certificateEligibilityRule: row.certificate_eligibility_rule,
    defaultCertificateTemplateId: row.default_certificate_template_id ?? undefined,
    customFields: parseJsonSafe<EventCustomFieldDef[]>(row.custom_fields_json, []),
    reminderConfig: parseJsonSafe<EventReminderConfig>(row.reminder_config_json, {
      hours24: true,
      hours2: true,
      onRegistrationOpen: true,
    }),
    publishedAt: row.published_at ?? undefined,
    cancelledReason: row.cancelled_reason ?? undefined,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...counts,
  };
}

function mapRegistrationRow(row: RegistrationRow): EventRegistration {
  return {
    id: row.id,
    eventId: row.event_id,
    registrationRef: row.registration_ref,
    studentId: row.student_id ?? undefined,
    studentRollNumber: row.student_roll_number,
    studentName: row.student_name,
    studentEmail: row.student_email,
    departmentCode: row.department_code,
    academicYear: row.academic_year,
    phone: row.phone ?? undefined,
    status: row.status,
    attendanceStatus: row.attendance_status,
    attendanceMarkedAt: row.attendance_marked_at ?? undefined,
    attendanceMarkedByName: row.attendance_marked_by_name ?? undefined,
    qrCheckInToken: row.qr_check_in_token,
    certificateCategory: row.certificate_category ?? undefined,
    customAnswers: parseJsonSafe<Record<string, string>>(row.custom_answers_json, {}),
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
  };
}

function mapTaskRow(row: TaskRow): EventTask {
  const today = todayIsoDate();
  const effectiveStatus: EventTaskStatus =
    row.status !== 'Completed' && row.due_date && row.due_date < today ? 'Overdue' : row.status;
  return {
    id: row.id,
    eventId: row.event_id,
    eventName: row.event_name,
    title: row.title,
    description: row.description,
    assignedAdminId: row.assigned_admin_id ?? undefined,
    assignedAdminName: row.assigned_admin_name ?? undefined,
    assignedAdminEmail: row.assigned_admin_email ?? undefined,
    priority: row.priority,
    startDate: row.start_date,
    dueDate: row.due_date,
    status: effectiveStatus,
    completionNotes: row.completion_notes ?? undefined,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function appendEventActivity(
  eventId: string,
  actor: UserAccount,
  action: string,
  summary: string,
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO event_activities (id, event_id, actor_name, actor_role, action, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `eact-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    eventId,
    actor.name,
    roleIdToAuditRole(actor.role),
    action,
    summary,
    formatNowTimestamp(),
  );
}

export function getEventById(eventId: string): EventRecord | null {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as
    | EventRow
    | undefined;
  return row ? mapEventRow(row) : null;
}

export function listEventsForUser(user: UserAccount): EventRecord[] {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const rows = db
    .prepare('SELECT * FROM events ORDER BY event_date DESC, created_at DESC')
    .all() as unknown as EventRow[];

  return rows.map(mapEventRow).filter((event) => canViewEvent(user, event));
}

export function getEventSummaryStatsForUser(user: UserAccount): EventSummaryStats {
  const visible = listEventsForUser(user);
  const today = todayIsoDate();
  const db = getDb();

  let activeRegistrations = 0;
  let certificatesIssued = 0;
  for (const evt of visible) {
    activeRegistrations += evt.registrationCount ?? 0;
    certificatesIssued += evt.certificatesIssuedCount ?? 0;
  }

  let openTasks = 0;
  let overdueTasks = 0;
  if (user.role === 'super_admin' || user.role === 'admin') {
    const taskRows = db
      .prepare('SELECT status, due_date, assigned_admin_id FROM event_tasks')
      .all() as Array<{ status: string; due_date: string; assigned_admin_id: string | null }>;
    const scopedTasks = taskRows.filter((t) =>
      user.role === 'admin' ? t.assigned_admin_id === user.id : true,
    );
    openTasks = scopedTasks.filter((t) => t.status !== 'Completed').length;
    overdueTasks = scopedTasks.filter((t) => t.status !== 'Completed' && t.due_date < today).length;
  }

  return {
    totalEvents: visible.length,
    upcomingEvents: visible.filter(
      (e) => (e.status === 'Published' || e.status === 'Ongoing') && e.eventDate >= today,
    ).length,
    publishedEvents: visible.filter((e) => e.status === 'Published').length,
    activeRegistrations,
    completedEvents: visible.filter((e) => e.status === 'Completed').length,
    cancelledEvents: visible.filter((e) => e.status === 'Cancelled').length,
    openTasks,
    overdueTasks,
    certificatesIssued,
  };
}

export interface CreateOrUpdateEventInput {
  name: string;
  description: string;
  category: EventCategory;
  eventType: EventType;
  departmentCode?: string;
  eligibleDepartments?: string[];
  organizationId?: string;
  associationName?: string;
  eligibleBranches?: string[];
  eligibilityMode: EventEligibilityMode;
  eligibilityNotes?: string;
  posterUrl?: string;
  posterFileName?: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  registrationOpenDate: string;
  registrationCloseDate: string;
  maxCapacity: number;
  requireApproval?: boolean;
  organizerName: string;
  organizerEmail: string;
  primaryOrganizerUserId?: string;
  primaryOrganizerMemberId?: string;
  primaryOrganizerType?: EventOrganizerType;
  coordinators?: EventCoordinatorAssignment[];
  contactInfo: string;
  instructions?: string;
  assignedAdminIds?: string[];
  certificateEligibilityRule?: 'present_only' | 'registered_or_present';
  defaultCertificateTemplateId?: string;
  customFields?: EventCustomFieldDef[];
  reminderConfig?: EventReminderConfig;
  publishNow?: boolean;
}

function validateEventInput(input: CreateOrUpdateEventInput): void {
  if (!input.name.trim()) throw new Error('Event name is required.');
  if (!input.description.trim()) throw new Error('Event description is required.');
  if (!input.venue.trim()) throw new Error('Venue is required.');
  if (!input.eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.eventDate)) {
    throw new Error('Valid event date (YYYY-MM-DD) is required.');
  }
  if (!input.registrationOpenDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.registrationOpenDate)) {
    throw new Error('Valid registration opening date is required.');
  }
  if (!input.registrationCloseDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.registrationCloseDate)) {
    throw new Error('Valid registration closing date is required.');
  }
  if (input.registrationOpenDate > input.registrationCloseDate) {
    throw new Error('Registration opening date cannot be later than registration closing date.');
  }
  if (input.startTime && input.endTime && input.startTime >= input.endTime) {
    throw new Error('Event end time must be later than start time.');
  }
  if (!Number.isFinite(input.maxCapacity) || input.maxCapacity < 1 || input.maxCapacity > 50000) {
    throw new Error('Maximum capacity must be between 1 and 50,000.');
  }
  if (
    input.eligibilityMode === 'departments' &&
    (!input.eligibleDepartments || input.eligibleDepartments.length === 0) &&
    !input.departmentCode
  ) {
    throw new Error('Select at least one eligible department for department-scoped events.');
  }
  if (
    input.eligibilityMode === 'branches_associations' &&
    (!input.eligibleBranches || input.eligibleBranches.length === 0) &&
    !input.associationName?.trim()
  ) {
    throw new Error('Specify eligible branches or association name for association-level events.');
  }
}

function resolveAssignedAdminNames(adminIds: string[]): { ids: string[]; names: string[] } {
  const uniqueIds = Array.from(new Set(adminIds.map((id) => id.trim()).filter(Boolean)));
  const ids: string[] = [];
  const names: string[] = [];
  for (const id of uniqueIds) {
    const rec = getUserRecordById(id);
    if (rec && rec.active && (rec.role === 'super_admin' || rec.role === 'admin')) {
      ids.push(rec.id);
      names.push(rec.name);
    }
  }
  return { ids, names };
}

export async function createEventRecord(
  input: CreateOrUpdateEventInput,
  actor: UserAccount,
): Promise<EventRecord> {
  if (!canCreateOrPublishEvent(actor, input.organizationId)) {
    throw new Error('Only authorized Super Admins or scoped Organization Leads can create events.');
  }
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  if (input.organizationId?.trim()) {
    const orgExists = db
      .prepare('SELECT id, name FROM organizations WHERE id = ?')
      .get(input.organizationId.trim()) as { id?: string; name?: string } | undefined;
    if (!orgExists) {
      throw new Error('Selected organization does not exist.');
    }
  }
  validateEventInput(input);
  const id = `evt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const eventCode = allocateNextEventCode(db);
  const stamp = formatNowTimestamp();
  const initialStatus: EventStatus = input.publishNow ? 'Published' : 'Draft';
  const assigned = resolveAssignedAdminNames(input.assignedAdminIds ?? []);
  const orgName = resolveOrganizationNameForEvent(input.organizationId);

  db.prepare(
    `INSERT INTO events (
       id, event_code, name, description, category, event_type, status, department_code,
       eligible_departments_json, organization_id, association_name, eligible_branches_json, eligibility_mode, eligibility_notes,
       poster_url, poster_file_name, event_date, start_time, end_time, venue,
       registration_open_date, registration_close_date, max_capacity, require_approval,
       organizer_name, organizer_email, primary_organizer_user_id, primary_organizer_member_id, primary_organizer_type,
       contact_info, instructions,
       assigned_admin_ids_json, assigned_admin_names_json,
       certificate_eligibility_rule, default_certificate_template_id, custom_fields_json, reminder_config_json,
       published_at, cancelled_reason, created_by_id, created_by_name, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  ).run(
    id,
    eventCode,
    input.name.trim(),
    input.description.trim(),
    input.category,
    input.eventType,
    initialStatus,
    input.departmentCode?.trim() || null,
    JSON.stringify(input.eligibleDepartments ?? (input.departmentCode ? [input.departmentCode] : [])),
    input.organizationId?.trim() || null,
    input.associationName?.trim() || orgName || null,
    JSON.stringify(input.eligibleBranches ?? []),
    input.eligibilityMode,
    input.eligibilityNotes?.trim() || null,
    input.posterUrl?.trim() || null,
    input.posterFileName?.trim() || null,
    input.eventDate,
    input.startTime || '09:30',
    input.endTime || '17:00',
    input.venue.trim(),
    input.registrationOpenDate,
    input.registrationCloseDate,
    Math.floor(input.maxCapacity),
    input.requireApproval ? 1 : 0,
    input.organizerName.trim() || actor.name,
    input.organizerEmail.trim() || actor.email,
    input.primaryOrganizerUserId?.trim() || null,
    input.primaryOrganizerMemberId?.trim() || null,
    input.primaryOrganizerType || null,
    input.contactInfo.trim() || actor.email,
    input.instructions?.trim() || null,
    JSON.stringify(assigned.ids),
    JSON.stringify(assigned.names),
    input.certificateEligibilityRule ?? 'present_only',
    input.defaultCertificateTemplateId ?? null,
    JSON.stringify(input.customFields ?? []),
    JSON.stringify(
      input.reminderConfig ?? {
        hours24: true,
        hours2: true,
        onRegistrationOpen: true,
      },
    ),
    input.publishNow ? stamp : null,
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  validateAndSyncEventOrganizationAndCoordinators(
    id,
    input.organizationId,
    input.coordinators,
    actor,
  );

  appendEventActivity(
    id,
    actor,
    input.publishNow ? 'Event Created & Published' : 'Event Draft Created',
    `${eventCode} (${input.name.trim()}) saved as ${initialStatus}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: input.publishNow ? 'published event' : 'created draft event',
    activityTarget: `${eventCode} · ${input.name.trim()}`,
    audit: {
      action: input.publishNow ? 'Event Published' : 'Event Created',
      summary: `${input.publishNow ? 'Created and published' : 'Created draft'} event ${eventCode} "${input.name.trim()}" (${input.eventType}, ${input.eventDate})`,
      affectedEntity: eventCode,
      newStatus: initialStatus,
    },
    notifications: input.publishNow
      ? [
          {
            id: `notif-evt-pub-${id}`,
            title: `New Event Published: ${input.name.trim()}`,
            description: `${input.eventType} · ${input.eventDate} at ${input.venue.trim()}. Registration open ${input.registrationOpenDate} to ${input.registrationCloseDate}.`,
            targetRoute: `/events/${id}`,
          },
        ]
      : undefined,
  });

  const created = getEventById(id);
  if (!created) throw new Error('Failed to load created event.');
  return created;
}

export async function updateEventRecord(
  eventId: string,
  patch: Partial<CreateOrUpdateEventInput> & { status?: EventStatus; cancelledReason?: string },
  actor: UserAccount,
): Promise<EventRecord> {
  const existing = getEventById(eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) {
    throw new Error('You do not have permission to edit this event.');
  }

  const merged: CreateOrUpdateEventInput = {
    name: patch.name ?? existing.name,
    description: patch.description ?? existing.description,
    category: patch.category ?? existing.category,
    eventType: patch.eventType ?? existing.eventType,
    departmentCode: patch.departmentCode !== undefined ? patch.departmentCode : existing.departmentCode,
    eligibleDepartments: patch.eligibleDepartments ?? existing.eligibleDepartments,
    organizationId: patch.organizationId !== undefined ? patch.organizationId : existing.organizationId,
    associationName: patch.associationName !== undefined ? patch.associationName : existing.associationName,
    eligibleBranches: patch.eligibleBranches ?? existing.eligibleBranches,
    eligibilityMode: patch.eligibilityMode ?? existing.eligibilityMode,
    eligibilityNotes: patch.eligibilityNotes !== undefined ? patch.eligibilityNotes : existing.eligibilityNotes,
    posterUrl: patch.posterUrl !== undefined ? patch.posterUrl : existing.posterUrl,
    posterFileName: patch.posterFileName !== undefined ? patch.posterFileName : existing.posterFileName,
    eventDate: patch.eventDate ?? existing.eventDate,
    startTime: patch.startTime ?? existing.startTime,
    endTime: patch.endTime ?? existing.endTime,
    venue: patch.venue ?? existing.venue,
    registrationOpenDate: patch.registrationOpenDate ?? existing.registrationOpenDate,
    registrationCloseDate: patch.registrationCloseDate ?? existing.registrationCloseDate,
    maxCapacity: patch.maxCapacity ?? existing.maxCapacity,
    requireApproval: patch.requireApproval ?? existing.requireApproval,
    organizerName: patch.organizerName ?? existing.organizerName,
    organizerEmail: patch.organizerEmail ?? existing.organizerEmail,
    primaryOrganizerUserId:
      patch.primaryOrganizerUserId !== undefined
        ? patch.primaryOrganizerUserId
        : existing.primaryOrganizerUserId,
    primaryOrganizerMemberId:
      patch.primaryOrganizerMemberId !== undefined
        ? patch.primaryOrganizerMemberId
        : existing.primaryOrganizerMemberId,
    primaryOrganizerType:
      patch.primaryOrganizerType !== undefined
        ? patch.primaryOrganizerType
        : existing.primaryOrganizerType,
    coordinators: patch.coordinators !== undefined ? patch.coordinators : existing.coordinators,
    contactInfo: patch.contactInfo ?? existing.contactInfo,
    instructions: patch.instructions !== undefined ? patch.instructions : existing.instructions,
    assignedAdminIds: patch.assignedAdminIds ?? existing.assignedAdminIds,
    certificateEligibilityRule: patch.certificateEligibilityRule ?? existing.certificateEligibilityRule,
    defaultCertificateTemplateId:
      patch.defaultCertificateTemplateId !== undefined
        ? patch.defaultCertificateTemplateId
        : existing.defaultCertificateTemplateId,
    customFields: patch.customFields ?? existing.customFields,
    reminderConfig: patch.reminderConfig ?? existing.reminderConfig,
  };
  validateEventInput(merged);

  const nextStatus = patch.status ?? existing.status;
  if (
    nextStatus === 'Published' &&
    existing.status === 'Draft' &&
    !canCreateOrPublishEvent(actor, merged.organizationId)
  ) {
    throw new Error('Only Super Admin or scoped Organization Lead can publish draft events.');
  }

  validateAndSyncEventOrganizationAndCoordinators(
    eventId,
    merged.organizationId,
    merged.coordinators,
    actor,
  );
  const resolvedOrgName = resolveOrganizationNameForEvent(merged.organizationId);
  const assigned = resolveAssignedAdminNames(merged.assignedAdminIds ?? []);
  const stamp = formatNowTimestamp();
  const db = getDb();

  db.prepare(
    `UPDATE events SET
       name = ?, description = ?, category = ?, event_type = ?, status = ?,
       department_code = ?, eligible_departments_json = ?, organization_id = ?, association_name = ?,
       eligible_branches_json = ?, eligibility_mode = ?, eligibility_notes = ?,
       poster_url = ?, poster_file_name = ?, event_date = ?, start_time = ?, end_time = ?, venue = ?,
       registration_open_date = ?, registration_close_date = ?, max_capacity = ?, require_approval = ?,
       organizer_name = ?, organizer_email = ?, primary_organizer_user_id = ?, primary_organizer_member_id = ?, primary_organizer_type = ?,
       contact_info = ?, instructions = ?,
       assigned_admin_ids_json = ?, assigned_admin_names_json = ?,
       certificate_eligibility_rule = ?, default_certificate_template_id = ?,
       custom_fields_json = ?, reminder_config_json = ?,
       cancelled_reason = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    merged.name.trim(),
    merged.description.trim(),
    merged.category,
    merged.eventType,
    nextStatus,
    merged.departmentCode?.trim() || null,
    JSON.stringify(merged.eligibleDepartments ?? []),
    merged.organizationId?.trim() || null,
    merged.associationName?.trim() || resolvedOrgName || null,
    JSON.stringify(merged.eligibleBranches ?? []),
    merged.eligibilityMode,
    merged.eligibilityNotes?.trim() || null,
    merged.posterUrl?.trim() || null,
    merged.posterFileName?.trim() || null,
    merged.eventDate,
    merged.startTime,
    merged.endTime,
    merged.venue.trim(),
    merged.registrationOpenDate,
    merged.registrationCloseDate,
    Math.floor(merged.maxCapacity),
    merged.requireApproval ? 1 : 0,
    merged.organizerName.trim(),
    merged.organizerEmail.trim(),
    merged.primaryOrganizerUserId?.trim() || null,
    merged.primaryOrganizerMemberId?.trim() || null,
    merged.primaryOrganizerType || null,
    merged.contactInfo.trim(),
    merged.instructions?.trim() || null,
    JSON.stringify(assigned.ids),
    JSON.stringify(assigned.names),
    merged.certificateEligibilityRule ?? 'present_only',
    merged.defaultCertificateTemplateId ?? null,
    JSON.stringify(merged.customFields ?? []),
    JSON.stringify(merged.reminderConfig ?? existing.reminderConfig),
    patch.cancelledReason ?? existing.cancelledReason ?? null,
    stamp,
    eventId,
  );

  appendEventActivity(
    eventId,
    actor,
    'Event Updated',
    `Updated ${existing.eventCode} details${nextStatus !== existing.status ? ` (status: ${existing.status} -> ${nextStatus})` : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated event',
    activityTarget: `${existing.eventCode} · ${merged.name.trim()}`,
    audit: {
      action:
        nextStatus === 'Archived'
          ? 'Event Archived'
          : nextStatus === 'Cancelled'
            ? 'Event Cancelled'
            : 'Event Updated',
      summary: `Updated event ${existing.eventCode} "${merged.name.trim()}"`,
      affectedEntity: existing.eventCode,
      previousStatus: existing.status,
      newStatus: nextStatus,
      reasonOrNote: patch.cancelledReason,
    },
  });

  const updated = getEventById(eventId);
  if (!updated) throw new Error('Event reload failed.');
  return updated;
}

export async function transitionEventLifecycle(
  eventId: string,
  action: 'publish' | 'cancel' | 'archive' | 'complete',
  actor: UserAccount,
  reason?: string,
): Promise<{ event: EventRecord; notifiedCount: number }> {
  const existing = getEventById(eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canCreateOrPublishEvent(actor)) {
    throw new Error('Only Super Admin can change event lifecycle status.');
  }

  const stamp = formatNowTimestamp();
  const db = getDb();
  let nextStatus: EventStatus = existing.status;

  if (action === 'publish') nextStatus = 'Published';
  else if (action === 'cancel') {
    if (!reason?.trim()) throw new Error('A cancellation reason is required.');
    nextStatus = 'Cancelled';
  } else if (action === 'archive') {
    nextStatus = 'Archived';
  } else if (action === 'complete') {
    nextStatus = 'Completed';
  }

  db.prepare(
    `UPDATE events
     SET status = ?,
         published_at = CASE WHEN ? = 'Published' AND published_at IS NULL THEN ? ELSE published_at END,
         cancelled_reason = CASE WHEN ? = 'Cancelled' THEN ? ELSE cancelled_reason END,
         updated_at = ?
     WHERE id = ?`,
  ).run(nextStatus, nextStatus, stamp, nextStatus, reason?.trim() ?? null, stamp, eventId);

  const updated = getEventById(eventId)!;
  const rawState = await readBuildXRawState();
  let notifiedCount = 0;

  if (action === 'publish') {
    const eligibleStudents = rawState.students.filter((st) => {
      if (st.status !== 'Active') return false;
      const pseudoUser: UserAccount = {
        id: st.id,
        name: st.name,
        email: st.email,
        role: 'student',
        studentId: st.studentId,
        departmentCode: st.departmentCode,
        active: true,
        createdAt: st.joinedDate,
      };
      return isStudentEligibleForEvent(pseudoUser, updated);
    });
    notifiedCount = eligibleStudents.length;

    if (eligibleStudents.length > 0 && updated.reminderConfig.onRegistrationOpen) {
      await dispatchPersonalizedEmailItems(
        eligibleStudents.slice(0, 100).map((s) => ({
          recipientEmail: s.email,
          recipientName: s.name,
          subject: `[BuildX Event] Registration Open: ${updated.name}`,
          text: `Hello ${s.name},\n\nBuildX has published "${updated.name}" (${updated.eventType}).\nDate: ${updated.eventDate} (${updated.startTime} - ${updated.endTime})\nVenue: ${updated.venue}\nRegistration Window: ${updated.registrationOpenDate} to ${updated.registrationCloseDate}\n\nLog in to BuildX Events to reserve your seat.\n\nRegards,\n${rawState.settings.general.platformName}`,
        })),
        rawState.settings.email,
      );
    }
  } else if (action === 'cancel') {
    const regs = listEventRegistrations(eventId).filter(
      (r) => r.status === 'Confirmed' || r.status === 'Pending Approval',
    );
    notifiedCount = regs.length;
    if (regs.length > 0) {
      await dispatchPersonalizedEmailItems(
        regs.map((r) => ({
          recipientEmail: r.studentEmail,
          recipientName: r.studentName,
          subject: `[Event Cancelled] ${updated.name} (${updated.eventCode})`,
          text: `Hello ${r.studentName},\n\nWe regret to inform you that "${updated.name}" scheduled for ${updated.eventDate} has been cancelled.\nReason: ${reason?.trim()}\n\nReference: ${r.registrationRef}\n\nRegards,\n${rawState.settings.general.platformName}`,
        })),
        rawState.settings.email,
      );
    }
  }

  appendEventActivity(
    eventId,
    actor,
    `Event ${nextStatus}`,
    `Transitioned ${updated.eventCode} from ${existing.status} to ${nextStatus}${reason?.trim() ? ` (${reason.trim()})` : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: `${action}d event`,
    activityTarget: `${updated.eventCode} · ${updated.name}`,
    audit: {
      action:
        action === 'publish'
          ? 'Event Published'
          : action === 'cancel'
            ? 'Event Cancelled'
            : action === 'archive'
              ? 'Event Archived'
              : 'Event Updated',
      summary: `${actor.name} set event ${updated.eventCode} status to ${nextStatus}`,
      affectedEntity: updated.eventCode,
      previousStatus: existing.status,
      newStatus: nextStatus,
      reasonOrNote: reason?.trim(),
      recipientsNotified: notifiedCount,
    },
    notifications:
      action === 'publish'
        ? [
            {
              id: `notif-evt-pub-${eventId}-${stamp.replace(/\s+/g, '')}`,
              title: `Event Published: ${updated.name}`,
              description: `${updated.eventType} on ${updated.eventDate} at ${updated.venue}. Registration closes ${updated.registrationCloseDate}.`,
              targetRoute: `/events/${eventId}`,
            },
          ]
        : action === 'cancel'
          ? [
              {
                id: `notif-evt-can-${eventId}-${stamp.replace(/\s+/g, '')}`,
                title: `Event Cancelled: ${updated.name}`,
                description: `Cancelled: ${reason?.trim() ?? 'Administrative decision'}.`,
                targetRoute: `/events/${eventId}`,
              },
            ]
          : undefined,
  });

  return { event: updated, notifiedCount };
}

export function listEventRegistrations(
  eventId?: string,
  actorUser?: UserAccount | null,
): EventRegistration[] {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);

  if (actorUser?.role === 'student') {
    const emailLower = actorUser.email.trim().toLowerCase();
    const rows = eventId
      ? (db
          .prepare(
            `SELECT * FROM event_registrations
             WHERE event_id = ? AND student_email_lower = ?
             ORDER BY registered_at DESC`,
          )
          .all(eventId, emailLower) as unknown as RegistrationRow[])
      : (db
          .prepare(
            `SELECT * FROM event_registrations
             WHERE student_email_lower = ?
             ORDER BY registered_at DESC`,
          )
          .all(emailLower) as unknown as RegistrationRow[]);
    return rows.map((r) => sanitizeEventRegistrationForViewer(mapRegistrationRow(r), actorUser));
  }

  const rows = eventId
    ? (db
        .prepare('SELECT * FROM event_registrations WHERE event_id = ? ORDER BY registered_at DESC')
        .all(eventId) as unknown as RegistrationRow[])
    : (db
        .prepare('SELECT * FROM event_registrations ORDER BY registered_at DESC')
        .all() as unknown as RegistrationRow[]);

  return rows.map((r) => sanitizeEventRegistrationForViewer(mapRegistrationRow(r), actorUser));
}

export async function registerStudentForEvent(input: {
  eventId: string;
  studentName: string;
  studentEmail: string;
  studentRollNumber: string;
  departmentCode: string;
  academicYear?: number;
  phone?: string;
  studentId?: string;
  customAnswers?: Record<string, string>;
  actor: UserAccount;
  adminBypassWindow?: boolean;
}): Promise<EventRegistration> {
  const event = getEventById(input.eventId);
  if (!event) throw new Error('Event not found.');

  if (event.status !== 'Published' && event.status !== 'Ongoing') {
    throw new Error(`Registration is unavailable because event status is "${event.status}".`);
  }

  const isStudentActor = input.actor.role === 'student';
  if (isStudentActor && !isStudentEligibleForEvent(input.actor, event)) {
    throw new Error('You are not eligible to register for this event based on its department/branch scope.');
  }
  if (!isStudentActor && !canManageEventRegistrationsAndAttendance(input.actor, event)) {
    throw new Error('You do not have permission to register participants for this event.');
  }

  const today = todayIsoDate();
  if (!input.adminBypassWindow && (today < event.registrationOpenDate || today > event.registrationCloseDate)) {
    throw new Error(
      `Registration window is ${event.registrationOpenDate} to ${event.registrationCloseDate}.`,
    );
  }

  const email = input.studentEmail.trim();
  const emailLower = email.toLowerCase();
  const roll = input.studentRollNumber.trim().toUpperCase();
  if (!email || !input.studentName.trim() || !roll || !input.departmentCode.trim()) {
    throw new Error('Student name, email, roll number, and department are required.');
  }

  // Validate required custom fields
  for (const field of event.customFields) {
    if (field.required) {
      const ans = input.customAnswers?.[field.id]?.trim();
      if (!ans) {
        throw new Error(`Required registration field missing: ${field.label}`);
      }
    }
  }

  const db = getDb();
  const stamp = formatNowTimestamp();
  const regId = `reg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  let registrationRef = '';
  const qrToken = `BXQR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const initialStatus: EventRegistrationStatus = event.requireApproval ? 'Pending Approval' : 'Confirmed';

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingDup = db
      .prepare(
        `SELECT id, status FROM event_registrations
         WHERE event_id = ? AND student_email_lower = ?`,
      )
      .get(event.id, emailLower) as { id: string; status: string } | undefined;

    if (existingDup && existingDup.status !== 'Cancelled' && existingDup.status !== 'Rejected') {
      throw new Error('Duplicate registration blocked: this student is already registered for the event.');
    }

    const activeCap = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM event_registrations
         WHERE event_id = ? AND status IN ('Confirmed', 'Pending Approval')`,
      )
      .get(event.id) as { cnt: number };

    if (activeCap.cnt >= event.maxCapacity) {
      throw new Error(`Registration capacity (${event.maxCapacity}) has been reached.`);
    }

    registrationRef = allocateNextRegistrationRef(db);

    if (existingDup) {
      // Reactivate previously cancelled/rejected registration with fresh ref
      db.prepare(
        `UPDATE event_registrations
         SET registration_ref = ?, student_id = ?, student_roll_number = ?, student_name = ?,
             department_code = ?, academic_year = ?, phone = ?, status = ?,
             attendance_status = 'Unmarked', qr_check_in_token = ?, custom_answers_json = ?,
             registered_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        registrationRef,
        input.studentId ?? input.actor.studentId ?? null,
        roll,
        input.studentName.trim(),
        input.departmentCode.trim().toUpperCase(),
        input.academicYear ?? 1,
        input.phone?.trim() || null,
        initialStatus,
        qrToken,
        JSON.stringify(input.customAnswers ?? {}),
        stamp,
        stamp,
        existingDup.id,
      );
    } else {
      db.prepare(
        `INSERT INTO event_registrations (
           id, event_id, registration_ref, student_id, student_roll_number, student_name,
           student_email, student_email_lower, department_code, academic_year, phone, status,
           attendance_status, qr_check_in_token, custom_answers_json, registered_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unmarked', ?, ?, ?, ?)`,
      ).run(
        regId,
        event.id,
        registrationRef,
        input.studentId ?? input.actor.studentId ?? null,
        roll,
        input.studentName.trim(),
        email,
        emailLower,
        input.departmentCode.trim().toUpperCase(),
        input.academicYear ?? 1,
        input.phone?.trim() || null,
        initialStatus,
        qrToken,
        JSON.stringify(input.customAnswers ?? {}),
        stamp,
        stamp,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const saved = db
    .prepare('SELECT * FROM event_registrations WHERE registration_ref = ?')
    .get(registrationRef) as unknown as RegistrationRow;

  appendEventActivity(
    event.id,
    input.actor,
    'Student Registered',
    `${input.studentName.trim()} (${roll}) registered — ${registrationRef} (${initialStatus}).`,
  );

  const rawState = await readBuildXRawState();
  await dispatchPersonalizedEmailItems(
    [
      {
        recipientEmail: email,
        recipientName: input.studentName.trim(),
        subject: `[BuildX Registration ${initialStatus}] ${event.name} (${registrationRef})`,
        text: `Hello ${input.studentName.trim()},\n\nYour registration for "${event.name}" has been recorded.\nRegistration Reference: ${registrationRef}\nStatus: ${initialStatus}\nDate: ${event.eventDate} (${event.startTime} - ${event.endTime})\nVenue: ${event.venue}\nQR Check-in Token: ${qrToken}\n\nRegards,\n${rawState.settings.general.platformName}`,
      },
    ],
    rawState.settings.email,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: input.actor,
    activityAction: 'registered for event',
    activityTarget: `${event.eventCode} (${registrationRef})`,
    audit: {
      action: 'Event Registration',
      summary: `${input.studentName.trim()} (${roll}) registered for ${event.eventCode} (${registrationRef})`,
      affectedEntity: registrationRef,
      departmentCode: input.departmentCode.trim().toUpperCase(),
      newStatus: initialStatus,
    },
    notifications: [
      {
        id: `notif-reg-${registrationRef}`,
        title: `Registration ${initialStatus}: ${event.name}`,
        description: `Reference ${registrationRef} · Seat recorded for ${input.studentName.trim()} on ${event.eventDate}.`,
        targetRoute: `/events/${event.id}`,
      },
    ],
  });

  return mapRegistrationRow(saved);
}

export async function updateRegistrationStatus(
  eventId: string,
  registrationId: string,
  status: EventRegistrationStatus,
  actor: UserAccount,
  certificateCategory?: CertificateCategory,
): Promise<EventRegistration> {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM event_registrations WHERE id = ? AND event_id = ?')
    .get(registrationId, eventId) as unknown as RegistrationRow | undefined;

  if (!row) throw new Error('Registration record not found.');

  const isOwnCancel =
    actor.role === 'student' &&
    status === 'Cancelled' &&
    row.student_email_lower === actor.email.trim().toLowerCase();

  if (!isOwnCancel && !canManageEventRegistrationsAndAttendance(actor, event)) {
    throw new Error('Permission denied to modify this registration.');
  }

  const stamp = formatNowTimestamp();
  db.prepare(
    `UPDATE event_registrations
     SET status = ?,
         certificate_category = COALESCE(?, certificate_category),
         updated_at = ?
     WHERE id = ?`,
  ).run(status, certificateCategory ?? null, stamp, registrationId);

  appendEventActivity(
    eventId,
    actor,
    'Registration Updated',
    `${row.registration_ref} (${row.student_name}) changed from ${row.status} to ${status}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    audit: {
      action: 'Event Registration',
      summary: `Updated registration ${row.registration_ref} for ${event.eventCode} -> ${status}`,
      affectedEntity: row.registration_ref,
      previousStatus: row.status,
      newStatus: status,
    },
  });

  const updated = db
    .prepare('SELECT * FROM event_registrations WHERE id = ?')
    .get(registrationId) as unknown as RegistrationRow;
  return mapRegistrationRow(updated);
}

export async function markAttendanceBulk(
  eventId: string,
  input: {
    updates?: Array<{
      registrationId: string;
      attendanceStatus: EventAttendanceStatus;
      certificateCategory?: CertificateCategory;
    }>;
    qrToken?: string;
  },
  actor: UserAccount,
): Promise<{ updatedCount: number; registrations: EventRegistration[] }> {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEventRegistrationsAndAttendance(actor, event)) {
    throw new Error('Permission denied to update attendance for this event.');
  }

  const db = getDb();
  const stamp = formatNowTimestamp();
  let updatedCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (input.qrToken?.trim()) {
      const token = input.qrToken.trim().toUpperCase();
      const target = db
        .prepare(
          `SELECT id, status FROM event_registrations WHERE event_id = ? AND qr_check_in_token = ?`,
        )
        .get(eventId, token) as { id: string; status: string } | undefined;

      if (!target) {
        throw new Error(`QR check-in token "${token}" does not match any registration in this event.`);
      }
      if (target.status !== 'Confirmed') {
        throw new Error(`Registration is currently "${target.status}" and cannot be checked in.`);
      }

      db.prepare(
        `UPDATE event_registrations
         SET attendance_status = 'Present', attendance_marked_at = ?, attendance_marked_by_name = ?, updated_at = ?
         WHERE id = ?`,
      ).run(stamp, actor.name, stamp, target.id);
      updatedCount += 1;
    }

    for (const item of input.updates ?? []) {
      const info = db
        .prepare(
          `UPDATE event_registrations
           SET attendance_status = ?,
               attendance_marked_at = CASE WHEN ? = 'Unmarked' THEN NULL ELSE ? END,
               attendance_marked_by_name = CASE WHEN ? = 'Unmarked' THEN NULL ELSE ? END,
               certificate_category = COALESCE(?, certificate_category),
               updated_at = ?
           WHERE id = ? AND event_id = ?`,
        )
        .run(
          item.attendanceStatus,
          item.attendanceStatus,
          stamp,
          item.attendanceStatus,
          actor.name,
          item.certificateCategory ?? null,
          stamp,
          item.registrationId,
          eventId,
        );
      if (info.changes > 0) updatedCount += 1;
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  appendEventActivity(
    eventId,
    actor,
    'Attendance Updated',
    `Marked attendance for ${updatedCount} registration(s)${input.qrToken ? ` via QR (${input.qrToken})` : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated attendance for',
    activityTarget: `${event.eventCode} (${updatedCount} participant(s))`,
    audit: {
      action: 'Attendance Updated',
      summary: `Updated attendance for ${updatedCount} participant(s) in ${event.eventCode}`,
      affectedEntity: event.eventCode,
    },
  });

  return {
    updatedCount,
    registrations: listEventRegistrations(eventId, actor),
  };
}

export function listEventTasksForUser(
  user: UserAccount,
  eventId?: string,
): EventTask[] {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const sql = eventId
    ? `SELECT t.*, e.name AS event_name FROM event_tasks t
       JOIN events e ON e.id = t.event_id
       WHERE t.event_id = ?
       ORDER BY t.due_date ASC, t.created_at DESC`
    : `SELECT t.*, e.name AS event_name FROM event_tasks t
       JOIN events e ON e.id = t.event_id
       ORDER BY t.due_date ASC, t.created_at DESC`;

  const rows = (eventId
    ? db.prepare(sql).all(eventId)
    : db.prepare(sql).all()) as unknown as TaskRow[];

  const mapped = rows.map(mapTaskRow);
  if (user.role === 'super_admin') return mapped;
  if (user.role === 'admin') {
    const visibleEventIds = new Set(listEventsForUser(user).map((e) => e.id));
    return mapped.filter((t) => t.assignedAdminId === user.id || visibleEventIds.has(t.eventId));
  }
  return [];
}

export async function createEventTask(
  eventId: string,
  input: {
    title: string;
    description: string;
    assignedAdminId?: string;
    priority: EventTaskPriority;
    startDate: string;
    dueDate: string;
  },
  actor: UserAccount,
): Promise<EventTask> {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEventTasks(actor, event)) {
    throw new Error('Only authorized administrators can assign event tasks.');
  }
  if (!input.title.trim()) throw new Error('Task title is required.');
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) {
    throw new Error('Due date cannot be earlier than start date.');
  }

  const db = getDb();
  const stamp = formatNowTimestamp();
  const taskId = `task-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const assignee = input.assignedAdminId?.trim()
    ? getUserRecordById(input.assignedAdminId.trim())
    : undefined;
  const status: EventTaskStatus = assignee ? 'Assigned' : 'Pending';

  db.prepare(
    `INSERT INTO event_tasks (
       id, event_id, title, description, assigned_admin_id, assigned_admin_name, assigned_admin_email,
       priority, start_date, due_date, status, completion_notes,
       created_by_id, created_by_name, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  ).run(
    taskId,
    eventId,
    input.title.trim(),
    input.description.trim() || input.title.trim(),
    assignee?.id ?? null,
    assignee?.name ?? null,
    assignee?.email ?? null,
    input.priority,
    input.startDate || todayIsoDate(),
    input.dueDate || event.eventDate,
    status,
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  db.prepare(
    `INSERT INTO event_task_activities (id, task_id, event_id, actor_name, actor_role, action, previous_value, new_value, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  ).run(
    `tact-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    taskId,
    eventId,
    actor.name,
    roleIdToAuditRole(actor.role),
    assignee ? 'Task Assigned' : 'Task Created',
    assignee ? assignee.name : status,
    input.title.trim(),
    stamp,
  );

  appendEventActivity(
    eventId,
    actor,
    'Task Created',
    `Task "${input.title.trim()}"${assignee ? ` assigned to ${assignee.name}` : ''} (due ${input.dueDate || event.eventDate}).`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'assigned event task',
    activityTarget: `${event.eventCode} · ${input.title.trim()}`,
    audit: {
      action: 'Task Assigned',
      summary: `Created event task "${input.title.trim()}" for ${event.eventCode}${assignee ? ` -> ${assignee.name}` : ''}`,
      affectedEntity: taskId,
      newStatus: status,
    },
    notifications: assignee
      ? [
          {
            id: `notif-task-${taskId}`,
            title: `Event Task Assigned: ${input.title.trim()}`,
            description: `${event.name} · Due ${input.dueDate || event.eventDate} (${input.priority} priority).`,
            targetRoute: `/events/${eventId}`,
          },
        ]
      : undefined,
  });

  const saved = db
    .prepare(
      `SELECT t.*, e.name AS event_name FROM event_tasks t
       JOIN events e ON e.id = t.event_id WHERE t.id = ?`,
    )
    .get(taskId) as unknown as TaskRow;
  return mapTaskRow(saved);
}

export async function updateEventTask(
  eventId: string,
  taskId: string,
  patch: {
    status?: EventTaskStatus;
    assignedAdminId?: string;
    priority?: EventTaskPriority;
    dueDate?: string;
    completionNotes?: string;
  },
  actor: UserAccount,
): Promise<EventTask> {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*, e.name AS event_name FROM event_tasks t
       JOIN events e ON e.id = t.event_id
       WHERE t.id = ? AND t.event_id = ?`,
    )
    .get(taskId, eventId) as unknown as TaskRow | undefined;

  if (!row) throw new Error('Task not found.');
  const currentTask = mapTaskRow(row);

  if (!canUpdateEventTask(actor, currentTask, event)) {
    throw new Error('You are not authorized to update this event task.');
  }
  if (patch.assignedAdminId !== undefined && !canManageEventTasks(actor, event)) {
    throw new Error('Only Super Admin or event leads can reassign tasks.');
  }

  const stamp = formatNowTimestamp();
  const nextAssignee =
    patch.assignedAdminId !== undefined
      ? patch.assignedAdminId.trim()
        ? getUserRecordById(patch.assignedAdminId.trim())
        : undefined
      : undefined;

  const nextStatus = patch.status ?? row.status;
  const assigneeId =
    patch.assignedAdminId !== undefined ? nextAssignee?.id ?? null : row.assigned_admin_id;
  const assigneeName =
    patch.assignedAdminId !== undefined ? nextAssignee?.name ?? null : row.assigned_admin_name;
  const assigneeEmail =
    patch.assignedAdminId !== undefined ? nextAssignee?.email ?? null : row.assigned_admin_email;

  db.prepare(
    `UPDATE event_tasks
     SET status = ?,
         assigned_admin_id = ?,
         assigned_admin_name = ?,
         assigned_admin_email = ?,
         priority = COALESCE(?, priority),
         due_date = COALESCE(?, due_date),
         completion_notes = COALESCE(?, completion_notes),
         updated_at = ?
     WHERE id = ?`,
  ).run(
    nextStatus,
    assigneeId,
    assigneeName,
    assigneeEmail,
    patch.priority ?? null,
    patch.dueDate ?? null,
    patch.completionNotes ?? null,
    stamp,
    taskId,
  );

  db.prepare(
    `INSERT INTO event_task_activities (id, task_id, event_id, actor_name, actor_role, action, previous_value, new_value, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `tact-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    taskId,
    eventId,
    actor.name,
    roleIdToAuditRole(actor.role),
    patch.assignedAdminId !== undefined ? 'Task Reassigned' : 'Task Updated',
    row.status,
    nextStatus,
    patch.completionNotes?.trim() || (nextAssignee ? `Reassigned to ${nextAssignee.name}` : null),
    stamp,
  );

  appendEventActivity(
    eventId,
    actor,
    'Task Updated',
    `Task "${row.title}" status updated to ${nextStatus}${assigneeName ? ` (${assigneeName})` : ''}.`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'updated event task',
    activityTarget: `${event.eventCode} · ${row.title}`,
    audit: {
      action: 'Task Updated',
      summary: `Updated task "${row.title}" on ${event.eventCode} (${row.status} -> ${nextStatus})`,
      affectedEntity: taskId,
      previousStatus: row.status,
      newStatus: nextStatus,
      reasonOrNote: patch.completionNotes,
    },
  });

  const updated = db
    .prepare(
      `SELECT t.*, e.name AS event_name FROM event_tasks t
       JOIN events e ON e.id = t.event_id WHERE t.id = ?`,
    )
    .get(taskId) as unknown as TaskRow;
  return mapTaskRow(updated);
}

export async function dispatchEventNotificationsAndReminders(
  eventId: string,
  input: {
    kind: 'reminder_24h' | 'reminder_2h' | 'announcement' | 'custom_update';
    customSubject?: string;
    customMessage?: string;
  },
  actor: UserAccount,
): Promise<{ recipientCount: number; deliveryNote: string }> {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEvent(actor, event) && !hasEventPermission(actor, event, 'send_emails')) {
    throw new Error('Permission denied to dispatch notifications for this event.');
  }

  const rawState = await readBuildXRawState();
  const regs = listEventRegistrations(eventId).filter(
    (r) => r.status === 'Confirmed' || r.status === 'Pending Approval',
  );

  const recipients =
    input.kind === 'announcement'
      ? rawState.students
          .filter((s) => s.status === 'Active')
          .map((s) => ({ name: s.name, email: s.email, ref: event.eventCode }))
      : regs.map((r) => ({ name: r.studentName, email: r.studentEmail, ref: r.registrationRef }));

  const defaultSubject =
    input.kind === 'reminder_24h'
      ? `[24h Reminder] ${event.name} is tomorrow (${event.eventDate})`
      : input.kind === 'reminder_2h'
        ? `[Starting Soon] ${event.name} begins at ${event.startTime}`
        : `[BuildX Event Update] ${event.name}`;

  const subject = input.customSubject?.trim() || defaultSubject;
  const body =
    input.customMessage?.trim() ||
    `Event: ${event.name} (${event.eventCode})\nDate: ${event.eventDate} · ${event.startTime} - ${event.endTime}\nVenue: ${event.venue}`;

  const relayRes = await dispatchPersonalizedEmailItems(
    recipients.map((rec) => ({
      recipientEmail: rec.email,
      recipientName: rec.name,
      subject,
      text: `Hello ${rec.name},\n\n${body}\n\nReference: ${rec.ref}\n\nRegards,\n${rawState.settings.general.platformName}`,
    })),
    rawState.settings.email,
  );

  const db = getDb();
  const stamp = formatNowTimestamp();
  const nextReminderConfig: EventReminderConfig = {
    ...event.reminderConfig,
    lastReminderSentAt: stamp,
  };
  db.prepare('UPDATE events SET reminder_config_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(nextReminderConfig),
    stamp,
    eventId,
  );

  appendEventActivity(
    eventId,
    actor,
    'Notification Dispatched',
    `Sent ${input.kind} notice to ${recipients.length} recipient(s). ${relayRes.note}`,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'dispatched event reminder',
    activityTarget: `${event.eventCode} (${recipients.length} recipients)`,
    audit: {
      action: 'Email Sent',
      summary: `Sent ${input.kind} notifications for ${event.eventCode} to ${recipients.length} recipient(s)`,
      affectedEntity: event.eventCode,
      recipientsNotified: recipients.length,
    },
    notifications: [
      {
        id: `notif-evt-rem-${eventId}-${input.kind}-${Date.now()}`,
        title: subject,
        description: `${event.name} · ${event.eventDate} at ${event.venue}.`,
        targetRoute: `/events/${eventId}`,
      },
    ],
  });

  return {
    recipientCount: recipients.length,
    deliveryNote: relayRes.note,
  };
}

export function getEventDetailBundle(eventId: string, user: UserAccount): {
  event: EventRecord;
  registrations: EventRegistration[];
  tasks: EventTask[];
  taskActivities: EventTaskActivity[];
  activities: EventActivityLog[];
} | null {
  const event = getEventById(eventId);
  if (!event || !canViewEvent(user, event)) return null;

  const db = getDb();
  const registrations = listEventRegistrations(eventId, user);
  const tasks = listEventTasksForUser(user, eventId);

  const taskActivities = (
    user.role === 'student'
      ? []
      : (db
          .prepare(
            `SELECT id, task_id, event_id, actor_name, actor_role, action, previous_value, new_value, note, created_at
             FROM event_task_activities WHERE event_id = ? ORDER BY created_at DESC LIMIT 60`,
          )
          .all(eventId) as Array<{
            id: string;
            task_id: string;
            event_id: string;
            actor_name: string;
            actor_role: EventTaskActivity['actorRole'];
            action: string;
            previous_value: string | null;
            new_value: string | null;
            note: string | null;
            created_at: string;
          }>)
  ).map((r) => ({
    id: r.id,
    taskId: r.task_id,
    eventId: r.event_id,
    actorName: r.actor_name,
    actorRole: r.actor_role,
    action: r.action,
    previousValue: r.previous_value ?? undefined,
    newValue: r.new_value ?? undefined,
    note: r.note ?? undefined,
    createdAt: r.created_at,
  }));

  const activities = (
    user.role === 'student'
      ? []
      : (db
          .prepare(
            `SELECT id, event_id, actor_name, actor_role, action, summary, created_at
             FROM event_activities WHERE event_id = ? ORDER BY created_at DESC LIMIT 80`,
          )
          .all(eventId) as Array<{
            id: string;
            event_id: string;
            actor_name: string;
            actor_role: EventActivityLog['actorRole'];
            action: string;
            summary: string;
            created_at: string;
          }>)
  ).map((r) => ({
    id: r.id,
    eventId: r.event_id,
    actorName: r.actor_name,
    actorRole: r.actor_role,
    action: r.action,
    summary: r.summary,
    createdAt: r.created_at,
  }));

  return {
    event,
    registrations,
    tasks,
    taskActivities,
    activities,
  };
}
