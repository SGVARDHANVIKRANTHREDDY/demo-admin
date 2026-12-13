import 'server-only';

import crypto from 'node:crypto';
import {
  buildMailSnippet,
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  getProjectAssociatedRecipients,
} from '@/lib/analytics';
import { loadAttachmentPayloadsForRelay } from '@/lib/email-attachments';
import { dispatchEmailsThroughRelay } from '@/lib/email-transport';
import { roleIdToAuditRole } from '@/lib/permissions';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import {
  findSupabaseAuthUserByEmail,
  isVerifiedAuthEmail,
  requestSupabasePasswordResetEmail,
  resolveSupabaseSession,
} from '@/lib/supabase/auth';
import type {
  AccountStatus,
  AuditActionType,
  AuditActorRole,
  AuditLogScope,
  BuildXState,
  Department,
  EmailAttachmentMeta,
  EmailTemplate,
  EmailTemplateCategory,
  MailMessage,
  MailRecipientRef,
  PlatformSettings,
  Principal,
  ProjectDocument,
  ProjectStatus,
  ProjectSubmission,
  Student,
  TicketRecord,
  UserAccount,
} from '@/types/buildx';
import type { Database, Json } from '@/types/database';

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

async function resolveActor(): Promise<{
  user: UserAccount | null;
  actor: string;
  actorRole: AuditActorRole;
  scope: AuditLogScope;
}> {
  const session = await resolveSupabaseSession();
  const user = session.user;
  if (!user) {
    return { user: null, actor: 'System Admin', actorRole: 'Super Admin', scope: 'admin' };
  }
  const actorRole = roleIdToAuditRole(user.role);
  const scope: AuditLogScope =
    user.role === 'student'
      ? 'student'
      : user.role === 'principal' || user.role === 'hod'
        ? 'principal_hod'
        : 'admin';
  return { user, actor: user.name, actorRole, scope };
}

async function insertAuditAndActivity(input: {
  actor: string;
  actorRole: AuditActorRole;
  scope: AuditLogScope;
  action: AuditActionType;
  summary: string;
  activityAction?: string;
  activityTarget?: string;
  projectId?: string;
  projectCode?: string;
  projectTitle?: string;
  departmentCode?: string;
  previousStatus?: ProjectStatus;
  newStatus?: ProjectStatus;
  reasonOrNote?: string;
  affectedEntity?: string;
  recipientsNotified?: number;
  notification?: { title: string; description: string; targetRoute: string };
}): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const stamp = nowStamp();
  const ops: PromiseLike<unknown>[] = [
    supabase.from('audit_logs').insert({
      id: makeUid('aud'),
      timestamp: stamp,
      scope: input.scope,
      actor: input.actor,
      actor_role: input.actorRole,
      action: input.action,
      summary: input.summary,
      project_id: input.projectId ?? null,
      project_code: input.projectCode ?? null,
      project_title: input.projectTitle ?? null,
      department_code: input.departmentCode ?? null,
      previous_status: input.previousStatus ?? null,
      new_status: input.newStatus ?? null,
      reason_or_note: input.reasonOrNote ?? null,
      affected_entity: input.affectedEntity ?? null,
      recipients_notified: input.recipientsNotified ?? null,
    }),
  ];

  if (input.activityAction && input.activityTarget) {
    ops.push(
      supabase.from('activity_items').insert({
        id: makeUid('act'),
        actor: input.actor,
        action: input.activityAction,
        target: input.activityTarget,
        time_label: 'Just now',
      }),
    );
  }

  if (input.notification) {
    ops.push(
      supabase.from('notifications').insert({
        id: makeUid('not'),
        title: input.notification.title,
        description: input.notification.description,
        time_label: 'Just now',
        read: false,
        target_route: input.notification.targetRoute,
      }),
    );
  }

  await Promise.all(ops);
}

export async function createStudentInSupabaseAction(
  input: Omit<Student, 'id' | 'joinedDate' | 'projectsCount'>,
): Promise<{ state: BuildXState; student: Student }> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const today = new Date().toISOString().slice(0, 10);
  const newStudent: Student = {
    ...input,
    id: makeUid('stu'),
    studentId: input.studentId.trim().toUpperCase(),
    email: input.email.trim().toLowerCase(),
    joinedDate: today,
    projectsCount: 0,
  };

  const { error } = await supabase.from('students').insert({
    id: newStudent.id,
    name: newStudent.name.trim(),
    email: newStudent.email,
    student_id: newStudent.studentId,
    department_code: newStudent.departmentCode,
    academic_year: newStudent.year,
    status: newStudent.status,
    joined_date: newStudent.joinedDate,
    projects_count: 0,
    phone: newStudent.phone ?? null,
    gpa: newStudent.gpa ?? null,
  });
  if (error) throw new Error(error.message);

  // Provision / link corresponding student profile cleanly without downgrading existing staff
  try {
    const admin = createSupabaseAdminClient();
    const { data: existingProf } = await admin
      .from('profiles')
      .select('id, role, auth_user_id, has_password')
      .eq('email_lower', newStudent.email)
      .maybeSingle();

    if (!existingProf) {
      const authUser = await findSupabaseAuthUserByEmail(newStudent.email);
      const profileId = `usr-stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      await admin.from('profiles').insert({
        id: profileId,
        auth_user_id: authUser && isVerifiedAuthEmail(authUser) ? authUser.id : null,
        name: newStudent.name.trim(),
        email: newStudent.email,
        role: 'student',
        title: `Student · ${newStudent.departmentCode}`,
        department_code: newStudent.departmentCode,
        student_id: newStudent.studentId,
        phone: newStudent.phone ?? null,
        active: newStudent.status === 'Active',
        has_password: false,
      });
      await supabase
        .from('students')
        .update({ profile_id: profileId })
        .eq('id', newStudent.id);
    } else {
      await supabase
        .from('students')
        .update({ profile_id: existingProf.id })
        .eq('id', newStudent.id);
    }
  } catch {
    // Non-fatal if service role key is absent in local unit checks
  }

  // Sync department student_count cleanly
  const { data: deptRow } = await supabase
    .from('departments')
    .select('student_count')
    .eq('code', newStudent.departmentCode)
    .maybeSingle();
  if (deptRow) {
    await supabase
      .from('departments')
      .update({ student_count: (deptRow.student_count ?? 0) + 1 })
      .eq('code', newStudent.departmentCode);
  }

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: `Created student account for ${newStudent.name} (${newStudent.studentId})`,
    activityAction: 'added student',
    activityTarget: newStudent.name,
    departmentCode: newStudent.departmentCode,
    affectedEntity: `${newStudent.name} (${newStudent.studentId})`,
  });

  const state = await loadSupabaseBuildXState(actorCtx.user);
  return { state, student: newStudent };
}

export async function updateStudentInSupabaseAction(
  id: string,
  patch: Partial<Student>,
): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: target } = await supabase
    .from('students')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!target) return null;

  const updatePayload: Database['public']['Tables']['students']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) updatePayload.name = patch.name.trim();
  if (patch.email !== undefined) updatePayload.email = patch.email.trim().toLowerCase();
  if (patch.studentId !== undefined) updatePayload.student_id = patch.studentId.trim().toUpperCase();
  if (patch.departmentCode !== undefined) updatePayload.department_code = patch.departmentCode;
  if (patch.year !== undefined) updatePayload.academic_year = patch.year;
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.phone !== undefined) updatePayload.phone = patch.phone ?? null;
  if (patch.gpa !== undefined) updatePayload.gpa = patch.gpa ?? null;

  const { error } = await supabase.from('students').update(updatePayload).eq('id', id);
  if (error) throw new Error(error.message);

  if (patch.status !== undefined) {
    try {
      const admin = createSupabaseAdminClient();
      const { data: prof } = await admin
        .from('profiles')
        .select('id, role, auth_user_id')
        .eq('email_lower', (patch.email ?? target.email).trim().toLowerCase())
        .maybeSingle();
      if (prof && prof.role === 'student') {
        const nextActive = patch.status === 'Active';
        await admin
          .from('profiles')
          .update({ active: nextActive, updated_at: new Date().toISOString() })
          .eq('id', prof.id);
        if (prof.auth_user_id) {
          await admin.auth.admin
            .updateUserById(prof.auth_user_id, {
              ban_duration: nextActive ? 'none' : '876000h',
            })
            .catch(() => undefined);
        }
      }
    } catch {
      // Non-fatal in client-only environments
    }
  }

  const statusOnly =
    patch.status && Object.keys(patch).length === 1 && patch.status !== target.status;

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: statusOnly
      ? `Changed student account ${target.name} (${target.student_id}) status to ${patch.status}`
      : `Updated student profile for ${target.name} (${target.student_id})`,
    activityAction: statusOnly ? `marked ${patch.status!.toLowerCase()}` : 'updated profile for',
    activityTarget: target.name,
    departmentCode: patch.departmentCode ?? target.department_code,
    affectedEntity: `${target.name} (${target.student_id})`,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function bulkMutateStudentsInSupabaseAction(
  ids: string[],
  operation: { type: 'status'; status: AccountStatus } | { type: 'delete' },
): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();

  if (operation.type === 'status') {
    const { error } = await supabase
      .from('students')
      .update({ status: operation.status, updated_at: new Date().toISOString() })
      .in('id', ids);
    if (error) throw new Error(error.message);

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Updated ${ids.length} student account(s) status to ${operation.status}`,
      activityAction: `set ${ids.length} student(s) to ${operation.status}`,
      activityTarget: 'Bulk action',
      affectedEntity: `${ids.length} Student Accounts`,
    });
  } else {
    const { data: toDelete } = await supabase
      .from('students')
      .select('id, department_code')
      .in('id', ids);

    const { error } = await supabase.from('students').delete().in('id', ids);
    if (error) throw new Error(error.message);

    const removedByDept = new Map<string, number>();
    for (const s of toDelete ?? []) {
      removedByDept.set(s.department_code, (removedByDept.get(s.department_code) ?? 0) + 1);
    }
    for (const [deptCode, count] of removedByDept.entries()) {
      const { data: dept } = await supabase
        .from('departments')
        .select('student_count')
        .eq('code', deptCode)
        .maybeSingle();
      if (dept) {
        await supabase
          .from('departments')
          .update({ student_count: Math.max(0, (dept.student_count ?? 0) - count) })
          .eq('code', deptCode);
      }
    }

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Removed ${ids.length} student account(s) from directory`,
      activityAction: 'removed',
      activityTarget: `${ids.length} student record(s)`,
      affectedEntity: `${ids.length} Student Accounts`,
    });
  }

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function createDepartmentInSupabaseAction(
  input: Omit<Department, 'id'>,
): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const code = input.code.trim().toUpperCase();
  const { error } = await supabase.from('departments').insert({
    id: makeUid('dep'),
    code,
    name: input.name.trim(),
    hod_name: input.hodName ?? '',
    hod_email: input.hodEmail ?? '',
    student_count: input.studentCount ?? 0,
    project_count: input.projectCount ?? 0,
    active: input.status === 'Active',
  });
  if (error) throw new Error(error.message);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: `Created department ${input.name} (${code})`,
    activityAction: 'created department',
    activityTarget: input.name,
    departmentCode: code,
    affectedEntity: input.name,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function updateDepartmentInSupabaseAction(
  id: string,
  input:
    | { mode: 'assign_hod'; hodName: string; hodEmail: string }
    | { mode: 'toggle_status' }
    | { mode: 'patch'; patch: Partial<Department> },
): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: dept } = await supabase
    .from('departments')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!dept) return null;

  if (input.mode === 'assign_hod') {
    const { error } = await supabase
      .from('departments')
      .update({
        hod_name: input.hodName.trim(),
        hod_email: input.hodEmail.trim().toLowerCase(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) throw new Error(error.message);

    try {
      const admin = createSupabaseAdminClient();
      const hodEmailLower = input.hodEmail.trim().toLowerCase();
      const { data: existingProf } = await admin
        .from('profiles')
        .select('id, role, auth_user_id')
        .eq('email_lower', hodEmailLower)
        .maybeSingle();
      if (existingProf) {
        const nextRole = ['super_admin', 'admin', 'principal'].includes(existingProf.role)
          ? existingProf.role
          : 'hod';
        await admin
          .from('profiles')
          .update({
            name: input.hodName.trim(),
            role: nextRole,
            department_code: dept.code,
            active: true,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingProf.id);
      } else {
        const authUser = await findSupabaseAuthUserByEmail(hodEmailLower);
        await admin.from('profiles').insert({
          id: `usr-hod-${dept.code.toLowerCase()}-${crypto.randomBytes(2).toString('hex')}`,
          auth_user_id: authUser && isVerifiedAuthEmail(authUser) ? authUser.id : null,
          name: input.hodName.trim(),
          email: hodEmailLower,
          role: 'hod',
          title: `Head of Department · ${dept.code}`,
          department_code: dept.code,
          active: true,
          has_password: false,
        });
      }
    } catch {
      // Non-fatal
    }

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Assigned ${input.hodName} as Head of Department for ${dept.name} (${dept.code})`,
      activityAction: `assigned ${input.hodName} as HOD to`,
      activityTarget: dept.name,
      departmentCode: dept.code,
      affectedEntity: `${dept.name} (${input.hodName})`,
    });
  } else if (input.mode === 'toggle_status') {
    const nextActive = !dept.active;
    const { error } = await supabase
      .from('departments')
      .update({ active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);

    const nextLabel = nextActive ? 'Active' : 'Inactive';
    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Changed department ${dept.name} (${dept.code}) status to ${nextLabel}`,
      activityAction: `marked ${nextLabel.toLowerCase()}`,
      activityTarget: dept.name,
      departmentCode: dept.code,
      affectedEntity: dept.name,
    });
  } else {
    const patchPayload: Database['public']['Tables']['departments']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    if (input.patch.name !== undefined) patchPayload.name = input.patch.name.trim();
    if (input.patch.code !== undefined) patchPayload.code = input.patch.code.trim().toUpperCase();
    if (input.patch.hodName !== undefined) patchPayload.hod_name = input.patch.hodName ?? '';
    if (input.patch.hodEmail !== undefined) patchPayload.hod_email = input.patch.hodEmail ?? '';
    if (input.patch.status !== undefined) patchPayload.active = input.patch.status === 'Active';

    const { error } = await supabase.from('departments').update(patchPayload).eq('id', id);
    if (error) throw new Error(error.message);

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Updated department ${input.patch.name ?? dept.name} (${input.patch.code ?? dept.code})`,
      activityAction: 'updated department',
      activityTarget: input.patch.name ?? dept.name,
      departmentCode: input.patch.code ?? dept.code,
      affectedEntity: input.patch.name ?? dept.name,
    });
  }

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function createPrincipalInSupabaseAction(
  input: Omit<Principal, 'id' | 'joinedDate'>,
): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const principalId = makeUid('pri');
  const principalEmail = input.email.trim().toLowerCase();
  const { error } = await supabase.from('principals').insert({
    id: principalId,
    name: input.name.trim(),
    email: principalEmail,
    institution: input.institution.trim(),
    phone: input.phone ?? null,
    active: input.active,
    joined_date: new Date().toISOString().slice(0, 10),
  });
  if (error) throw new Error(error.message);

  try {
    const admin = createSupabaseAdminClient();
    const { data: existingProf } = await admin
      .from('profiles')
      .select('id, role')
      .eq('email_lower', principalEmail)
      .maybeSingle();
    if (!existingProf) {
      const authUser = await findSupabaseAuthUserByEmail(principalEmail);
      const profileId = `usr-pri-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      await admin.from('profiles').insert({
        id: profileId,
        auth_user_id: authUser && isVerifiedAuthEmail(authUser) ? authUser.id : null,
        name: input.name.trim(),
        email: principalEmail,
        role: 'principal',
        title: `Principal · ${input.institution.trim()}`,
        phone: input.phone ?? null,
        active: input.active,
        has_password: false,
      });
      await supabase.from('principals').update({ profile_id: profileId }).eq('id', principalId);
    } else {
      await supabase.from('principals').update({ profile_id: existingProf.id }).eq('id', principalId);
    }
  } catch {
    // Non-fatal
  }

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: `Added principal account ${input.name} (${input.institution})`,
    activityAction: 'added principal account',
    activityTarget: input.name,
    affectedEntity: `${input.name} (${input.institution})`,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function updatePrincipalInSupabaseAction(
  id: string,
  input:
    | { mode: 'toggle_active' }
    | { mode: 'password_reset'; recipientEmail?: string }
    | { mode: 'patch'; patch: Partial<Principal> },
): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: target } = await supabase
    .from('principals')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!target) return null;

  const fullState = await loadSupabaseBuildXState(actorCtx.user);

  if (input.mode === 'toggle_active') {
    const nextActive = !target.active;
    const { error } = await supabase
      .from('principals')
      .update({ active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);

    try {
      const admin = createSupabaseAdminClient();
      const { data: prof } = await admin
        .from('profiles')
        .select('id, role, auth_user_id')
        .eq('email_lower', target.email.trim().toLowerCase())
        .maybeSingle();
      if (prof && prof.role === 'principal') {
        await admin
          .from('profiles')
          .update({ active: nextActive, updated_at: new Date().toISOString() })
          .eq('id', prof.id);
        if (prof.auth_user_id) {
          await admin.auth.admin
            .updateUserById(prof.auth_user_id, {
              ban_duration: nextActive ? 'none' : '876000h',
            })
            .catch(() => undefined);
        }
      }
    } catch {
      // Non-fatal
    }

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `${nextActive ? 'Activated' : 'Deactivated'} principal account ${target.name} (${target.institution})`,
      activityAction: `${nextActive ? 'activated' : 'deactivated'} principal`,
      activityTarget: target.name,
      affectedEntity: target.name,
    });
    return loadSupabaseBuildXState(actorCtx.user);
  }

  if (input.mode === 'password_reset') {
    const recipientEmail = (input.recipientEmail ?? target.email).trim().toLowerCase();
    await requestSupabasePasswordResetEmail(recipientEmail).catch(() => undefined);
    const resetSubject = `${fullState.settings.general.platformName} Account Password Reset`;
    const resetBody = [
      `Dear ${target.name},`,
      '',
      `A password reset link was requested by ${fullState.settings.general.platformName} Administration for your Principal console account (${recipientEmail}).`,
      '',
      'Please use the BuildX login reset workflow or contact the campus administrator.',
    ].join('\n');

    const { dispatchPersonalizedEmailItems } = await import('@/lib/email-transport');
    const relayResult = await dispatchPersonalizedEmailItems(
      [{ recipientEmail, recipientName: target.name, subject: resetSubject, text: resetBody }],
      fullState.settings.email,
    );

    const stamp = nowStamp();
    await supabase.from('email_campaign_logs').insert({
      id: makeUid('mail'),
      subject: resetSubject,
      audience_summary: `${target.name} (${recipientEmail})`,
      recipient_count: 1,
      sent_at: stamp,
      sender_email: fullState.settings.email.senderEmail,
      status: relayResult.deliveryMode === 'smtp' ? 'Sent' : 'Queued',
      delivery_mode: relayResult.deliveryMode,
      sample_recipients: [recipientEmail],
    });

    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Email Sent',
      summary: `Sent principal password reset notice to ${target.name} (${recipientEmail})`,
      activityAction: 'dispatched password reset to',
      activityTarget: recipientEmail,
      recipientsNotified: 1,
      affectedEntity: target.name,
    });

    return loadSupabaseBuildXState(actorCtx.user);
  }

  const updatePayload: Database['public']['Tables']['principals']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (input.patch.name !== undefined) updatePayload.name = input.patch.name.trim();
  if (input.patch.email !== undefined) updatePayload.email = input.patch.email.trim().toLowerCase();
  if (input.patch.institution !== undefined) updatePayload.institution = input.patch.institution.trim();
  if (input.patch.phone !== undefined) updatePayload.phone = input.patch.phone ?? null;
  if (input.patch.active !== undefined) updatePayload.active = input.patch.active;

  const { error } = await supabase.from('principals').update(updatePayload).eq('id', id);
  if (error) throw new Error(error.message);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: `Updated principal details for ${target.name} (${target.institution})`,
    activityAction: 'updated principal',
    activityTarget: input.patch.name ?? target.name,
    affectedEntity: target.name,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function deletePrincipalInSupabaseAction(id: string): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: target } = await supabase
    .from('principals')
    .select('id, name, institution')
    .eq('id', id)
    .maybeSingle();
  if (!target) return null;

  const { error } = await supabase.from('principals').delete().eq('id', id);
  if (error) throw new Error(error.message);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Account Updated',
    summary: `Removed principal account ${target.name} (${target.institution})`,
    activityAction: 'removed principal',
    activityTarget: target.name,
    affectedEntity: target.name,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function applyProjectDecisionInSupabaseAction(
  projectId: string,
  status: ProjectStatus,
  note?: string,
  actorUser?: UserAccount | null,
): Promise<{
  state: BuildXState;
  recipientsCount: number;
  deliveryMode: string;
  linkedTicket?: TicketRecord;
} | null> {
  const supabase = await createSupabaseServerClient();
  const resolvedActor = actorUser ?? (await resolveActor()).user;
  const currentState = await loadSupabaseBuildXState(resolvedActor);
  const proj = currentState.projects.find((p) => p.id === projectId);
  if (!proj) return null;

  const stamp = nowStamp();
  const actorName = resolvedActor?.name ?? 'Super Admin';
  const actorRole = roleIdToAuditRole(resolvedActor?.role ?? 'super_admin');
  const scope: AuditLogScope =
    resolvedActor?.role === 'principal' || resolvedActor?.role === 'hod'
      ? 'principal_hod'
      : resolvedActor?.role === 'student'
        ? 'student'
        : 'admin';
  const cleanNote = note?.trim() || undefined;

  const recipients = getProjectAssociatedRecipients(currentState, projectId);
  const decisionEmail = buildProjectDecisionEmail({
    projectTitle: proj.title,
    projectCode: proj.code,
    status,
    note: cleanNote,
  });
  const planned = buildRoleFormattedDispatches(recipients, {
    subject: decisionEmail.subject,
    body: decisionEmail.body,
    senderName: currentState.settings.email.senderName,
    platformName: currentState.settings.general.platformName,
  });

  const relayResult =
    planned.dispatches.length > 0
      ? await dispatchEmailsThroughRelay(
          planned.dispatches,
          decisionEmail.subject,
          currentState.settings.email,
        )
      : { deliveryMode: 'server_queue' as const };

  const verifierRole: AuditActorRole = actorRole === 'Super Admin' ? 'Super Admin' : 'Admin';
  const nextHistory = [
    ...proj.history,
    {
      id: `h-${Date.now()}`,
      action: status,
      actor: actorName,
      timestamp: stamp,
      note: cleanNote,
    },
  ];

  const { error } = await supabase
    .from('projects')
    .update({
      status,
      verified_by: status === 'Pending' ? null : actorName,
      verified_by_role: status === 'Pending' ? null : verifierRole,
      verified_at: status === 'Pending' ? null : stamp,
      verification_note: status === 'Pending' ? null : cleanNote ?? null,
      history: nextHistory as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', projectId);

  if (error) throw new Error(error.message);

  // Sync linked Project Review ticket via dynamic import
  const { syncProjectDecisionToLinkedTicketSupabase } = await import(
    '@/lib/actions/supabase-tickets'
  );
  const linkedTicket = await syncProjectDecisionToLinkedTicketSupabase(
    proj,
    status,
    cleanNote,
    resolvedActor,
  );

  if (recipients.length > 0) {
    await Promise.all([
      supabase.from('email_campaign_logs').insert({
        id: makeUid('mail'),
        subject: decisionEmail.subject,
        audience_summary: `${proj.code} Team (${recipients.map((r) => r.name).join(', ')})`,
        recipient_count: recipients.length,
        sent_at: stamp,
        sender_email: currentState.settings.email.senderEmail,
        status: relayResult.deliveryMode === 'smtp' ? 'Sent' : 'Queued',
        delivery_mode: relayResult.deliveryMode,
        sample_recipients: recipients.slice(0, 3).map((r) => r.email),
        role_previews: planned.rolePreviews as unknown as Json,
      }),
      supabase.from('mail_messages').insert({
        id: makeUid('msg-sent'),
        folder: 'sent',
        from_name: currentState.settings.email.senderName,
        from_email: currentState.settings.email.senderEmail,
        from_role: actorRole,
        recipients: recipients.map((r) => ({
          name: r.name,
          email: r.email,
          role: r.role,
          departmentCode: r.departmentCode,
        })) as unknown as Json,
        subject: decisionEmail.subject,
        snippet: buildMailSnippet(decisionEmail.body),
        body: decisionEmail.body,
        sent_at: stamp,
        read: true,
        starred: false,
        category: 'Project Review',
        project_code: proj.code,
        recipient_count: recipients.length,
        delivery_mode: relayResult.deliveryMode,
      }),
    ]);
  }

  const actionMap: Record<ProjectStatus, AuditActionType> = {
    Approved: 'Approved',
    Rejected: 'Rejected',
    'Revision Required': 'Revision Required',
    'Under Review': 'Under Review',
    Pending: 'Project Updated',
  };

  await insertAuditAndActivity({
    actor: actorName,
    actorRole,
    scope,
    action: actionMap[status],
    summary: `Changed ${proj.title} (${proj.code}) from ${proj.status} to ${status}`,
    activityAction: `marked ${status.toLowerCase()}`,
    activityTarget: proj.title,
    projectId: proj.id,
    projectCode: proj.code,
    projectTitle: proj.title,
    departmentCode: proj.departmentCode,
    previousStatus: proj.status,
    newStatus: status,
    reasonOrNote: cleanNote,
    recipientsNotified: recipients.length,
  });

  const nextState = await loadSupabaseBuildXState(resolvedActor);
  return {
    state: nextState,
    recipientsCount: recipients.length,
    deliveryMode: relayResult.deliveryMode,
    linkedTicket,
  };
}

export async function appendProjectCommentInSupabaseAction(
  projectId: string,
  text: string,
  actorUser?: UserAccount | null,
): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const resolvedActor = actorUser ?? (await resolveActor()).user;
  const currentState = await loadSupabaseBuildXState(resolvedActor);
  const proj = currentState.projects.find((p) => p.id === projectId);
  if (!proj) return null;

  const stamp = nowStamp();
  const actorName = resolvedActor?.name ?? 'Reviewer';
  const actorRole = roleIdToAuditRole(resolvedActor?.role ?? 'admin');
  const nextComments = [
    ...proj.comments,
    {
      id: `c-${Date.now()}`,
      author: actorName,
      role: actorRole,
      text: text.trim(),
      timestamp: stamp,
    },
  ];
  const nextHistory = [
    ...proj.history,
    {
      id: `h-${Date.now()}`,
      action: 'Comment Added',
      actor: actorName,
      timestamp: stamp,
      note: text.trim(),
    },
  ];

  const { error } = await supabase
    .from('projects')
    .update({
      comments: nextComments as unknown as Json,
      history: nextHistory as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', projectId);
  if (error) throw new Error(error.message);

  const { syncProjectCommentToLinkedTicketSupabase } = await import(
    '@/lib/actions/supabase-tickets'
  );
  await syncProjectCommentToLinkedTicketSupabase(proj, text.trim(), resolvedActor);

  await insertAuditAndActivity({
    actor: actorName,
    actorRole,
    scope: resolvedActor?.role === 'hod' || resolvedActor?.role === 'principal' ? 'principal_hod' : 'admin',
    action: 'Comment Added',
    summary: `Added review comment on ${proj.title} (${proj.code})`,
    activityAction: 'commented on',
    activityTarget: proj.title,
    projectId: proj.id,
    projectCode: proj.code,
    projectTitle: proj.title,
    departmentCode: proj.departmentCode,
    reasonOrNote: text.trim(),
  });

  return loadSupabaseBuildXState(resolvedActor);
}

export async function createProjectSubmissionInSupabaseAction(
  input: {
    title: string;
    category: string;
    departmentCode: string;
    supervisor?: string;
    abstract: string;
    documentName?: string;
    documentSummary?: string;
  },
  actorUser: UserAccount,
): Promise<{
  state: BuildXState;
  project: ProjectSubmission;
  linkedTicket: TicketRecord;
}> {
  const supabase = await createSupabaseServerClient();
  const stamp = nowStamp();
  const today = new Date().toISOString().slice(0, 10);
  const { data: allocatedCode } = await supabase.rpc('allocate_next_code', {
    p_prefix: 'PR',
    p_pad: 4,
  });
  const code = allocatedCode || `PR-${Date.now().toString().slice(-4)}`;

  const { data: dept } = await supabase
    .from('departments')
    .select('name, hod_name, project_count')
    .eq('code', input.departmentCode)
    .maybeSingle();

  const doc: ProjectDocument = {
    id: `doc-${Date.now()}`,
    name: input.documentName?.trim() || `${code}_Project_Report.pdf`,
    sizeLabel: '2.4 MB',
    pages: 24,
    summary: input.documentSummary?.trim() || input.abstract.trim().slice(0, 220),
  };

  const project: ProjectSubmission = {
    id: makeUid('pr'),
    code,
    title: input.title.trim(),
    category: input.category.trim() || 'Engineering',
    studentName: actorUser.name,
    studentId: actorUser.studentId ?? `BX2026${input.departmentCode.slice(0, 2)}`,
    departmentCode: input.departmentCode,
    departmentName: dept?.name ?? input.departmentCode,
    supervisor: input.supervisor?.trim() || dept?.hod_name || 'Department Supervisor',
    submittedDate: today,
    status: 'Pending',
    abstract: input.abstract.trim(),
    documents: [doc],
    comments: [],
    history: [
      { id: `h-${Date.now()}`, action: 'Submitted', actor: actorUser.name, timestamp: stamp },
    ],
  };

  const { error } = await supabase.from('projects').insert({
    id: project.id,
    code: project.code,
    title: project.title,
    student_name: project.studentName,
    student_email: actorUser.email.toLowerCase(),
    student_id: project.studentId,
    department_code: project.departmentCode,
    category: project.category,
    submitted_date: project.submittedDate,
    status: project.status,
    supervisor: project.supervisor,
    abstract: project.abstract,
    documents: project.documents as unknown as Json,
    comments: [] as unknown as Json,
    history: project.history as unknown as Json,
  });
  if (error) throw new Error(error.message);

  if (dept) {
    await supabase
      .from('departments')
      .update({ project_count: (dept.project_count ?? 0) + 1 })
      .eq('code', project.departmentCode);
  }

  const { ensureLinkedProjectReviewTicketSupabase } = await import(
    '@/lib/actions/supabase-tickets'
  );
  const { ticket: linkedTicket } = await ensureLinkedProjectReviewTicketSupabase(
    project,
    actorUser,
    actorUser.email,
  );

  await insertAuditAndActivity({
    actor: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    scope: actorUser.role === 'student' ? 'student' : 'admin',
    action: 'Submitted',
    summary: `Submitted project ${project.title} (${project.code}) and created ${linkedTicket.ticketNumber}`,
    activityAction: 'submitted project',
    activityTarget: project.title,
    projectId: project.id,
    projectCode: project.code,
    projectTitle: project.title,
    departmentCode: project.departmentCode,
    newStatus: 'Pending',
    notification: {
      title: `New Project & Review Ticket ${linkedTicket.ticketNumber}`,
      description: `${project.title} (${project.code}) submitted in ${project.departmentCode}.`,
      targetRoute: `/tickets/${linkedTicket.id}`,
    },
  });

  const state = await loadSupabaseBuildXState(actorUser);
  return { state, project, linkedTicket };
}

export async function submitProjectRevisionInSupabaseAction(
  projectId: string,
  input: {
    documentName: string;
    documentSummary: string;
    revisionNote: string;
  },
  actorUser: UserAccount,
): Promise<{
  state: BuildXState;
  project: ProjectSubmission;
  linkedTicket: TicketRecord;
} | null> {
  const supabase = await createSupabaseServerClient();
  const currentState = await loadSupabaseBuildXState(actorUser);
  const proj = currentState.projects.find((p) => p.id === projectId);
  if (!proj) return null;

  const stamp = nowStamp();
  const newDoc: ProjectDocument = {
    id: `doc-rev-${Date.now()}`,
    name: input.documentName.trim(),
    sizeLabel: '2.8 MB',
    pages: 28,
    summary: input.documentSummary.trim(),
  };

  const nextStatus: ProjectStatus =
    proj.status === 'Revision Required' ? 'Under Review' : proj.status;
  const updatedProj: ProjectSubmission = {
    ...proj,
    status: nextStatus,
    documents: [...proj.documents, newDoc],
    history: [
      ...proj.history,
      {
        id: `h-rev-${Date.now()}`,
        action: 'Revision Submitted',
        actor: actorUser.name,
        timestamp: stamp,
        note: input.revisionNote.trim(),
      },
    ],
  };

  const { error } = await supabase
    .from('projects')
    .update({
      status: updatedProj.status,
      documents: updatedProj.documents as unknown as Json,
      history: updatedProj.history as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', projectId);
  if (error) throw new Error(error.message);

  const { recordProjectRevisionOnLinkedTicketSupabase } = await import(
    '@/lib/actions/supabase-tickets'
  );
  const linkedTicket = await recordProjectRevisionOnLinkedTicketSupabase(
    updatedProj,
    input.revisionNote.trim(),
    newDoc.name,
    actorUser,
  );

  await insertAuditAndActivity({
    actor: actorUser.name,
    actorRole: roleIdToAuditRole(actorUser.role),
    scope: actorUser.role === 'student' ? 'student' : 'admin',
    action: 'Project Updated',
    summary: `Submitted revised document ${newDoc.name} on ${proj.code} (linked ${linkedTicket.ticketNumber})`,
    activityAction: 'uploaded revision for',
    activityTarget: proj.title,
    projectId: proj.id,
    projectCode: proj.code,
    projectTitle: proj.title,
    departmentCode: proj.departmentCode,
    previousStatus: proj.status,
    newStatus: updatedProj.status,
    reasonOrNote: input.revisionNote.trim(),
    notification: {
      title: `Revision Uploaded on ${linkedTicket.ticketNumber}`,
      description: `${actorUser.name} uploaded ${newDoc.name} for ${proj.code}.`,
      targetRoute: `/tickets/${linkedTicket.id}`,
    },
  });

  const state = await loadSupabaseBuildXState(actorUser);
  return { state, project: updatedProj, linkedTicket };
}

export async function updatePlatformSettingsSectionInSupabaseAction<
  K extends keyof PlatformSettings,
>(section: K, data: PlatformSettings[K], label: string): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const settingsPatch: Database['public']['Tables']['platform_settings']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (section === 'general') settingsPatch.general = data as unknown as Json;
  else if (section === 'notifications') settingsPatch.notifications = data as unknown as Json;
  else if (section === 'email') settingsPatch.email = data as unknown as Json;
  else if (section === 'security') settingsPatch.appearance = data as unknown as Json;

  const { error } = await supabase
    .from('platform_settings')
    .update(settingsPatch)
    .eq('id', 'default');
  if (error) throw new Error(error.message);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Settings Updated',
    summary: `Saved ${label} configuration`,
    activityAction: 'updated settings for',
    activityTarget: label,
    affectedEntity: label,
  });

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function sendAndLogEmailCampaignInSupabaseAction(input: {
  subject: string;
  body: string;
  audienceSummary: string;
  recipients: {
    name: string;
    email: string;
    role: 'Student' | 'HOD' | 'Principal' | 'Custom';
    departmentCode?: string;
    departmentName?: string;
    institution?: string;
  }[];
  attachments?: EmailAttachmentMeta[];
}): Promise<{ state: BuildXState; deliveryNote: string }> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const currentState = await loadSupabaseBuildXState(actorCtx.user);
  const stamp = nowStamp();
  const verifiedAttachments = input.attachments ?? [];
  const relayPayloads = await loadAttachmentPayloadsForRelay(verifiedAttachments);

  const planned = buildRoleFormattedDispatches(input.recipients, {
    subject: input.subject.trim(),
    body: input.body.trim(),
    senderName: currentState.settings.email.senderName,
    platformName: currentState.settings.general.platformName,
  });

  const relayResult = await dispatchEmailsThroughRelay(
    planned.dispatches,
    input.subject.trim(),
    currentState.settings.email,
    relayPayloads,
  );

  await Promise.all([
    supabase.from('email_campaign_logs').insert({
      id: makeUid('mail'),
      subject: input.subject.trim(),
      audience_summary: input.audienceSummary,
      recipient_count: input.recipients.length,
      sent_at: stamp,
      sender_email: currentState.settings.email.senderEmail,
      status: relayResult.deliveryMode === 'smtp' ? 'Sent' : 'Queued',
      delivery_mode: relayResult.deliveryMode,
      sample_recipients: input.recipients.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments as unknown as Json,
      role_previews: planned.rolePreviews as unknown as Json,
    }),
    supabase.from('mail_messages').insert({
      id: makeUid('msg-sent'),
      folder: 'sent',
      from_name: currentState.settings.email.senderName,
      from_email: currentState.settings.email.senderEmail,
      from_role: actorCtx.actorRole,
      recipients: input.recipients.slice(0, 200) as unknown as Json,
      subject: input.subject.trim(),
      snippet: buildMailSnippet(input.body),
      body: input.body.trim(),
      sent_at: stamp,
      read: true,
      starred: false,
      category: 'Bulk Broadcast',
      recipient_count: input.recipients.length,
      delivery_mode: relayResult.deliveryMode,
      attachments: verifiedAttachments as unknown as Json,
    }),
  ]);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Email Sent',
    summary: `Dispatched email "${input.subject.trim()}" to ${input.recipients.length} recipient(s)`,
    activityAction: `sent bulk email to ${input.recipients.length} recipient(s):`,
    activityTarget: input.subject.trim(),
    recipientsNotified: input.recipients.length,
    affectedEntity: input.subject.trim(),
  });

  const nextState = await loadSupabaseBuildXState(actorCtx.user);
  return { state: nextState, deliveryNote: relayResult.note };
}

export async function markNotificationsReadInSupabaseAction(id?: string): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  if (id) {
    await supabase.from('notifications').update({ read: true }).eq('id', id);
  } else {
    await supabase.from('notifications').update({ read: true }).eq('read', false);
  }
  return loadSupabaseBuildXState(actorCtx.user);
}

export async function saveOrUpdateDraftInSupabaseAction(input: {
  draftId?: string;
  to: MailRecipientRef[];
  subject: string;
  body: string;
  projectCode?: string;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ state: BuildXState; draft: MailMessage }> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const currentState = await loadSupabaseBuildXState(actorCtx.user);
  const stamp = nowStamp();
  const draftId = input.draftId?.trim() || makeUid('msg-draft');
  const verifiedAttachments = input.attachments ?? [];

  const draft: MailMessage = {
    id: draftId,
    folder: 'drafts',
    fromName: currentState.settings.email.senderName,
    fromEmail: currentState.settings.email.senderEmail,
    fromRole: actorCtx.actorRole,
    to: input.to,
    subject: input.subject.trim() || '(no subject)',
    body: input.body,
    snippet: buildMailSnippet(input.body),
    timestamp: stamp,
    read: true,
    starred: false,
    category: 'Draft',
    projectCode: input.projectCode,
    attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
  };

  const { error } = await supabase.from('mail_messages').upsert({
    id: draft.id,
    folder: 'drafts',
    from_name: draft.fromName,
    from_email: draft.fromEmail,
    from_role: draft.fromRole,
    recipients: draft.to as unknown as Json,
    subject: draft.subject,
    snippet: draft.snippet,
    body: draft.body,
    sent_at: stamp,
    read: true,
    starred: false,
    category: 'Draft',
    project_code: draft.projectCode ?? null,
    attachments: verifiedAttachments as unknown as Json,
  });
  if (error) throw new Error(error.message);

  return { state: await loadSupabaseBuildXState(actorCtx.user), draft };
}

export async function sendMailComposeInSupabaseAction(input: {
  draftId?: string;
  to: MailRecipientRef[];
  subject: string;
  body: string;
  inReplyToId?: string;
  category?: string;
  projectCode?: string;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ state: BuildXState; message: MailMessage; deliveryNote: string }> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const currentState = await loadSupabaseBuildXState(actorCtx.user);
  const stamp = nowStamp();
  const verifiedAttachments = input.attachments ?? [];
  const relayPayloads = await loadAttachmentPayloadsForRelay(verifiedAttachments);

  const planned = buildRoleFormattedDispatches(
    input.to.map((r) => ({
      name: r.name,
      email: r.email,
      role: (r.role ?? 'Custom') as 'Student' | 'HOD' | 'Principal' | 'Custom',
      departmentCode: r.departmentCode,
    })),
    {
      subject: input.subject.trim(),
      body: input.body.trim(),
      senderName: currentState.settings.email.senderName,
      platformName: currentState.settings.general.platformName,
    },
  );

  const relayResult = await dispatchEmailsThroughRelay(
    planned.dispatches,
    input.subject.trim(),
    currentState.settings.email,
    relayPayloads,
  );

  const message: MailMessage = {
    id: makeUid('msg-sent'),
    folder: 'sent',
    fromName: currentState.settings.email.senderName,
    fromEmail: currentState.settings.email.senderEmail,
    fromRole: actorCtx.actorRole,
    to: input.to,
    subject: input.subject.trim(),
    body: input.body.trim(),
    snippet: buildMailSnippet(input.body),
    timestamp: stamp,
    read: true,
    starred: false,
    category: input.category ?? (input.inReplyToId ? 'Reply' : 'Direct Email'),
    projectCode: input.projectCode,
    inReplyToId: input.inReplyToId,
    recipientCount: input.to.length,
    deliveryMode: relayResult.deliveryMode,
    attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
  };

  if (input.draftId) {
    await supabase.from('mail_messages').delete().eq('id', input.draftId);
  }

  await Promise.all([
    supabase.from('mail_messages').insert({
      id: message.id,
      folder: 'sent',
      from_name: message.fromName,
      from_email: message.fromEmail,
      from_role: message.fromRole,
      recipients: message.to as unknown as Json,
      subject: message.subject,
      snippet: message.snippet,
      body: message.body,
      sent_at: stamp,
      read: true,
      starred: false,
      category: message.category ?? null,
      project_code: message.projectCode ?? null,
      in_reply_to_id: message.inReplyToId ?? null,
      recipient_count: input.to.length,
      delivery_mode: relayResult.deliveryMode,
      attachments: verifiedAttachments as unknown as Json,
    }),
    supabase.from('email_campaign_logs').insert({
      id: makeUid('mail'),
      subject: message.subject,
      audience_summary: `${input.to.length} recipient(s)`,
      recipient_count: input.to.length,
      sent_at: stamp,
      sender_email: currentState.settings.email.senderEmail,
      status: relayResult.deliveryMode === 'smtp' ? 'Sent' : 'Queued',
      delivery_mode: relayResult.deliveryMode,
      sample_recipients: input.to.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments as unknown as Json,
      role_previews: planned.rolePreviews as unknown as Json,
    }),
  ]);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Email Sent',
    summary: `Sent email "${message.subject}" to ${input.to.length} recipient(s)`,
    activityAction: `sent email to ${input.to.length} recipient(s):`,
    activityTarget: message.subject,
    recipientsNotified: input.to.length,
    affectedEntity: message.subject,
  });

  return {
    state: await loadSupabaseBuildXState(actorCtx.user),
    message,
    deliveryNote: relayResult.note,
  };
}

export async function mutateSingleMailInSupabaseAction(
  id: string,
  action:
    | 'mark_read'
    | 'mark_unread'
    | 'toggle_star'
    | 'move_to_trash'
    | 'restore'
    | 'delete_forever',
): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: target } = await supabase
    .from('mail_messages')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!target) return null;

  if (action === 'delete_forever') {
    await supabase.from('mail_messages').delete().eq('id', id);
    await insertAuditAndActivity({
      actor: actorCtx.actor,
      actorRole: actorCtx.actorRole,
      scope: actorCtx.scope,
      action: 'Account Updated',
      summary: `Permanently deleted email "${target.subject}"`,
      affectedEntity: target.subject,
    });
  } else if (action === 'mark_read' || action === 'mark_unread') {
    await supabase.from('mail_messages').update({ read: action === 'mark_read' }).eq('id', id);
  } else if (action === 'toggle_star') {
    await supabase.from('mail_messages').update({ starred: !target.starred }).eq('id', id);
  } else if (action === 'move_to_trash' && target.folder !== 'trash') {
    await supabase
      .from('mail_messages')
      .update({ original_folder: target.folder, folder: 'trash' })
      .eq('id', id);
  } else if (action === 'restore' && target.folder === 'trash') {
    await supabase
      .from('mail_messages')
      .update({ folder: target.original_folder ?? 'inbox', original_folder: null })
      .eq('id', id);
  }

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function bulkMutateMailInSupabaseAction(
  ids: string[],
  action:
    | 'mark_read'
    | 'mark_unread'
    | 'star'
    | 'unstar'
    | 'move_to_trash'
    | 'restore'
    | 'delete_forever'
    | 'empty_trash',
): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();

  if (action === 'empty_trash') {
    await supabase.from('mail_messages').delete().eq('folder', 'trash');
  } else if (action === 'delete_forever') {
    await supabase.from('mail_messages').delete().in('id', ids);
  } else if (action === 'mark_read' || action === 'mark_unread') {
    await supabase.from('mail_messages').update({ read: action === 'mark_read' }).in('id', ids);
  } else if (action === 'star' || action === 'unstar') {
    await supabase.from('mail_messages').update({ starred: action === 'star' }).in('id', ids);
  } else if (action === 'move_to_trash') {
    const { data: rows } = await supabase
      .from('mail_messages')
      .select('id, folder')
      .in('id', ids)
      .neq('folder', 'trash');
    for (const r of rows ?? []) {
      await supabase
        .from('mail_messages')
        .update({ original_folder: r.folder, folder: 'trash' })
        .eq('id', r.id);
    }
  } else if (action === 'restore') {
    const { data: rows } = await supabase
      .from('mail_messages')
      .select('id, original_folder')
      .in('id', ids)
      .eq('folder', 'trash');
    for (const r of rows ?? []) {
      await supabase
        .from('mail_messages')
        .update({ folder: r.original_folder ?? 'inbox', original_folder: null })
        .eq('id', r.id);
    }
  }

  return loadSupabaseBuildXState(actorCtx.user);
}

export async function createEmailTemplateInSupabaseAction(input: {
  title: string;
  category: EmailTemplateCategory;
  description: string;
  subject: string;
  body: string;
}): Promise<{ state: BuildXState; template: EmailTemplate }> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const stamp = nowStamp();
  const template: EmailTemplate = {
    id: makeUid('tpl'),
    title: input.title.trim(),
    category: input.category,
    description: input.description.trim(),
    subject: input.subject.trim(),
    body: input.body.trim(),
    createdAt: stamp,
    updatedAt: stamp,
    createdBy: actorCtx.actor,
  };

  const { error } = await supabase.from('email_templates').insert({
    id: template.id,
    title: template.title,
    category: template.category,
    description: template.description,
    subject: template.subject,
    body: template.body,
    created_by: template.createdBy,
  });
  if (error) throw new Error(error.message);

  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Email Sent',
    summary: `Created email template "${template.title}" (${template.category})`,
    activityAction: 'created email template',
    activityTarget: template.title,
    affectedEntity: template.title,
  });

  return { state: await loadSupabaseBuildXState(actorCtx.user), template };
}

export async function deleteEmailTemplateInSupabaseAction(id: string): Promise<BuildXState | null> {
  const supabase = await createSupabaseServerClient();
  const actorCtx = await resolveActor();
  const { data: target } = await supabase
    .from('email_templates')
    .select('id, title')
    .eq('id', id)
    .maybeSingle();
  if (!target) return null;

  await supabase.from('email_templates').delete().eq('id', id);
  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Settings Updated',
    summary: `Deleted email template "${target.title}"`,
    affectedEntity: target.title,
  });
  return loadSupabaseBuildXState(actorCtx.user);
}

export async function switchRolePreviewInSupabaseAction(
  roleId: UserAccount['role'],
): Promise<BuildXState> {
  const actorCtx = await resolveActor();
  const state = await loadSupabaseBuildXState(actorCtx.user);
  return { ...state, activeRolePreview: roleId };
}

export async function recordSignOutEventInSupabaseAction(): Promise<BuildXState> {
  const actorCtx = await resolveActor();
  await insertAuditAndActivity({
    actor: actorCtx.actor,
    actorRole: actorCtx.actorRole,
    scope: actorCtx.scope,
    action: 'Access & Roles',
    summary: 'Signed out of BuildX console session',
    activityAction: 'signed out of',
    activityTarget: 'Admin Console',
    affectedEntity: 'Console Session',
  });
  return loadSupabaseBuildXState(null);
}

export async function appendBuildXNotificationAndAuditInSupabaseAction(input: {
  actorUser?: UserAccount | null;
  action?: AuditActionType;
  summary?: string;
  affectedEntity?: string;
  departmentCode?: string;
  recipientsNotified?: number;
  notification?: { title: string; description: string; targetRoute: string };
  audit?: {
    action: AuditActionType;
    summary: string;
    affectedEntity?: string;
    departmentCode?: string;
    recipientsNotified?: number;
    reasonOrNote?: string;
    previousStatus?: string;
    newStatus?: string;
  };
  notifications?: Array<{
    id?: string;
    title: string;
    description: string;
    targetRoute: string;
  }>;
  activityAction?: string;
  activityTarget?: string;
}): Promise<BuildXState> {
  const admin = createSupabaseAdminClient();
  const stamp = nowStamp();
  const actorName = input.actorUser?.name ?? 'System Admin';
  const actorRole = roleIdToAuditRole(input.actorUser?.role ?? 'super_admin');
  const scope: AuditLogScope =
    input.actorUser?.role === 'student'
      ? 'student'
      : input.actorUser?.role === 'principal' || input.actorUser?.role === 'hod'
        ? 'principal_hod'
        : 'admin';

  const auditAction = input.audit?.action ?? input.action;
  const auditSummary = input.audit?.summary ?? input.summary;
  if (auditAction && auditSummary) {
    await admin.from('audit_logs').insert({
      id: makeUid('aud'),
      timestamp: stamp,
      scope,
      actor: actorName,
      actor_role: actorRole,
      action: auditAction,
      summary: auditSummary,
      department_code: input.audit?.departmentCode ?? input.departmentCode ?? null,
      affected_entity: input.audit?.affectedEntity ?? input.affectedEntity ?? null,
      recipients_notified: input.audit?.recipientsNotified ?? input.recipientsNotified ?? null,
      reason_or_note: input.audit?.reasonOrNote ?? null,
      previous_status: input.audit?.previousStatus ?? null,
      new_status: input.audit?.newStatus ?? null,
    });
  }

  if (input.activityAction && input.activityTarget) {
    await admin.from('activity_items').insert({
      id: makeUid('act'),
      actor: actorName,
      action: input.activityAction,
      target: input.activityTarget,
      time_label: 'Just now',
    });
  }

  const allNotifications = [
    ...(input.notification ? [input.notification] : []),
    ...(input.notifications ?? []),
  ];
  if (allNotifications.length > 0) {
    await admin.from('notifications').insert(
      allNotifications.map((n) => ({
        id: ('id' in n && n.id) ? n.id : makeUid('not'),
        title: n.title,
        description: n.description,
        time_label: 'Just now',
        read: false,
        target_route: n.targetRoute,
      })),
    );
  }

  return loadSupabaseBuildXState(input.actorUser);
}

export async function recordPersonalizedEmailBatchLogInSupabaseAction(input: {
  actorUser: UserAccount;
  subject: string;
  audienceSummary: string;
  recipients: { name: string; email: string; departmentCode?: string }[];
  bodyPreview: string;
  deliveryMode: 'smtp' | 'server_queue';
  auditSummary: string;
  attachments?: EmailAttachmentMeta[];
  rolePreviews?: Array<{
    role: 'Student' | 'HOD' | 'Principal' | 'Custom';
    recipientEmail: string;
    formattedEmail: string;
  }>;
}): Promise<BuildXState> {
  const supabase = await createSupabaseServerClient();
  const stamp = nowStamp();
  const currentState = await loadSupabaseBuildXState(input.actorUser);
  const actorRole = roleIdToAuditRole(input.actorUser.role);
  const verifiedAttachments = input.attachments ?? [];

  await Promise.all([
    supabase.from('email_campaign_logs').insert({
      id: makeUid('mail-batch'),
      subject: input.subject.trim(),
      audience_summary: input.audienceSummary,
      recipient_count: input.recipients.length,
      sent_at: stamp,
      sender_email: currentState.settings.email.senderEmail,
      status: input.deliveryMode === 'smtp' ? 'Sent' : 'Queued',
      delivery_mode: input.deliveryMode,
      sample_recipients: input.recipients.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments as unknown as Json,
      role_previews: (input.rolePreviews ?? []) as unknown as Json,
    }),
    supabase.from('mail_messages').insert({
      id: makeUid('msg-batch'),
      folder: 'sent',
      from_name: currentState.settings.email.senderName,
      from_email: currentState.settings.email.senderEmail,
      from_role: actorRole,
      recipients: input.recipients.slice(0, 100).map((r) => ({
        name: r.name || r.email,
        email: r.email,
        role: 'Custom',
        departmentCode: r.departmentCode,
      })) as unknown as Json,
      subject: input.subject.trim(),
      snippet: buildMailSnippet(input.bodyPreview),
      body: input.bodyPreview.trim(),
      sent_at: stamp,
      read: true,
      starred: false,
      category: 'Bulk Broadcast',
      recipient_count: input.recipients.length,
      delivery_mode: input.deliveryMode,
      attachments: verifiedAttachments as unknown as Json,
    }),
  ]);

  await insertAuditAndActivity({
    actor: input.actorUser.name,
    actorRole,
    scope: 'admin',
    action: 'Email Sent',
    summary: input.auditSummary,
    activityAction: `dispatched personalized batch email to ${input.recipients.length} recipients:`,
    activityTarget: input.subject.trim(),
    recipientsNotified: input.recipients.length,
    affectedEntity: input.subject.trim(),
  });

  return loadSupabaseBuildXState(input.actorUser);
}
