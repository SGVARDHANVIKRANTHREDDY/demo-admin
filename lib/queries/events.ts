import 'server-only';

import { canViewEvent } from '@/lib/permissions';
import { sanitizeEventRegistrationForViewer } from '@/lib/privacy';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  EventActivityLog,
  EventCoordinatorAssignment,
  EventManagerPermission,
  EventOrganizerType,
  EventRecord,
  EventRegistration,
  EventTask,
  UserAccount,
} from '@/types/buildx';

export async function listEventsFromSupabase(user: UserAccount): Promise<EventRecord[]> {
  const supabase = await createSupabaseServerClient();

  const [eventsRes, regsRes, certsRes, orgsRes, coordsRes] = await Promise.all([
    supabase.from('events').select('*').order('event_date', { ascending: false }),
    supabase.from('event_registrations_safe').select('event_id, status, attendance_status'),
    supabase.from('certificates').select('event_id, validity_status').eq('validity_status', 'Valid'),
    supabase.from('organizations_safe').select('id, name'),
    supabase.from('event_coordinators').select('*').order('created_at'),
  ]);

  const regAgg = new Map<string, { regCount: number; presentCount: number }>();
  for (const r of regsRes.data ?? []) {
    const cur = regAgg.get(r.event_id) ?? { regCount: 0, presentCount: 0 };
    if (r.status === 'Confirmed' || r.status === 'Pending Approval') cur.regCount += 1;
    if (r.attendance_status === 'Present') cur.presentCount += 1;
    regAgg.set(r.event_id, cur);
  }

  const certAgg = new Map<string, number>();
  for (const c of certsRes.data ?? []) {
    if (c.event_id) certAgg.set(c.event_id, (certAgg.get(c.event_id) ?? 0) + 1);
  }

  const orgNames = new Map<string, string>();
  for (const o of orgsRes.data ?? []) orgNames.set(o.id, o.name);

  const coordMap = new Map<string, EventCoordinatorAssignment[]>();
  for (const c of coordsRes.data ?? []) {
    const arr = coordMap.get(c.event_id) ?? [];
    arr.push({
      id: c.id,
      userId: c.user_id ?? undefined,
      memberId: c.member_id ?? undefined,
      name: c.name,
      email: c.email,
      roleLabel: c.role_label,
      organizerType: c.organizer_type as EventOrganizerType,
      permissions: c.permissions as EventManagerPermission[],
    });
    coordMap.set(c.event_id, arr);
  }

  return (eventsRes.data ?? [])
    .map((row): EventRecord => {
      const counts = regAgg.get(row.id) ?? { regCount: 0, presentCount: 0 };
      const orgName = row.organization_id ? orgNames.get(row.organization_id) : undefined;
      return {
        id: row.id,
        eventCode: row.event_code,
        name: row.name,
        description: row.description,
        category: row.category as EventRecord['category'],
        eventType: row.event_type as EventRecord['eventType'],
        status: row.status as EventRecord['status'],
        departmentCode: row.department_code ?? undefined,
        eligibleDepartments: row.eligible_departments ?? [],
        organizationId: row.organization_id ?? undefined,
        organizationName: orgName,
        associationName: row.association_name ?? orgName ?? undefined,
        eligibleBranches: row.eligible_branches ?? [],
        eligibilityMode: row.eligibility_mode as EventRecord['eligibilityMode'],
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
        requireApproval: row.require_approval,
        organizerName: row.organizer_name,
        organizerEmail: row.organizer_email,
        primaryOrganizerUserId: row.primary_organizer_user_id ?? undefined,
        primaryOrganizerMemberId: row.primary_organizer_member_id ?? undefined,
        primaryOrganizerType: (row.primary_organizer_type ?? undefined) as EventOrganizerType | undefined,
        coordinators: coordMap.get(row.id) ?? [],
        contactInfo: row.contact_info,
        instructions: row.instructions ?? undefined,
        assignedAdminIds: row.assigned_admin_ids ?? [],
        assignedAdminNames: row.assigned_admin_names ?? [],
        certificateEligibilityRule: row.certificate_eligibility_rule as EventRecord['certificateEligibilityRule'],
        defaultCertificateTemplateId: row.default_certificate_template_id ?? undefined,
        customFields: Array.isArray(row.custom_fields) ? (row.custom_fields as unknown as EventRecord['customFields']) : [],
        reminderConfig: (row.reminder_config as unknown as EventRecord['reminderConfig']) ?? {
          hours24: true,
          hours2: true,
          onRegistrationOpen: true,
        },
        publishedAt: row.published_at ?? undefined,
        cancelledReason: row.cancelled_reason ?? undefined,
        createdById: row.created_by_id ?? undefined,
        createdByName: row.created_by_name,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        registrationCount: counts.regCount,
        presentCount: counts.presentCount,
        certificatesIssuedCount: certAgg.get(row.id) ?? 0,
      };
    })
    .filter((event) => canViewEvent(user, event));
}

export async function listEventRegistrationsFromSupabase(
  eventId: string,
  viewer: UserAccount,
): Promise<EventRegistration[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('event_registrations_safe')
    .select('*')
    .eq('event_id', eventId)
    .order('registered_at', { ascending: false });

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
      status: r.status as EventRegistration['status'],
      attendanceStatus: r.attendance_status as EventRegistration['attendanceStatus'],
      attendanceMarkedAt: r.attendance_marked_at ?? undefined,
      attendanceMarkedByName: r.attendance_marked_by_name ?? undefined,
      qrCheckInToken: r.qr_check_in_token,
      certificateCategory: (r.certificate_category ?? undefined) as EventRegistration['certificateCategory'],
      customAnswers: (r.custom_answers as Record<string, string>) ?? {},
      registeredAt: r.registered_at,
      updatedAt: r.updated_at,
    }))
    .map((reg) => sanitizeEventRegistrationForViewer(reg, viewer));
}

export async function listEventTasksFromSupabase(
  eventId?: string,
): Promise<EventTask[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase.from('event_tasks').select('*, events(name)').order('due_date');
  if (eventId) {
    query = query.eq('event_id', eventId);
  }
  const { data } = await query;
  return (data ?? []).map((t) => ({
    id: t.id,
    eventId: t.event_id,
    eventName: (t as unknown as { events?: { name?: string } }).events?.name,
    title: t.title,
    description: t.description,
    assignedAdminId: t.assigned_admin_id ?? undefined,
    assignedAdminName: t.assigned_admin_name ?? undefined,
    assignedAdminEmail: t.assigned_admin_email ?? undefined,
    priority: t.priority as EventTask['priority'],
    startDate: t.start_date,
    dueDate: t.due_date,
    status: t.status as EventTask['status'],
    completionNotes: t.completion_notes ?? undefined,
    createdById: t.created_by_id ?? undefined,
    createdByName: t.created_by_name,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  }));
}

export async function listEventActivitiesFromSupabase(
  eventId: string,
): Promise<EventActivityLog[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('event_activities')
    .select('*')
    .eq('event_id', eventId)
    .order('created_at', { ascending: false })
    .limit(50);

  return (data ?? []).map((a) => ({
    id: a.id,
    eventId: a.event_id,
    actorName: a.actor_name,
    actorRole: a.actor_role as EventActivityLog['actorRole'],
    action: a.action,
    summary: a.summary,
    createdAt: a.created_at,
  }));
}
