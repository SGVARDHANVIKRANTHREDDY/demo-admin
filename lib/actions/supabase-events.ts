import 'server-only';

import crypto from 'node:crypto';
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
import {
  listEventActivitiesFromSupabase,
  listEventRegistrationsFromSupabase,
  listEventsFromSupabase,
  listEventTasksFromSupabase,
} from '@/lib/queries/events';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import {
  appendBuildXNotificationAndAuditInSupabaseAction,
} from '@/lib/actions/supabase-state';
import type {
  CertificateCategory,
  EventActivityLog,
  EventAttendanceStatus,
  EventCategory,
  EventCoordinatorAssignment,
  EventCustomFieldDef,
  EventEligibilityMode,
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
import type { Database, Json } from '@/types/database';

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

async function appendEventActivitySupabase(
  eventId: string,
  actor: UserAccount,
  action: string,
  summary: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from('event_activities').insert({
    id: makeUid('eact'),
    event_id: eventId,
    actor_name: actor.name,
    actor_role: roleIdToAuditRole(actor.role),
    action,
    summary,
  });
}

export async function getEventByIdSupabaseAction(
  eventId: string,
  viewer?: UserAccount | null,
): Promise<EventRecord | null> {
  if (viewer) {
    const visible = await listEventsFromSupabase(viewer);
    return visible.find((e) => e.id === eventId) ?? null;
  }
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from('events').select('*').eq('id', eventId).maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    eventCode: data.event_code,
    name: data.name,
    description: data.description,
    category: data.category as EventCategory,
    eventType: data.event_type as EventType,
    status: data.status as EventStatus,
    departmentCode: data.department_code ?? undefined,
    eligibleDepartments: data.eligible_departments ?? [],
    organizationId: data.organization_id ?? undefined,
    associationName: data.association_name ?? undefined,
    eligibleBranches: data.eligible_branches ?? [],
    eligibilityMode: data.eligibility_mode as EventEligibilityMode,
    eventDate: data.event_date,
    startTime: data.start_time,
    endTime: data.end_time,
    venue: data.venue,
    registrationOpenDate: data.registration_open_date,
    registrationCloseDate: data.registration_close_date,
    maxCapacity: data.max_capacity,
    requireApproval: data.require_approval,
    organizerName: data.organizer_name,
    organizerEmail: data.organizer_email,
    contactInfo: data.contact_info,
    assignedAdminIds: data.assigned_admin_ids ?? [],
    assignedAdminNames: data.assigned_admin_names ?? [],
    certificateEligibilityRule: data.certificate_eligibility_rule as EventRecord['certificateEligibilityRule'],
    defaultCertificateTemplateId: data.default_certificate_template_id ?? undefined,
    customFields: Array.isArray(data.custom_fields) ? (data.custom_fields as unknown as EventCustomFieldDef[]) : [],
    reminderConfig: (data.reminder_config as unknown as EventReminderConfig) ?? {
      hours24: true,
      hours2: true,
      onRegistrationOpen: true,
    },
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function getEventSummaryStatsSupabaseAction(
  user: UserAccount,
): Promise<EventSummaryStats> {
  const [visible, tasks] = await Promise.all([
    listEventsFromSupabase(user),
    listEventTasksFromSupabase(),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const scopedTasks =
    user.role === 'admin' ? tasks.filter((t) => t.assignedAdminId === user.id) : tasks;

  return {
    totalEvents: visible.length,
    upcomingEvents: visible.filter(
      (e) => (e.status === 'Published' || e.status === 'Ongoing') && e.eventDate >= today,
    ).length,
    publishedEvents: visible.filter((e) => e.status === 'Published').length,
    activeRegistrations: visible.reduce((sum, e) => sum + (e.registrationCount ?? 0), 0),
    completedEvents: visible.filter((e) => e.status === 'Completed').length,
    cancelledEvents: visible.filter((e) => e.status === 'Cancelled').length,
    openTasks: scopedTasks.filter((t) => t.status !== 'Completed').length,
    overdueTasks: scopedTasks.filter((t) => t.status !== 'Completed' && t.dueDate < today).length,
    certificatesIssued: visible.reduce((sum, e) => sum + (e.certificatesIssuedCount ?? 0), 0),
  };
}

export async function createEventInSupabaseAction(
  input: {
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
    assignedAdminNames?: string[];
    certificateEligibilityRule?: 'present_only' | 'registered_or_present';
    defaultCertificateTemplateId?: string;
    customFields?: EventCustomFieldDef[];
    reminderConfig?: EventReminderConfig;
    publishNow?: boolean;
    publishImmediately?: boolean;
  },
  actor: UserAccount,
): Promise<EventRecord> {
  if (!canCreateOrPublishEvent(actor, input.organizationId)) {
    throw new Error('Permission denied to create this event.');
  }
  const supabase = await createSupabaseServerClient();
  const { data: eventCode } = await supabase.rpc('allocate_next_code', {
    p_prefix: 'BX-EVT',
    p_pad: 5,
  });

  const assignedIds = input.assignedAdminIds ?? [];
  let assignedNames = input.assignedAdminNames ?? [];
  if (assignedIds.length > 0 && assignedNames.length === 0) {
    const { data: profs } = await supabase.from('profiles').select('id, name').in('id', assignedIds);
    const byId = new Map((profs ?? []).map((p) => [p.id, p.name]));
    assignedNames = assignedIds.map((id) => byId.get(id)).filter((n): n is string => Boolean(n));
  }

  const eventId = makeUid('evt');
  const shouldPublish = Boolean(input.publishNow ?? input.publishImmediately);
  const status: EventStatus = shouldPublish ? 'Published' : 'Draft';

  const { error } = await supabase.from('events').insert({
    id: eventId,
    event_code: eventCode || `BX-EVT-${Date.now().toString().slice(-5)}`,
    name: input.name.trim(),
    description: input.description.trim(),
    category: input.category,
    event_type: input.eventType,
    status,
    department_code: input.departmentCode ?? null,
    eligible_departments: input.eligibleDepartments ?? [],
    organization_id: input.organizationId ?? null,
    association_name: input.associationName ?? null,
    eligible_branches: input.eligibleBranches ?? [],
    eligibility_mode: input.eligibilityMode,
    eligibility_notes: input.eligibilityNotes ?? null,
    poster_url: input.posterUrl ?? null,
    poster_file_name: input.posterFileName ?? null,
    event_date: input.eventDate,
    start_time: input.startTime,
    end_time: input.endTime,
    venue: input.venue.trim(),
    registration_open_date: input.registrationOpenDate,
    registration_close_date: input.registrationCloseDate,
    max_capacity: Number(input.maxCapacity || 100),
    require_approval: Boolean(input.requireApproval),
    organizer_name: input.organizerName.trim(),
    organizer_email: input.organizerEmail.trim().toLowerCase(),
    primary_organizer_user_id: input.primaryOrganizerUserId ?? actor.id,
    primary_organizer_member_id: input.primaryOrganizerMemberId ?? null,
    primary_organizer_type: input.primaryOrganizerType ?? 'admin',
    contact_info: input.contactInfo.trim(),
    instructions: input.instructions ?? null,
    assigned_admin_ids: assignedIds,
    assigned_admin_names: assignedNames,
    certificate_eligibility_rule: input.certificateEligibilityRule ?? 'present_only',
    default_certificate_template_id: input.defaultCertificateTemplateId ?? null,
    custom_fields: (input.customFields ?? []) as unknown as Json,
    reminder_config: (input.reminderConfig ?? {
      hours24: true,
      hours2: true,
      onRegistrationOpen: true,
    }) as unknown as Json,
    published_at: shouldPublish ? new Date().toISOString().slice(0, 10) : null,
    created_by_id: actor.id,
    created_by_name: actor.name,
  });
  if (error) throw new Error(error.message);

  if (input.coordinators && input.coordinators.length > 0) {
    await supabase.from('event_coordinators').insert(
      input.coordinators.map((c) => ({
        id: c.id || makeUid('ecoord'),
        event_id: eventId,
        user_id: c.userId ?? null,
        member_id: c.memberId ?? null,
        name: c.name.trim(),
        email: c.email.trim().toLowerCase(),
        role_label: c.roleLabel || 'Coordinator',
        organizer_type: c.organizerType || 'admin',
        permissions: c.permissions ?? [],
      })),
    );
  }

  await appendEventActivitySupabase(
    eventId,
    actor,
    shouldPublish ? 'Event Published' : 'Event Draft Created',
    `${actor.name} created event "${input.name.trim()}".`,
  );

  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
    action: shouldPublish ? 'Event Published' : 'Event Created',
    summary: `Created ${status.toLowerCase()} event "${input.name.trim()}"`,
    affectedEntity: input.name.trim(),
  });

  const created = await getEventByIdSupabaseAction(eventId, actor);
  if (!created) throw new Error('Failed to load created event.');
  return created;
}

export async function updateEventInSupabaseAction(
  eventId: string,
  patch: Partial<EventRecord> & { publishNow?: boolean },
  actor: UserAccount,
): Promise<EventRecord> {
  const existing = await getEventByIdSupabaseAction(eventId, actor);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) throw new Error('Permission denied to update event.');

  const supabase = await createSupabaseServerClient();
  const payload: Database['public']['Tables']['events']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) payload.name = patch.name.trim();
  if (patch.description !== undefined) payload.description = patch.description.trim();
  if (patch.category !== undefined) payload.category = patch.category;
  if (patch.eventType !== undefined) payload.event_type = patch.eventType;
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.cancelledReason !== undefined) payload.cancelled_reason = patch.cancelledReason ?? null;
  if (patch.departmentCode !== undefined) payload.department_code = patch.departmentCode ?? null;
  if (patch.eligibleDepartments !== undefined) payload.eligible_departments = patch.eligibleDepartments;
  if (patch.organizationId !== undefined) payload.organization_id = patch.organizationId ?? null;
  if (patch.associationName !== undefined) payload.association_name = patch.associationName ?? null;
  if (patch.eligibleBranches !== undefined) payload.eligible_branches = patch.eligibleBranches;
  if (patch.eligibilityMode !== undefined) payload.eligibility_mode = patch.eligibilityMode;
  if (patch.eligibilityNotes !== undefined) payload.eligibility_notes = patch.eligibilityNotes ?? null;
  if (patch.eventDate !== undefined) payload.event_date = patch.eventDate;
  if (patch.startTime !== undefined) payload.start_time = patch.startTime;
  if (patch.endTime !== undefined) payload.end_time = patch.endTime;
  if (patch.venue !== undefined) payload.venue = patch.venue;
  if (patch.registrationOpenDate !== undefined) payload.registration_open_date = patch.registrationOpenDate;
  if (patch.registrationCloseDate !== undefined) payload.registration_close_date = patch.registrationCloseDate;
  if (patch.maxCapacity !== undefined) payload.max_capacity = Number(patch.maxCapacity);
  if (patch.requireApproval !== undefined) payload.require_approval = Boolean(patch.requireApproval);
  if (patch.organizerName !== undefined) payload.organizer_name = patch.organizerName;
  if (patch.organizerEmail !== undefined) payload.organizer_email = patch.organizerEmail;
  if (patch.primaryOrganizerUserId !== undefined) payload.primary_organizer_user_id = patch.primaryOrganizerUserId ?? null;
  if (patch.primaryOrganizerMemberId !== undefined) payload.primary_organizer_member_id = patch.primaryOrganizerMemberId ?? null;
  if (patch.primaryOrganizerType !== undefined) payload.primary_organizer_type = patch.primaryOrganizerType ?? null;
  if (patch.contactInfo !== undefined) payload.contact_info = patch.contactInfo;
  if (patch.posterUrl !== undefined) payload.poster_url = patch.posterUrl ?? null;
  if (patch.posterFileName !== undefined) payload.poster_file_name = patch.posterFileName ?? null;
  if (patch.instructions !== undefined) payload.instructions = patch.instructions ?? null;
  if (patch.customFields !== undefined) payload.custom_fields = patch.customFields as unknown as Json;
  if (patch.reminderConfig !== undefined) payload.reminder_config = patch.reminderConfig as unknown as Json;
  if (patch.assignedAdminIds !== undefined) {
    payload.assigned_admin_ids = patch.assignedAdminIds;
    if (patch.assignedAdminNames !== undefined) {
      payload.assigned_admin_names = patch.assignedAdminNames;
    } else if (patch.assignedAdminIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, name')
        .in('id', patch.assignedAdminIds);
      const byId = new Map((profs ?? []).map((p) => [p.id, p.name]));
      payload.assigned_admin_names = patch.assignedAdminIds
        .map((id) => byId.get(id))
        .filter((n): n is string => Boolean(n));
    } else {
      payload.assigned_admin_names = [];
    }
  }
  if (patch.certificateEligibilityRule !== undefined) {
    payload.certificate_eligibility_rule = patch.certificateEligibilityRule;
  }
  if (patch.defaultCertificateTemplateId !== undefined) {
    payload.default_certificate_template_id = patch.defaultCertificateTemplateId ?? null;
  }

  const { error } = await supabase.from('events').update(payload).eq('id', eventId);
  if (error) throw new Error(error.message);

  if (patch.coordinators !== undefined) {
    await supabase.from('event_coordinators').delete().eq('event_id', eventId);
    if (patch.coordinators.length > 0) {
      await supabase.from('event_coordinators').insert(
        patch.coordinators.map((c) => ({
          id: c.id || makeUid('ecoord'),
          event_id: eventId,
          user_id: c.userId ?? null,
          member_id: c.memberId ?? null,
          name: c.name,
          email: c.email,
          role_label: c.roleLabel,
          organizer_type: c.organizerType,
          permissions: c.permissions,
        })),
      );
    }
  }

  await appendEventActivitySupabase(eventId, actor, 'Event Updated', `${actor.name} updated event details.`);
  const updated = await getEventByIdSupabaseAction(eventId, actor);
  if (!updated) throw new Error('Event update failed.');
  return updated;
}

export async function listEventRegistrationsSupabaseAction(
  eventId?: string,
  actorUser?: UserAccount | null,
): Promise<EventRegistration[]> {
  if (eventId && actorUser) {
    const rows = await listEventRegistrationsFromSupabase(eventId, actorUser);
    if (actorUser.role === 'student') {
      const emailLower = actorUser.email.trim().toLowerCase();
      return rows.filter((r) => r.studentEmail.trim().toLowerCase() === emailLower);
    }
    return rows;
  }

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('event_registrations_safe')
    .select('*')
    .order('registered_at', { ascending: false });

  if (eventId) {
    query = query.eq('event_id', eventId);
  }
  if (actorUser?.role === 'student') {
    query = query.ilike('student_email', actorUser.email.trim().toLowerCase());
  }

  const { data } = await query;
  return (data ?? [])
    .map((r): EventRegistration => ({
      id: r.id,
      eventId: r.event_id,
      registrationRef: r.registration_ref,
      studentId: r.student_id ?? undefined,
      studentRollNumber: r.student_roll_number,
      studentName: r.student_name,
      studentEmail: r.student_email,
      departmentCode: r.department_code,
      academicYear: r.academic_year,
      phone: r.phone ?? undefined,
      status: r.status as EventRegistrationStatus,
      attendanceStatus: r.attendance_status as EventAttendanceStatus,
      attendanceMarkedAt: r.attendance_marked_at ?? undefined,
      attendanceMarkedByName: r.attendance_marked_by_name ?? undefined,
      qrCheckInToken: r.qr_check_in_token,
      certificateCategory: (r.certificate_category ?? undefined) as CertificateCategory | undefined,
      customAnswers: (r.custom_answers as Record<string, string>) ?? {},
      registeredAt: r.registered_at,
      updatedAt: r.updated_at,
    }))
    .map((reg) => sanitizeEventRegistrationForViewer(reg, actorUser));
}

export async function listEventTasksForUserSupabaseAction(
  user: UserAccount,
  eventId?: string,
): Promise<EventTask[]> {
  const tasks = await listEventTasksFromSupabase(eventId);
  if (user.role === 'super_admin') return tasks;
  if (user.role === 'admin') {
    const visibleIds = new Set((await listEventsFromSupabase(user)).map((e) => e.id));
    return tasks.filter((t) => t.assignedAdminId === user.id || visibleIds.has(t.eventId));
  }
  return [];
}

export async function transitionEventLifecycleInSupabaseAction(
  eventId: string,
  action: 'publish' | 'cancel' | 'archive' | 'complete',
  actor: UserAccount,
  reason?: string,
): Promise<{ event: EventRecord; notifiedCount: number }> {
  const existing = await getEventByIdSupabaseAction(eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canCreateOrPublishEvent(actor, existing.organizationId)) {
    throw new Error('Only Super Admin can change event lifecycle status.');
  }

  const statusMap: Record<typeof action, EventStatus> = {
    publish: 'Published',
    cancel: 'Cancelled',
    archive: 'Archived',
    complete: 'Completed',
  };
  if (action === 'cancel' && !reason?.trim()) {
    throw new Error('A cancellation reason is required.');
  }
  const nextStatus = statusMap[action];
  const stamp = new Date().toISOString();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from('events')
    .update({
      status: nextStatus,
      published_at:
        action === 'publish'
          ? existing.publishedAt ?? stamp.slice(0, 10)
          : existing.publishedAt ?? null,
      cancelled_reason: action === 'cancel' ? reason?.trim() ?? null : existing.cancelledReason ?? null,
      updated_at: stamp,
    })
    .eq('id', eventId);
  if (error) throw new Error(error.message);

  const updated = await getEventByIdSupabaseAction(eventId);
  if (!updated) throw new Error('Event lifecycle update failed.');

  const state = await loadSupabaseBuildXState(actor);
  let notifiedCount = 0;

  if (action === 'publish') {
    const eligibleStudents = state.students.filter((st) => {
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
          text: `Hello ${s.name},\n\nBuildX has published "${updated.name}" (${updated.eventType}).\nDate: ${updated.eventDate} (${updated.startTime} - ${updated.endTime})\nVenue: ${updated.venue}\nRegistration Window: ${updated.registrationOpenDate} to ${updated.registrationCloseDate}\n\nLog in to BuildX Events to reserve your seat.\n\nRegards,\n${state.settings.general.platformName}`,
        })),
        state.settings.email,
      );
    }
  } else if (action === 'cancel') {
    const regs = (await listEventRegistrationsSupabaseAction(eventId, actor)).filter(
      (r) => r.status === 'Confirmed' || r.status === 'Pending Approval',
    );
    notifiedCount = regs.length;
    if (regs.length > 0) {
      await dispatchPersonalizedEmailItems(
        regs.map((r) => ({
          recipientEmail: r.studentEmail,
          recipientName: r.studentName,
          subject: `[Event Cancelled] ${updated.name} (${updated.eventCode})`,
          text: `Hello ${r.studentName},\n\nWe regret to inform you that "${updated.name}" scheduled for ${updated.eventDate} has been cancelled.\nReason: ${reason?.trim()}\n\nReference: ${r.registrationRef}\n\nRegards,\n${state.settings.general.platformName}`,
        })),
        state.settings.email,
      );
    }
  }

  await appendEventActivitySupabase(
    eventId,
    actor,
    `Event ${nextStatus}`,
    `Transitioned ${updated.eventCode} from ${existing.status} to ${nextStatus}${reason?.trim() ? ` (${reason.trim()})` : ''}.`,
  );

  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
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
    },
  });

  return { event: updated, notifiedCount };
}

export async function registerStudentForEventInSupabaseAction(input: {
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
  const event = await getEventByIdSupabaseAction(input.eventId);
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

  const today = new Date().toISOString().slice(0, 10);
  if (
    !input.adminBypassWindow &&
    (today < event.registrationOpenDate || today > event.registrationCloseDate)
  ) {
    throw new Error(`Registration window is ${event.registrationOpenDate} to ${event.registrationCloseDate}.`);
  }

  const email = input.studentEmail.trim().toLowerCase();
  const dept = (input.departmentCode || input.actor.departmentCode || 'CSE').trim();

  const supabase = await createSupabaseServerClient();
  const { data: existingRows } = await supabase
    .from('event_registrations_safe')
    .select('id, student_email, status')
    .eq('event_id', event.id);

  const duplicate = (existingRows ?? []).find(
    (r) => r.student_email.trim().toLowerCase() === email && r.status !== 'Cancelled',
  );
  if (duplicate) {
    throw new Error('A registration already exists for this student email.');
  }

  const activeCount = (existingRows ?? []).filter(
    (r) => r.status === 'Confirmed' || r.status === 'Pending Approval',
  ).length;
  if (activeCount >= event.maxCapacity) {
    throw new Error('Event registration capacity is full.');
  }

  const { data: regRef } = await supabase.rpc('allocate_next_code', { p_prefix: 'BX-REG', p_pad: 6 });
  const regId = makeUid('reg');
  const status: EventRegistrationStatus = event.requireApproval ? 'Pending Approval' : 'Confirmed';
  const qrToken = crypto.randomBytes(12).toString('hex');

  const { data: row, error } = await supabase
    .from('event_registrations')
    .insert({
      id: regId,
      event_id: event.id,
      registration_ref: regRef || `BX-REG-${Date.now().toString().slice(-6)}`,
      student_id: input.studentId ?? input.actor.id,
      profile_id: input.actor.id,
      student_roll_number: (input.studentRollNumber || input.actor.studentId || 'UNKNOWN').trim().toUpperCase(),
      student_name: (input.studentName || input.actor.name).trim(),
      student_email: email,
      department_code: dept,
      academic_year: Number(input.academicYear || 1),
      phone: input.phone ?? null,
      status,
      attendance_status: 'Unmarked',
      qr_check_in_token: qrToken,
      custom_answers: (input.customAnswers ?? {}) as unknown as Json,
    })
    .select('*')
    .single();
  if (error || !row) throw new Error(error?.message || 'Registration failed.');

  await appendEventActivitySupabase(
    event.id,
    input.actor,
    'Student Registered',
    `${row.student_name} (${row.registration_ref}) registered (${status}).`,
  );

  return sanitizeEventRegistrationForViewer(
    {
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
      status: row.status as EventRegistrationStatus,
      attendanceStatus: 'Unmarked',
      qrCheckInToken: row.qr_check_in_token,
      customAnswers: (row.custom_answers as Record<string, string>) ?? {},
      registeredAt: row.registered_at,
      updatedAt: row.updated_at,
    },
    input.actor,
  );
}

export async function updateRegistrationStatusInSupabaseAction(
  eventId: string,
  registrationId: string,
  status: EventRegistrationStatus,
  actor: UserAccount,
  certificateCategory?: CertificateCategory,
): Promise<EventRegistration> {
  const event = await getEventByIdSupabaseAction(eventId);
  if (!event) throw new Error('Event not found.');

  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('event_registrations_safe')
    .select('*')
    .eq('id', registrationId)
    .eq('event_id', eventId)
    .maybeSingle();
  if (!existing) throw new Error('Registration record not found.');

  const isOwnCancel =
    actor.role === 'student' &&
    status === 'Cancelled' &&
    existing.student_email.trim().toLowerCase() === actor.email.trim().toLowerCase();

  if (!isOwnCancel && !canManageEventRegistrationsAndAttendance(actor, event)) {
    throw new Error('Permission denied to modify this registration.');
  }

  const payload: Database['public']['Tables']['event_registrations']['Update'] = {
    status,
    updated_at: new Date().toISOString(),
  };
  if (certificateCategory !== undefined) {
    payload.certificate_category = certificateCategory;
  }

  const { data: row, error } = await supabase
    .from('event_registrations')
    .update(payload)
    .eq('id', registrationId)
    .eq('event_id', eventId)
    .select('*')
    .single();
  if (error || !row) throw new Error(error?.message || 'Registration update failed.');

  await appendEventActivitySupabase(
    eventId,
    actor,
    'Registration Updated',
    `${row.registration_ref} (${row.student_name}) changed from ${existing.status} to ${status}.`,
  );

  return sanitizeEventRegistrationForViewer(
    {
      id: row.id,
      eventId: row.event_id,
      registrationRef: row.registration_ref,
      studentId: row.student_id ?? undefined,
      studentRollNumber: row.student_roll_number,
      studentName: row.student_name,
      studentEmail: row.student_email,
      departmentCode: row.department_code,
      academicYear: row.academic_year,
      status: row.status as EventRegistrationStatus,
      attendanceStatus: row.attendance_status as EventAttendanceStatus,
      attendanceMarkedAt: row.attendance_marked_at ?? undefined,
      attendanceMarkedByName: row.attendance_marked_by_name ?? undefined,
      qrCheckInToken: row.qr_check_in_token,
      certificateCategory: (row.certificate_category ?? undefined) as CertificateCategory | undefined,
      customAnswers: (row.custom_answers as Record<string, string>) ?? {},
      registeredAt: row.registered_at,
      updatedAt: row.updated_at,
    },
    actor,
  );
}

export async function markAttendanceBulkInSupabaseAction(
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
  const event = await getEventByIdSupabaseAction(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEventRegistrationsAndAttendance(actor, event)) {
    throw new Error('Permission denied to update attendance for this event.');
  }

  const supabase = await createSupabaseServerClient();
  const stamp = new Date().toISOString();
  let updatedCount = 0;

  if (input.qrToken?.trim()) {
    const token = input.qrToken.trim().toUpperCase();
    const { data: target } = await supabase
      .from('event_registrations_safe')
      .select('id, status')
      .eq('event_id', eventId)
      .ilike('qr_check_in_token', token)
      .maybeSingle();

    if (!target) {
      throw new Error(`QR check-in token "${token}" does not match any registration in this event.`);
    }
    if (target.status !== 'Confirmed') {
      throw new Error(`Registration is currently "${target.status}" and cannot be checked in.`);
    }
    const { error } = await supabase
      .from('event_registrations')
      .update({
        attendance_status: 'Present',
        attendance_marked_at: stamp,
        attendance_marked_by_name: actor.name,
        updated_at: stamp,
      })
      .eq('id', target.id);
    if (error) throw new Error(error.message);
    updatedCount += 1;
  }

  for (const item of input.updates ?? []) {
    const payload: Database['public']['Tables']['event_registrations']['Update'] = {
      attendance_status: item.attendanceStatus,
      attendance_marked_at: item.attendanceStatus === 'Unmarked' ? null : stamp,
      attendance_marked_by_name: item.attendanceStatus === 'Unmarked' ? null : actor.name,
      updated_at: stamp,
    };
    if (item.certificateCategory !== undefined) {
      payload.certificate_category = item.certificateCategory;
    }
    const { data: updatedRows, error } = await supabase
      .from('event_registrations')
      .update(payload)
      .eq('id', item.registrationId)
      .eq('event_id', eventId)
      .select('id');
    if (error) throw new Error(error.message);
    if ((updatedRows ?? []).length > 0) updatedCount += 1;
  }

  await appendEventActivitySupabase(
    eventId,
    actor,
    'Attendance Updated',
    `Marked attendance for ${updatedCount} registration(s)${input.qrToken ? ` via QR (${input.qrToken})` : ''}.`,
  );

  return {
    updatedCount,
    registrations: await listEventRegistrationsSupabaseAction(eventId, actor),
  };
}

export async function createEventTaskInSupabaseAction(
  eventId: string,
  input: {
    title: string;
    description: string;
    assignedAdminId?: string;
    assignedAdminName?: string;
    assignedAdminEmail?: string;
    priority: EventTaskPriority;
    startDate: string;
    dueDate: string;
  },
  actor: UserAccount,
): Promise<EventTask> {
  const event = await getEventByIdSupabaseAction(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEventTasks(actor, event)) {
    throw new Error('Only authorized administrators can assign event tasks.');
  }
  if (!input.title.trim()) throw new Error('Task title is required.');
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) {
    throw new Error('Due date cannot be earlier than start date.');
  }

  const supabase = await createSupabaseServerClient();
  const assigneeId = input.assignedAdminId?.trim() || undefined;
  let assigneeName = input.assignedAdminName ?? null;
  let assigneeEmail = input.assignedAdminEmail ?? null;
  if (assigneeId && (!assigneeName || !assigneeEmail)) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('name, email')
      .eq('id', assigneeId)
      .maybeSingle();
    assigneeName = prof?.name ?? assigneeName;
    assigneeEmail = prof?.email ?? assigneeEmail;
  }

  const taskId = makeUid('etsk');
  const status: EventTaskStatus = assigneeId ? 'Assigned' : 'Pending';
  const today = new Date().toISOString().slice(0, 10);

  const { data: row, error } = await supabase
    .from('event_tasks')
    .insert({
      id: taskId,
      event_id: eventId,
      title: input.title.trim(),
      description: input.description.trim() || input.title.trim(),
      assigned_admin_id: assigneeId ?? null,
      assigned_admin_name: assigneeId ? assigneeName : null,
      assigned_admin_email: assigneeId ? assigneeEmail : null,
      priority: input.priority,
      start_date: input.startDate || today,
      due_date: input.dueDate || event.eventDate,
      status,
      created_by_id: actor.id,
      created_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !row) throw new Error(error?.message || 'Task creation failed.');

  await supabase.from('event_task_activities').insert({
    id: makeUid('eta'),
    task_id: taskId,
    event_id: eventId,
    actor_name: actor.name,
    actor_role: roleIdToAuditRole(actor.role),
    action: assigneeId ? 'Task Assigned' : 'Task Created',
    new_value: assigneeName ?? status,
    note: input.title.trim(),
  });

  await appendEventActivitySupabase(
    eventId,
    actor,
    'Task Created',
    `Task "${input.title.trim()}"${assigneeName ? ` assigned to ${assigneeName}` : ''} (due ${input.dueDate || event.eventDate}).`,
  );

  return {
    id: row.id,
    eventId: row.event_id,
    eventName: event.name,
    title: row.title,
    description: row.description,
    assignedAdminId: row.assigned_admin_id ?? undefined,
    assignedAdminName: row.assigned_admin_name ?? undefined,
    assignedAdminEmail: row.assigned_admin_email ?? undefined,
    priority: row.priority as EventTaskPriority,
    startDate: row.start_date,
    dueDate: row.due_date,
    status,
    createdById: row.created_by_id ?? undefined,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function updateEventTaskInSupabaseAction(
  eventId: string,
  taskId: string,
  patch: {
    status?: EventTaskStatus;
    assignedAdminId?: string;
    assignedAdminName?: string;
    assignedAdminEmail?: string;
    priority?: EventTaskPriority;
    dueDate?: string;
    completionNotes?: string;
  },
  actor: UserAccount,
): Promise<EventTask> {
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from('event_tasks')
    .select('*')
    .eq('id', taskId)
    .eq('event_id', eventId)
    .maybeSingle();
  if (!existing) throw new Error('Event task not found.');

  const event = await getEventByIdSupabaseAction(eventId);
  if (!event) throw new Error('Parent event not found.');

  const taskObj: EventTask = {
    id: existing.id,
    eventId: existing.event_id,
    title: existing.title,
    description: existing.description,
    assignedAdminId: existing.assigned_admin_id ?? undefined,
    priority: existing.priority as EventTaskPriority,
    startDate: existing.start_date,
    dueDate: existing.due_date,
    status: existing.status as EventTaskStatus,
    createdByName: existing.created_by_name,
    createdAt: existing.created_at,
    updatedAt: existing.updated_at,
  };

  if (!canUpdateEventTask(actor, taskObj, event)) {
    throw new Error('Permission denied to update this event task.');
  }
  if (patch.assignedAdminId !== undefined && !canManageEventTasks(actor, event)) {
    throw new Error('Only Super Admin or event leads can reassign tasks.');
  }

  const updatePayload: Database['public']['Tables']['event_tasks']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.priority !== undefined) updatePayload.priority = patch.priority;
  if (patch.assignedAdminId !== undefined) {
    let nextName = patch.assignedAdminName ?? null;
    let nextEmail = patch.assignedAdminEmail ?? null;
    if (patch.assignedAdminId && (!nextName || !nextEmail)) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('name, email')
        .eq('id', patch.assignedAdminId)
        .maybeSingle();
      nextName = prof?.name ?? nextName;
      nextEmail = prof?.email ?? nextEmail;
    }
    updatePayload.assigned_admin_id = patch.assignedAdminId || null;
    updatePayload.assigned_admin_name = patch.assignedAdminId ? nextName : null;
    updatePayload.assigned_admin_email = patch.assignedAdminId ? nextEmail : null;
  }
  if (patch.completionNotes !== undefined) updatePayload.completion_notes = patch.completionNotes;
  if (patch.dueDate !== undefined) updatePayload.due_date = patch.dueDate;

  const { data: updated, error } = await supabase
    .from('event_tasks')
    .update(updatePayload)
    .eq('id', taskId)
    .select('*')
    .single();
  if (error || !updated) throw new Error(error?.message || 'Failed to update task.');

  await supabase.from('event_task_activities').insert({
    id: makeUid('eta'),
    task_id: taskId,
    event_id: existing.event_id,
    actor_name: actor.name,
    actor_role: roleIdToAuditRole(actor.role),
    action: patch.assignedAdminId !== undefined ? 'Task Reassigned' : 'Task Updated',
    previous_value: existing.status,
    new_value: updated.status,
    note: patch.completionNotes ?? null,
  });

  await appendEventActivitySupabase(
    eventId,
    actor,
    'Task Updated',
    `Task "${updated.title}" status updated to ${updated.status}${updated.assigned_admin_name ? ` (${updated.assigned_admin_name})` : ''}.`,
  );

  return {
    id: updated.id,
    eventId: updated.event_id,
    eventName: event.name,
    title: updated.title,
    description: updated.description,
    assignedAdminId: updated.assigned_admin_id ?? undefined,
    assignedAdminName: updated.assigned_admin_name ?? undefined,
    assignedAdminEmail: updated.assigned_admin_email ?? undefined,
    priority: updated.priority as EventTaskPriority,
    startDate: updated.start_date,
    dueDate: updated.due_date,
    status: updated.status as EventTaskStatus,
    completionNotes: updated.completion_notes ?? undefined,
    createdById: updated.created_by_id ?? undefined,
    createdByName: updated.created_by_name,
    createdAt: updated.created_at,
    updatedAt: updated.updated_at,
  };
}

export async function dispatchEventNotificationsAndRemindersInSupabaseAction(
  eventId: string,
  input: {
    kind: 'reminder_24h' | 'reminder_2h' | 'announcement' | 'custom_update';
    customSubject?: string;
    customMessage?: string;
  },
  actor: UserAccount,
): Promise<{ recipientCount: number; deliveryNote: string }> {
  const event = await getEventByIdSupabaseAction(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canManageEvent(actor, event) && !hasEventPermission(actor, event, 'send_emails')) {
    throw new Error('Permission denied to dispatch notifications for this event.');
  }

  const state = await loadSupabaseBuildXState(actor);
  const regs = (await listEventRegistrationsSupabaseAction(eventId, actor)).filter(
    (r) => r.status === 'Confirmed' || r.status === 'Pending Approval',
  );

  const recipients =
    input.kind === 'announcement'
      ? state.students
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

  const relay = await dispatchPersonalizedEmailItems(
    recipients.map((rec) => ({
      recipientName: rec.name,
      recipientEmail: rec.email,
      subject,
      text: `Hello ${rec.name},\n\n${body}\n\nReference: ${rec.ref}\n\nRegards,\n${state.settings.general.platformName}`,
    })),
    fullEmailConfig(state.settings.email),
  );

  const supabase = await createSupabaseServerClient();
  const stamp = new Date().toISOString();
  const nextReminder: EventReminderConfig = {
    ...event.reminderConfig,
    lastReminderSentAt: stamp,
  };
  await supabase
    .from('events')
    .update({ reminder_config: nextReminder as unknown as Json, updated_at: stamp })
    .eq('id', eventId);

  await appendEventActivitySupabase(
    eventId,
    actor,
    'Notification Dispatched',
    `Sent ${input.kind} notice to ${recipients.length} recipient(s). ${relay.note}`,
  );

  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
    action: 'Email Sent',
    summary: `Sent ${input.kind} notifications for ${event.eventCode} to ${recipients.length} recipient(s)`,
    affectedEntity: event.eventCode,
  });

  return {
    recipientCount: recipients.length,
    deliveryNote: relay.note,
  };
}

function fullEmailConfig(cfg: { smtpHost: string; port: number; senderName: string; senderEmail: string }) {
  return cfg;
}

export async function getEventDetailBundleSupabaseAction(
  eventId: string,
  user: UserAccount,
): Promise<{
  event: EventRecord;
  registrations: EventRegistration[];
  tasks: EventTask[];
  taskActivities: EventTaskActivity[];
  activities: EventActivityLog[];
} | null> {
  const event = await getEventByIdSupabaseAction(eventId);
  if (!event || !canViewEvent(user, event)) return null;

  const supabase = await createSupabaseServerClient();
  const [registrations, tasks, taskActRes, activities] = await Promise.all([
    listEventRegistrationsSupabaseAction(eventId, user),
    listEventTasksForUserSupabaseAction(user, eventId),
    user.role === 'student'
      ? Promise.resolve({ data: [] as Array<Record<string, unknown>> })
      : supabase
          .from('event_task_activities')
          .select('*')
          .eq('event_id', eventId)
          .order('created_at', { ascending: false })
          .limit(60),
    user.role === 'student' ? Promise.resolve([]) : listEventActivitiesFromSupabase(eventId),
  ]);

  const taskActivities: EventTaskActivity[] = (taskActRes.data ?? []).map((r) => ({
    id: String(r.id),
    taskId: String(r.task_id),
    eventId: String(r.event_id),
    actorName: String(r.actor_name),
    actorRole: r.actor_role as EventTaskActivity['actorRole'],
    action: String(r.action),
    previousValue: r.previous_value ? String(r.previous_value) : undefined,
    newValue: r.new_value ? String(r.new_value) : undefined,
    note: r.note ? String(r.note) : undefined,
    createdAt: String(r.created_at),
  }));

  return {
    event,
    registrations,
    tasks,
    taskActivities,
    activities,
  };
}
