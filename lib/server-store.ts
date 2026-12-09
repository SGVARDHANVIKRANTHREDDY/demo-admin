import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildMailSnippet,
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  getProjectAssociatedRecipients,
} from '@/lib/analytics';
import { hashPassword, verifyPassword } from '@/lib/auth';
import { loadAttachmentPayloadsForRelay } from '@/lib/email-attachments';
import { dispatchEmailsThroughRelay } from '@/lib/email-transport';
import {
  deleteStoredEventBanner,
  isValidEventBannerId,
  readStoredEventBannerMeta,
} from '@/lib/event-banners';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import type {
  AccountStatus,
  AuditActionType,
  AuditActorRole,
  AuditLogEntry,
  AuditLogScope,
  BuildXState,
  CampusEvent,
  CampusEventStatus,
  Department,
  EmailAttachmentMeta,
  EmailCampaignLog,
  EmailTemplate,
  EmailTemplateCategory,
  EventFacilitator,
  MailMessage,
  MailRecipientRef,
  PlatformSettings,
  Principal,
  ProjectStatus,
  RoleId,
  Student,
} from '@/types/buildx';

interface StoredAuthRecord {
  passwordHash: string;
  passwordSalt: string;
  updatedAt: string;
}

interface PersistedDatabase {
  state: BuildXState;
  auth?: StoredAuthRecord;
}

const DATA_DIR = process.env.BUILDX_DATA_DIR
  ? path.resolve(process.env.BUILDX_DATA_DIR)
  : process.env.NODE_ENV === 'production'
    ? path.join(os.tmpdir(), 'buildx-admin-console')
    : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'buildx-db.json');

const globalForStore = globalThis as unknown as {
  __buildxDbCache?: PersistedDatabase;
  __buildxWriteQueue?: Promise<void>;
};

function cloneInitialState(): BuildXState {
  return JSON.parse(JSON.stringify(INITIAL_BUILDX_STATE)) as BuildXState;
}

export function formatNowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function resolveActorContext(
  state: BuildXState,
  context?: { departmentCode?: string; projectSupervisor?: string; studentName?: string },
): { actor: string; actorRole: AuditActorRole; scope: AuditLogScope } {
  if (state.activeRolePreview === 'principal') {
    const activePrincipal =
      state.principals.find((p) => p.active)?.name ?? 'Dr. Raghavendra';
    return { actor: activePrincipal, actorRole: 'Principal', scope: 'principal_hod' };
  }
  if (state.activeRolePreview === 'hod') {
    const deptHod = context?.departmentCode
      ? state.departments.find((d) => d.code === context.departmentCode)?.hodName
      : undefined;
    return {
      actor: context?.projectSupervisor || deptHod || 'Dr. Harishankar',
      actorRole: 'HOD',
      scope: 'principal_hod',
    };
  }
  if (state.activeRolePreview === 'student') {
    return {
      actor: context?.studentName || 'Charan',
      actorRole: 'Student',
      scope: 'student',
    };
  }
  if (state.activeRolePreview === 'admin') {
    return { actor: 'Surya', actorRole: 'Admin', scope: 'admin' };
  }
  return { actor: 'Surya', actorRole: 'Super Admin', scope: 'admin' };
}

function pushActivity(
  state: BuildXState,
  actor: string,
  action: string,
  target: string,
) {
  return [
    {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor,
      action,
      target,
      timeLabel: 'Just now',
    },
    ...state.activities.slice(0, 14),
  ];
}

function pushAuditLog(
  state: BuildXState,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>,
  timestamp: string = formatNowTimestamp(),
): AuditLogEntry[] {
  const nextNum = 1001 + state.auditLogs.length;
  return [
    {
      ...entry,
      id: `AUD-${nextNum}`,
      timestamp,
    },
    ...state.auditLogs,
  ];
}

async function readDbFromDisk(): Promise<PersistedDatabase> {
  if (globalForStore.__buildxDbCache) {
    return globalForStore.__buildxDbCache;
  }
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
    if (
      parsed &&
      parsed.state &&
      Array.isArray(parsed.state.students) &&
      Array.isArray(parsed.state.projects)
    ) {
      const initialFallback = cloneInitialState();
      const db: PersistedDatabase = {
        state: {
          ...initialFallback,
          ...parsed.state,
          mailbox: Array.isArray(parsed.state.mailbox)
            ? parsed.state.mailbox
            : initialFallback.mailbox,
          emailTemplates: Array.isArray(parsed.state.emailTemplates)
            ? parsed.state.emailTemplates
            : initialFallback.emailTemplates,
          events: Array.isArray(parsed.state.events)
            ? parsed.state.events
            : initialFallback.events,
          roles: INITIAL_BUILDX_STATE.roles,
          settings: {
            ...INITIAL_BUILDX_STATE.settings,
            ...(parsed.state.settings ?? {}),
          },
          hasCustomPassword: Boolean(parsed.auth?.passwordHash),
        },
        auth: parsed.auth,
      };
      globalForStore.__buildxDbCache = db;
      return db;
    }
  } catch {
    // Seed new database file below
  }

  const seeded: PersistedDatabase = {
    state: cloneInitialState(),
  };
  await persistDbToDisk(seeded);
  return seeded;
}

async function persistDbToDisk(db: PersistedDatabase): Promise<void> {
  globalForStore.__buildxDbCache = db;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${DB_FILE}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tempPath, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tempPath, DB_FILE);
}

async function withDbMutation<T>(
  mutator: (db: PersistedDatabase) => Promise<{ db: PersistedDatabase; result: T }> | { db: PersistedDatabase; result: T },
): Promise<T> {
  const prevQueue = globalForStore.__buildxWriteQueue ?? Promise.resolve();
  let release!: () => void;
  const currentLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalForStore.__buildxWriteQueue = prevQueue.then(() => currentLock);

  await prevQueue;
  try {
    const currentDb = await readDbFromDisk();
    const { db: nextDb, result } = await mutator(currentDb);
    nextDb.state = {
      ...nextDb.state,
      hasCustomPassword: Boolean(nextDb.auth?.passwordHash),
    };
    await persistDbToDisk(nextDb);
    return result;
  } finally {
    release();
  }
}

export async function getPublicBuildXState(): Promise<BuildXState> {
  const db = await readDbFromDisk();
  return {
    ...db.state,
    hasCustomPassword: Boolean(db.auth?.passwordHash),
  };
}

export async function resetServerDatabase(): Promise<BuildXState> {
  return withDbMutation((current) => {
    const fresh: PersistedDatabase = {
      state: cloneInitialState(),
      auth: current.auth,
    };
    fresh.state.hasCustomPassword = Boolean(current.auth?.passwordHash);
    if (current.auth?.updatedAt) {
      fresh.state.passwordLastUpdated = current.auth.updatedAt;
    }
    return { db: fresh, result: fresh.state };
  });
}

export async function createStudentRecord(
  input: Omit<Student, 'id' | 'joinedDate' | 'projectsCount'>,
): Promise<{ state: BuildXState; student: Student }> {
  return withDbMutation((db) => {
    const today = new Date().toISOString().slice(0, 10);
    const newStudent: Student = {
      ...input,
      id: `stu-${Date.now()}`,
      studentId: input.studentId.trim().toUpperCase(),
      joinedDate: today,
      projectsCount: 0,
    };
    const prev = db.state;
    const actorCtx = resolveActorContext(prev, { departmentCode: newStudent.departmentCode });
    const nextState: BuildXState = {
      ...prev,
      students: [newStudent, ...prev.students],
      departments: prev.departments.map((d) =>
        d.code === newStudent.departmentCode
          ? { ...d, studentCount: d.studentCount + 1 }
          : d,
      ),
      activities: pushActivity(prev, actorCtx.actor, 'added student', newStudent.name),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Created student account for ${newStudent.name} (${newStudent.studentId})`,
        departmentCode: newStudent.departmentCode,
        affectedEntity: `${newStudent.name} (${newStudent.studentId})`,
      }),
    };
    return { db: { ...db, state: nextState }, result: { state: nextState, student: newStudent } };
  });
}

export async function updateStudentRecord(
  id: string,
  patch: Partial<Student>,
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const target = prev.students.find((s) => s.id === id);
    if (!target) {
      return { db, result: null };
    }
    const actorCtx = resolveActorContext(prev, { departmentCode: target.departmentCode });
    const statusOnly =
      patch.status &&
      Object.keys(patch).length === 1 &&
      patch.status !== target.status;

    const actionText = statusOnly
      ? `marked ${patch.status!.toLowerCase()}`
      : 'updated profile for';

    const auditSummary = statusOnly
      ? `Changed student account ${target.name} (${target.studentId}) status to ${patch.status}`
      : `Updated student profile for ${target.name} (${target.studentId})`;

    const nextState: BuildXState = {
      ...prev,
      students: prev.students.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      activities: pushActivity(prev, actorCtx.actor, actionText, target.name),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: auditSummary,
        departmentCode: patch.departmentCode ?? target.departmentCode,
        affectedEntity: `${target.name} (${target.studentId})`,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function bulkMutateStudents(
  ids: string[],
  operation: { type: 'status'; status: AccountStatus } | { type: 'delete' },
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const idSet = new Set(ids);
    const actorCtx = resolveActorContext(prev);

    if (operation.type === 'status') {
      const nextState: BuildXState = {
        ...prev,
        students: prev.students.map((s) =>
          idSet.has(s.id) ? { ...s, status: operation.status } : s,
        ),
        activities: pushActivity(
          prev,
          actorCtx.actor,
          `set ${ids.length} student(s) to ${operation.status}`,
          'Bulk action',
        ),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Account Updated',
          summary: `Updated ${ids.length} student account(s) status to ${operation.status}`,
          affectedEntity: `${ids.length} Student Accounts`,
        }),
      };
      return { db: { ...db, state: nextState }, result: nextState };
    }

    const removedByDept: Record<string, number> = {};
    for (const s of prev.students) {
      if (idSet.has(s.id)) {
        removedByDept[s.departmentCode] = (removedByDept[s.departmentCode] ?? 0) + 1;
      }
    }
    const nextState: BuildXState = {
      ...prev,
      students: prev.students.filter((s) => !idSet.has(s.id)),
      departments: prev.departments.map((d) =>
        removedByDept[d.code]
          ? { ...d, studentCount: Math.max(0, d.studentCount - removedByDept[d.code]) }
          : d,
      ),
      activities: pushActivity(
        prev,
        actorCtx.actor,
        'removed',
        `${ids.length} student record(s)`,
      ),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Removed ${ids.length} student account(s) from directory`,
        affectedEntity: `${ids.length} Student Accounts`,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function createDepartmentRecord(
  input: Omit<Department, 'id'>,
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const actorCtx = resolveActorContext(prev, { departmentCode: input.code.toUpperCase() });
    const dept: Department = {
      ...input,
      id: `dep-${Date.now()}`,
      code: input.code.trim().toUpperCase(),
    };
    const nextState: BuildXState = {
      ...prev,
      departments: [dept, ...prev.departments],
      activities: pushActivity(prev, actorCtx.actor, 'created department', dept.name),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Created department ${dept.name} (${dept.code})`,
        departmentCode: dept.code,
        affectedEntity: dept.name,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function updateDepartmentRecord(
  id: string,
  input:
    | { mode: 'assign_hod'; hodName: string; hodEmail: string }
    | { mode: 'toggle_status' }
    | { mode: 'patch'; patch: Partial<Department> },
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const dept = prev.departments.find((d) => d.id === id);
    if (!dept) return { db, result: null };
    const actorCtx = resolveActorContext(prev, { departmentCode: dept.code });

    if (input.mode === 'assign_hod') {
      const nextState: BuildXState = {
        ...prev,
        departments: prev.departments.map((d) =>
          d.id === id ? { ...d, hodName: input.hodName, hodEmail: input.hodEmail } : d,
        ),
        activities: pushActivity(
          prev,
          actorCtx.actor,
          `assigned ${input.hodName} as HOD to`,
          dept.name,
        ),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Account Updated',
          summary: `Assigned ${input.hodName} as Head of Department for ${dept.name} (${dept.code})`,
          departmentCode: dept.code,
          affectedEntity: `${dept.name} (${input.hodName})`,
        }),
      };
      return { db: { ...db, state: nextState }, result: nextState };
    }

    if (input.mode === 'toggle_status') {
      const nextStatus = dept.status === 'Active' ? 'Inactive' : 'Active';
      const nextState: BuildXState = {
        ...prev,
        departments: prev.departments.map((d) =>
          d.id === id ? { ...d, status: nextStatus } : d,
        ),
        activities: pushActivity(
          prev,
          actorCtx.actor,
          `marked ${nextStatus.toLowerCase()}`,
          dept.name,
        ),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Account Updated',
          summary: `Changed department ${dept.name} (${dept.code}) status to ${nextStatus}`,
          departmentCode: dept.code,
          affectedEntity: dept.name,
        }),
      };
      return { db: { ...db, state: nextState }, result: nextState };
    }

    const nextState: BuildXState = {
      ...prev,
      departments: prev.departments.map((d) =>
        d.id === id ? { ...d, ...input.patch } : d,
      ),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function createPrincipalRecord(
  input: Omit<Principal, 'id' | 'joinedDate'>,
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const today = new Date().toISOString().slice(0, 10);
    const principal: Principal = {
      ...input,
      id: `pri-${Date.now()}`,
      joinedDate: today,
    };
    const actorCtx = resolveActorContext(prev);
    const nextState: BuildXState = {
      ...prev,
      principals: [principal, ...prev.principals],
      activities: pushActivity(
        prev,
        actorCtx.actor,
        'provisioned principal account for',
        principal.institution,
      ),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Provisioned Principal account for ${principal.name} (${principal.institution})`,
        affectedEntity: `${principal.name} · ${principal.institution}`,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function updatePrincipalRecord(
  id: string,
  input:
    | { mode: 'toggle_active' }
    | { mode: 'password_reset' }
    | { mode: 'patch'; patch: Partial<Principal> },
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const target = prev.principals.find((p) => p.id === id);
    if (!target) return { db, result: null };
    const actorCtx = resolveActorContext(prev);

    if (input.mode === 'toggle_active') {
      const nextActive = !target.active;
      const nextState: BuildXState = {
        ...prev,
        principals: prev.principals.map((p) =>
          p.id === id ? { ...p, active: nextActive } : p,
        ),
        activities: pushActivity(
          prev,
          actorCtx.actor,
          nextActive ? 'enabled principal access for' : 'paused principal access for',
          target.name,
        ),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Access & Roles',
          summary: `${nextActive ? 'Enabled' : 'Paused'} Principal login access for ${target.name}`,
          affectedEntity: target.institution,
        }),
      };
      return { db: { ...db, state: nextState }, result: nextState };
    }

    if (input.mode === 'password_reset') {
      const nextState: BuildXState = {
        ...prev,
        activities: pushActivity(
          prev,
          actorCtx.actor,
          'sent password reset to',
          target.email,
        ),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Email Sent',
          summary: `Sent password reset link to ${target.name} (${target.email})`,
          affectedEntity: target.email,
          recipientsNotified: 1,
        }),
      };
      return { db: { ...db, state: nextState }, result: nextState };
    }

    const nextState: BuildXState = {
      ...prev,
      principals: prev.principals.map((p) =>
        p.id === id ? { ...p, ...input.patch } : p,
      ),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Updated Principal account for ${target.name}`,
        affectedEntity: target.institution,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function deletePrincipalRecord(id: string): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const target = prev.principals.find((p) => p.id === id);
    if (!target) return { db, result: null };
    const actorCtx = resolveActorContext(prev);
    const nextState: BuildXState = {
      ...prev,
      principals: prev.principals.filter((p) => p.id !== id),
      activities: pushActivity(
        prev,
        actorCtx.actor,
        'removed principal account',
        target.name,
      ),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Removed Principal account for ${target.name} (${target.institution})`,
        affectedEntity: target.name,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function applyProjectDecision(
  projectId: string,
  status: ProjectStatus,
  note?: string,
): Promise<{ state: BuildXState; recipientsCount: number; deliveryMode: string } | null> {
  return withDbMutation(async (db) => {
    const prev = db.state;
    const proj = prev.projects.find((p) => p.id === projectId);
    if (!proj) return { db, result: null };

    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, {
      departmentCode: proj.departmentCode,
      projectSupervisor: proj.supervisor,
      studentName: proj.studentName,
    });
    const cleanNote = note?.trim() || undefined;
    const recipients = getProjectAssociatedRecipients(prev, projectId);
    const decisionEmail = buildProjectDecisionEmail({
      projectTitle: proj.title,
      projectCode: proj.code,
      status,
      note: cleanNote,
    });
    const planned = buildRoleFormattedDispatches(recipients, {
      subject: decisionEmail.subject,
      body: decisionEmail.body,
      senderName: prev.settings.email.senderName,
      platformName: prev.settings.general.platformName,
    });

    const relayResult =
      planned.dispatches.length > 0
        ? await dispatchEmailsThroughRelay(
            planned.dispatches,
            decisionEmail.subject,
            prev.settings.email,
          )
        : { deliveryMode: 'server_queue' as const };

    const campaignEntry: EmailCampaignLog | null =
      recipients.length > 0
        ? {
            id: `mail-${Date.now()}`,
            subject: decisionEmail.subject,
            audienceSummary: `${proj.code} Team (${recipients.map((r) => r.name).join(', ')})`,
            recipientCount: recipients.length,
            sentAt: stamp,
            senderEmail: prev.settings.email.senderEmail,
            status: 'Sent',
            deliveryMode: relayResult.deliveryMode,
            sampleRecipients: recipients.slice(0, 3).map((r) => r.email),
            rolePreviews: planned.rolePreviews,
          }
        : null;

    const actionMap: Record<ProjectStatus, AuditActionType> = {
      Approved: 'Approved',
      Rejected: 'Rejected',
      'Revision Required': 'Revision Required',
      'Under Review': 'Under Review',
      Pending: 'Project Updated',
    };

    const sentMailRecord: MailMessage | null =
      recipients.length > 0
        ? {
            id: `msg-sent-${Date.now()}`,
            folder: 'sent',
            fromName: prev.settings.email.senderName,
            fromEmail: prev.settings.email.senderEmail,
            fromRole: actorCtx.actorRole,
            to: recipients.map((r) => ({
              name: r.name,
              email: r.email,
              role: r.role,
              departmentCode: r.departmentCode,
            })),
            subject: decisionEmail.subject,
            body: decisionEmail.body,
            snippet: buildMailSnippet(decisionEmail.body),
            timestamp: stamp,
            read: true,
            starred: false,
            category: 'Project Review',
            projectCode: proj.code,
            recipientCount: recipients.length,
            deliveryMode: relayResult.deliveryMode,
          }
        : null;

    const verifierRole: AuditActorRole =
      actorCtx.actorRole === 'Super Admin' ? 'Super Admin' : 'Admin';
    const verifierActor =
      actorCtx.actorRole === 'HOD' || actorCtx.actorRole === 'Student'
        ? 'Surya'
        : actorCtx.actor;

    const verificationFields =
      status === 'Pending'
        ? {
            verifiedBy: undefined,
            verifiedByRole: undefined,
            verifiedAt: undefined,
            verificationNote: undefined,
          }
        : {
            verifiedBy: verifierActor,
            verifiedByRole: verifierRole,
            verifiedAt: stamp,
            verificationNote: cleanNote,
          };

    const nextState: BuildXState = {
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              status,
              ...verificationFields,
              history: [
                ...p.history,
                {
                  id: `h-${Date.now()}`,
                  action: status,
                  actor: actorCtx.actor,
                  timestamp: stamp,
                  note: cleanNote,
                },
              ],
            }
          : p,
      ),
      emailLogs: campaignEntry ? [campaignEntry, ...prev.emailLogs] : prev.emailLogs,
      mailbox: sentMailRecord ? [sentMailRecord, ...(prev.mailbox ?? [])] : (prev.mailbox ?? []),
      activities: pushActivity(
        prev,
        actorCtx.actor,
        `marked ${status.toLowerCase()}`,
        proj.title,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: actionMap[status],
          summary: `Changed ${proj.title} (${proj.code}) from ${proj.status} to ${status}`,
          projectId: proj.id,
          projectCode: proj.code,
          projectTitle: proj.title,
          departmentCode: proj.departmentCode,
          previousStatus: proj.status,
          newStatus: status,
          reasonOrNote: cleanNote,
          recipientsNotified: recipients.length,
        },
        stamp,
      ),
    };

    return {
      db: { ...db, state: nextState },
      result: {
        state: nextState,
        recipientsCount: recipients.length,
        deliveryMode: relayResult.deliveryMode,
      },
    };
  });
}

export async function appendProjectComment(
  projectId: string,
  text: string,
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const proj = prev.projects.find((p) => p.id === projectId);
    if (!proj) return { db, result: null };
    const trimmed = text.trim();
    if (!trimmed) return { db, result: prev };
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, {
      departmentCode: proj.departmentCode,
      projectSupervisor: proj.supervisor,
      studentName: proj.studentName,
    });
    const nextState: BuildXState = {
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              comments: [
                ...p.comments,
                {
                  id: `c-${Date.now()}`,
                  author: actorCtx.actor,
                  role: actorCtx.actorRole,
                  text: trimmed,
                  timestamp: stamp,
                },
              ],
            }
          : p,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Comment Added',
          summary: `Added review comment on ${proj.title}`,
          projectId: proj.id,
          projectCode: proj.code,
          projectTitle: proj.title,
          departmentCode: proj.departmentCode,
          reasonOrNote: trimmed,
        },
        stamp,
      ),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function updatePlatformSettingsSection<K extends keyof PlatformSettings>(
  section: K,
  data: PlatformSettings[K],
  label: string,
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const actorCtx = resolveActorContext(prev);
    const nextState: BuildXState = {
      ...prev,
      settings: {
        ...prev.settings,
        [section]: data,
      },
      activities: pushActivity(prev, actorCtx.actor, 'updated settings for', label),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Settings Updated',
        summary: `Saved ${label} configuration`,
        affectedEntity: label,
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function sendAndLogEmailCampaign(input: {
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
  return withDbMutation(async (db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const verifiedAttachments = input.attachments ?? [];
    const relayPayloads = await loadAttachmentPayloadsForRelay(verifiedAttachments);
    const planned = buildRoleFormattedDispatches(input.recipients, {
      subject: input.subject,
      body: input.body,
      senderName: prev.settings.email.senderName,
      platformName: prev.settings.general.platformName,
    });

    const relayResult = await dispatchEmailsThroughRelay(
      planned.dispatches,
      input.subject.trim(),
      prev.settings.email,
      relayPayloads,
    );

    const entry: EmailCampaignLog = {
      id: `mail-${Date.now()}`,
      subject: input.subject.trim(),
      audienceSummary: input.audienceSummary,
      recipientCount: input.recipients.length,
      sentAt: stamp,
      senderEmail: prev.settings.email.senderEmail,
      status: 'Sent',
      deliveryMode: relayResult.deliveryMode,
      sampleRecipients: input.recipients.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
      rolePreviews: planned.rolePreviews,
    };

    const sentMailRecord: MailMessage = {
      id: `msg-sent-${Date.now()}`,
      folder: 'sent',
      fromName: prev.settings.email.senderName,
      fromEmail: prev.settings.email.senderEmail,
      fromRole: actorCtx.actorRole,
      to: input.recipients.map((r) => ({
        name: r.name,
        email: r.email,
        role: r.role,
        departmentCode: r.departmentCode,
      })),
      subject: input.subject.trim(),
      body: input.body.trim(),
      snippet: buildMailSnippet(input.body),
      timestamp: stamp,
      read: true,
      starred: false,
      category: input.recipients.length > 5 ? 'Bulk Broadcast' : 'Direct Email',
      recipientCount: input.recipients.length,
      deliveryMode: relayResult.deliveryMode,
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
    };

    const attachmentNote =
      verifiedAttachments.length > 0
        ? ` · ${verifiedAttachments.length} attachment(s)`
        : '';

    const nextState: BuildXState = {
      ...prev,
      emailLogs: [entry, ...prev.emailLogs],
      mailbox: [sentMailRecord, ...(prev.mailbox ?? [])],
      activities: pushActivity(
        prev,
        actorCtx.actor,
        `sent bulk email to ${input.recipients.length} recipients:`,
        entry.subject,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Email Sent',
          summary: `Sent formal email "${entry.subject}" (${input.audienceSummary}${attachmentNote})`,
          recipientsNotified: input.recipients.length,
          affectedEntity: entry.subject,
        },
        stamp,
      ),
    };
    return {
      db: { ...db, state: nextState },
      result: { state: nextState, deliveryNote: relayResult.note },
    };
  });
}

export async function markNotificationsReadOnServer(id?: string): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const nextState: BuildXState = {
      ...prev,
      notifications: prev.notifications.map((n) =>
        !id || n.id === id ? { ...n, read: true } : n,
      ),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function switchRolePreviewOnServer(roleId: RoleId): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const nextState: BuildXState = {
      ...prev,
      activeRolePreview: roleId,
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function recordSignOutEvent(): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const actorCtx = resolveActorContext(prev);
    const nextState: BuildXState = {
      ...prev,
      activities: pushActivity(prev, actorCtx.actor, 'signed out of', 'Admin Console'),
      auditLogs: pushAuditLog(prev, {
        ...actorCtx,
        action: 'Access & Roles',
        summary: `Signed out of ${prev.settings.general.platformName} console session`,
        affectedEntity: 'Console Session',
      }),
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function updateAdminPasswordOnServer(newPassword: string): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const { salt, hash } = hashPassword(newPassword);

    const nextState: BuildXState = {
      ...prev,
      passwordLastUpdated: stamp,
      hasCustomPassword: true,
      activities: pushActivity(prev, actorCtx.actor, 'updated password for', 'Admin account'),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Access & Roles',
          summary: `Changed account password for ${actorCtx.actor}`,
          affectedEntity: 'Account Credentials',
        },
        stamp,
      ),
    };
    return {
      db: {
        state: nextState,
        auth: {
          passwordHash: hash,
          passwordSalt: salt,
          updatedAt: stamp,
        },
      },
      result: nextState,
    };
  });
}

export async function verifySignInPassword(password?: string): Promise<{
  ok: boolean;
  requiresPassword: boolean;
  error?: string;
}> {
  const db = await readDbFromDisk();
  if (!db.auth?.passwordHash) {
    return { ok: true, requiresPassword: false };
  }
  if (!password) {
    return {
      ok: false,
      requiresPassword: true,
      error: 'Enter your updated admin password to sign back in.',
    };
  }
  const valid = verifyPassword(password, db.auth.passwordSalt, db.auth.passwordHash);
  if (!valid) {
    return {
      ok: false,
      requiresPassword: true,
      error: 'Incorrect password. Please try again.',
    };
  }
  return { ok: true, requiresPassword: true };
}

export async function saveOrUpdateDraftOnServer(input: {
  draftId?: string;
  to: MailRecipientRef[];
  subject: string;
  body: string;
  projectCode?: string;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ state: BuildXState; draft: MailMessage }> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const existing = input.draftId
      ? (prev.mailbox ?? []).find((m) => m.id === input.draftId && m.folder === 'drafts')
      : undefined;
    const verifiedAttachments = input.attachments ?? [];

    const draft: MailMessage = {
      id: existing ? existing.id : `msg-draft-${Date.now()}`,
      folder: 'drafts',
      fromName: prev.settings.email.senderName,
      fromEmail: prev.settings.email.senderEmail,
      fromRole: actorCtx.actorRole,
      to: input.to,
      subject: input.subject.trim() || '(no subject)',
      body: input.body,
      snippet: buildMailSnippet(input.body),
      timestamp: stamp,
      read: true,
      starred: existing?.starred ?? false,
      category: 'Draft',
      projectCode: input.projectCode ?? existing?.projectCode,
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
    };

    const rest = (prev.mailbox ?? []).filter((m) => m.id !== draft.id);
    const nextState: BuildXState = {
      ...prev,
      mailbox: [draft, ...rest],
    };

    return { db: { ...db, state: nextState }, result: { state: nextState, draft } };
  });
}

export async function sendMailComposeOnServer(input: {
  draftId?: string;
  to: MailRecipientRef[];
  subject: string;
  body: string;
  inReplyToId?: string;
  category?: string;
  projectCode?: string;
  attachments?: EmailAttachmentMeta[];
}): Promise<{ state: BuildXState; message: MailMessage; deliveryNote: string }> {
  return withDbMutation(async (db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const verifiedAttachments = input.attachments ?? [];
    const relayPayloads = await loadAttachmentPayloadsForRelay(verifiedAttachments);
    const recipientsForDispatch = input.to.map((r) => ({
      name: r.name,
      email: r.email,
      role: (r.role ?? 'Custom') as 'Student' | 'HOD' | 'Principal' | 'Custom',
      departmentCode: r.departmentCode,
    }));

    const planned = buildRoleFormattedDispatches(recipientsForDispatch, {
      subject: input.subject.trim(),
      body: input.body.trim(),
      senderName: prev.settings.email.senderName,
      platformName: prev.settings.general.platformName,
    });

    const relayResult = await dispatchEmailsThroughRelay(
      planned.dispatches,
      input.subject.trim(),
      prev.settings.email,
      relayPayloads,
    );

    const message: MailMessage = {
      id: `msg-sent-${Date.now()}`,
      folder: 'sent',
      fromName: prev.settings.email.senderName,
      fromEmail: prev.settings.email.senderEmail,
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

    const audienceSummary =
      input.to.length === 1
        ? `${input.to[0].name} <${input.to[0].email}>`
        : `${input.to.length} recipients (${input.to
            .slice(0, 2)
            .map((r) => r.name)
            .join(', ')}${input.to.length > 2 ? ` +${input.to.length - 2}` : ''})`;

    const logEntry: EmailCampaignLog = {
      id: `mail-${Date.now()}`,
      subject: message.subject,
      audienceSummary,
      recipientCount: input.to.length,
      sentAt: stamp,
      senderEmail: prev.settings.email.senderEmail,
      status: 'Sent',
      deliveryMode: relayResult.deliveryMode,
      sampleRecipients: input.to.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
      rolePreviews: planned.rolePreviews,
    };

    const attachmentNote =
      verifiedAttachments.length > 0
        ? ` · ${verifiedAttachments.length} attachment(s)`
        : '';

    const withoutSourceDraft = (prev.mailbox ?? []).filter((m) => m.id !== input.draftId);
    const nextState: BuildXState = {
      ...prev,
      mailbox: [message, ...withoutSourceDraft],
      emailLogs: [logEntry, ...prev.emailLogs],
      activities: pushActivity(
        prev,
        actorCtx.actor,
        `sent email to ${input.to.length} recipient(s):`,
        message.subject,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Email Sent',
          summary: `Sent email "${message.subject}" to ${audienceSummary}${attachmentNote}`,
          recipientsNotified: input.to.length,
          affectedEntity: message.subject,
        },
        stamp,
      ),
    };

    return {
      db: { ...db, state: nextState },
      result: { state: nextState, message, deliveryNote: relayResult.note },
    };
  });
}

export type SingleMailAction =
  | 'mark_read'
  | 'mark_unread'
  | 'toggle_star'
  | 'move_to_trash'
  | 'restore'
  | 'delete_forever';

export async function mutateSingleMailOnServer(
  id: string,
  action: SingleMailAction,
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const mailbox = prev.mailbox ?? [];
    const target = mailbox.find((m) => m.id === id);
    if (!target) return { db, result: null };

    const actorCtx = resolveActorContext(prev);
    let nextMailbox: MailMessage[];
    let nextAudit = prev.auditLogs;

    if (action === 'delete_forever') {
      nextMailbox = mailbox.filter((m) => m.id !== id);
      nextAudit = pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Permanently deleted email "${target.subject}"`,
        affectedEntity: target.subject,
      });
    } else {
      nextMailbox = mailbox.map((m) => {
        if (m.id !== id) return m;
        if (action === 'mark_read') return { ...m, read: true };
        if (action === 'mark_unread') return { ...m, read: false };
        if (action === 'toggle_star') return { ...m, starred: !m.starred };
        if (action === 'move_to_trash') {
          if (m.folder === 'trash') return m;
          return {
            ...m,
            originalFolder: m.folder,
            folder: 'trash',
          };
        }
        // restore
        if (m.folder !== 'trash') return m;
        return {
          ...m,
          folder: m.originalFolder ?? 'inbox',
          originalFolder: undefined,
        };
      });
    }

    const nextState: BuildXState = {
      ...prev,
      mailbox: nextMailbox,
      auditLogs: nextAudit,
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export type BulkMailAction =
  | 'mark_read'
  | 'mark_unread'
  | 'star'
  | 'unstar'
  | 'move_to_trash'
  | 'restore'
  | 'delete_forever'
  | 'empty_trash';

export async function bulkMutateMailOnServer(
  ids: string[],
  action: BulkMailAction,
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const mailbox = prev.mailbox ?? [];
    const idSet = new Set(ids);
    const actorCtx = resolveActorContext(prev);

    let nextMailbox: MailMessage[];
    let nextAudit = prev.auditLogs;

    if (action === 'empty_trash') {
      const removedCount = mailbox.filter((m) => m.folder === 'trash').length;
      nextMailbox = mailbox.filter((m) => m.folder !== 'trash');
      if (removedCount > 0) {
        nextAudit = pushAuditLog(prev, {
          ...actorCtx,
          action: 'Account Updated',
          summary: `Emptied Trash folder (${removedCount} email(s) permanently deleted)`,
          affectedEntity: 'Email Trash',
        });
      }
    } else if (action === 'delete_forever') {
      nextMailbox = mailbox.filter((m) => !idSet.has(m.id));
      nextAudit = pushAuditLog(prev, {
        ...actorCtx,
        action: 'Account Updated',
        summary: `Permanently deleted ${ids.length} email(s) from mailbox`,
        affectedEntity: 'Email Trash',
      });
    } else {
      nextMailbox = mailbox.map((m) => {
        if (!idSet.has(m.id)) return m;
        if (action === 'mark_read') return { ...m, read: true };
        if (action === 'mark_unread') return { ...m, read: false };
        if (action === 'star') return { ...m, starred: true };
        if (action === 'unstar') return { ...m, starred: false };
        if (action === 'move_to_trash') {
          if (m.folder === 'trash') return m;
          return { ...m, originalFolder: m.folder, folder: 'trash' };
        }
        // restore
        if (m.folder !== 'trash') return m;
        return { ...m, folder: m.originalFolder ?? 'inbox', originalFolder: undefined };
      });
    }

    const nextState: BuildXState = {
      ...prev,
      mailbox: nextMailbox,
      auditLogs: nextAudit,
    };
    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function createEmailTemplateOnServer(input: {
  title: string;
  category: EmailTemplateCategory;
  description: string;
  subject: string;
  body: string;
}): Promise<{ state: BuildXState; template: EmailTemplate }> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const template: EmailTemplate = {
      id: `tpl-${Date.now()}`,
      title: input.title.trim(),
      category: input.category,
      description: input.description.trim(),
      subject: input.subject.trim(),
      body: input.body.trim(),
      createdAt: stamp,
      updatedAt: stamp,
      createdBy: actorCtx.actor,
    };

    const nextState: BuildXState = {
      ...prev,
      emailTemplates: [template, ...(prev.emailTemplates ?? [])],
      activities: pushActivity(
        prev,
        actorCtx.actor,
        'created email template',
        template.title,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Email Sent',
          summary: `Created email template "${template.title}" (${template.category})`,
          affectedEntity: template.title,
        },
        stamp,
      ),
    };

    return { db: { ...db, state: nextState }, result: { state: nextState, template } };
  });
}

export async function deleteEmailTemplateOnServer(id: string): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const existing = prev.emailTemplates ?? [];
    const target = existing.find((t) => t.id === id);
    if (!target) return { db, result: null };

    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev);
    const nextState: BuildXState = {
      ...prev,
      emailTemplates: existing.filter((t) => t.id !== id),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Settings Updated',
          summary: `Deleted email template "${target.title}"`,
          affectedEntity: target.title,
        },
        stamp,
      ),
    };

    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export interface CampusEventUpsertPayload {
  title: string;
  category: string;
  description: string;
  departmentCode: string;
  hostingClub: string;
  collaboratingClubs: string[];
  facilitators: EventFacilitator[];
  venue: string;
  capacity: number;
  startAt: string;
  endAt: string;
  status: CampusEventStatus;
  bannerImageId?: string;
  bannerImageUrl?: string;
  bannerFileName?: string;
}

function sanitizeEventCollaboratingClubs(clubs: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of clubs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned;
}

function sanitizeEventFacilitators(facilitators: EventFacilitator[]): EventFacilitator[] {
  return facilitators
    .filter((f) => f && f.name && f.name.trim())
    .map((f, idx) => ({
      id: f.id?.trim() || `fac-${Date.now()}-${idx}`,
      name: f.name.trim(),
      role: f.role?.trim() || 'Facilitator',
      departmentCode: f.departmentCode?.trim().toUpperCase() || 'CAMPUS',
      email: f.email?.trim() || undefined,
    }));
}

async function resolveSafeBannerFields(input: {
  bannerImageId?: string;
  bannerImageUrl?: string;
  bannerFileName?: string;
}): Promise<{
  bannerImageId?: string;
  bannerImageUrl?: string;
  bannerFileName?: string;
}> {
  if (input.bannerImageId && isValidEventBannerId(input.bannerImageId)) {
    const meta = await readStoredEventBannerMeta(input.bannerImageId);
    if (meta) {
      return {
        bannerImageId: meta.id,
        bannerImageUrl: `/api/events/banner/${encodeURIComponent(meta.id)}`,
        bannerFileName: meta.fileName,
      };
    }
  }
  if (
    input.bannerImageUrl &&
    input.bannerImageUrl.startsWith('/images/events/') &&
    !input.bannerImageUrl.includes('..')
  ) {
    return {
      bannerImageUrl: input.bannerImageUrl,
      bannerFileName: input.bannerFileName?.trim() || undefined,
    };
  }
  return {};
}

export async function createCampusEventOnServer(
  input: CampusEventUpsertPayload,
): Promise<{ state: BuildXState; event: CampusEvent }> {
  const resolvedBanner = await resolveSafeBannerFields(input);

  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, {
      departmentCode: input.departmentCode,
    });

    const newEvent: CampusEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: input.title.trim(),
      category: input.category.trim(),
      description: input.description.trim(),
      departmentCode: input.departmentCode.trim().toUpperCase(),
      hostingClub: input.hostingClub.trim(),
      collaboratingClubs: sanitizeEventCollaboratingClubs(input.collaboratingClubs),
      facilitators: sanitizeEventFacilitators(input.facilitators),
      venue: input.venue.trim(),
      capacity: input.capacity,
      startAt: input.startAt.trim(),
      endAt: input.endAt.trim(),
      status: input.status,
      ...resolvedBanner,
      createdBy: actorCtx.actor,
      createdAt: stamp,
      updatedAt: stamp,
    };

    const actionVerb = newEvent.status === 'Draft' ? 'saved event draft:' : 'created event:';

    const nextState: BuildXState = {
      ...prev,
      events: [newEvent, ...(prev.events ?? [])],
      activities: pushActivity(prev, actorCtx.actor, actionVerb, newEvent.title),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Event Created',
          departmentCode: newEvent.departmentCode,
          summary: `${
            newEvent.status === 'Draft' ? 'Saved draft event' : 'Published event'
          } "${newEvent.title}" hosted by ${newEvent.hostingClub} (${newEvent.startAt} – ${newEvent.endAt})`,
          affectedEntity: newEvent.title,
        },
        stamp,
      ),
    };

    return { db: { ...db, state: nextState }, result: { state: nextState, event: newEvent } };
  });
}

export async function updateCampusEventOnServer(
  id: string,
  patch: Partial<CampusEventUpsertPayload> & { clearBanner?: boolean },
): Promise<{ state: BuildXState; event: CampusEvent } | null> {
  let resolvedBanner:
    | {
        bannerImageId?: string;
        bannerImageUrl?: string;
        bannerFileName?: string;
      }
    | undefined;

  if (!patch.clearBanner && (patch.bannerImageId !== undefined || patch.bannerImageUrl !== undefined)) {
    resolvedBanner = await resolveSafeBannerFields({
      bannerImageId: patch.bannerImageId,
      bannerImageUrl: patch.bannerImageUrl,
      bannerFileName: patch.bannerFileName,
    });
  }

  let orphanedBannerId: string | null = null;

  const result = await withDbMutation((db) => {
    const prev = db.state;
    const existingList = prev.events ?? [];
    const target = existingList.find((e) => e.id === id);
    if (!target) return { db, result: null };

    const stamp = formatNowTimestamp();
    const nextDeptCode = (patch.departmentCode ?? target.departmentCode).trim().toUpperCase();
    const actorCtx = resolveActorContext(prev, {
      departmentCode: nextDeptCode,
    });

    const nextBannerFields = patch.clearBanner
      ? { bannerImageId: undefined, bannerImageUrl: undefined, bannerFileName: undefined }
      : resolvedBanner !== undefined
        ? {
            bannerImageId: resolvedBanner.bannerImageId,
            bannerImageUrl: resolvedBanner.bannerImageUrl,
            bannerFileName: resolvedBanner.bannerFileName,
          }
        : {
            bannerImageId: target.bannerImageId,
            bannerImageUrl: target.bannerImageUrl,
            bannerFileName: target.bannerFileName,
          };

    if (
      target.bannerImageId &&
      target.bannerImageId !== nextBannerFields.bannerImageId
    ) {
      const stillReferencedElsewhere = existingList.some(
        (e) => e.id !== id && e.bannerImageId === target.bannerImageId,
      );
      if (!stillReferencedElsewhere) {
        orphanedBannerId = target.bannerImageId;
      }
    }

    const updatedEvent: CampusEvent = {
      ...target,
      title: patch.title !== undefined ? patch.title.trim() : target.title,
      category: patch.category !== undefined ? patch.category.trim() : target.category,
      description:
        patch.description !== undefined ? patch.description.trim() : target.description,
      departmentCode: nextDeptCode,
      hostingClub:
        patch.hostingClub !== undefined ? patch.hostingClub.trim() : target.hostingClub,
      collaboratingClubs:
        patch.collaboratingClubs !== undefined
          ? sanitizeEventCollaboratingClubs(patch.collaboratingClubs)
          : target.collaboratingClubs,
      facilitators:
        patch.facilitators !== undefined
          ? sanitizeEventFacilitators(patch.facilitators)
          : target.facilitators,
      venue: patch.venue !== undefined ? patch.venue.trim() : target.venue,
      capacity: patch.capacity !== undefined ? patch.capacity : target.capacity,
      startAt: patch.startAt !== undefined ? patch.startAt.trim() : target.startAt,
      endAt: patch.endAt !== undefined ? patch.endAt.trim() : target.endAt,
      status: patch.status !== undefined ? patch.status : target.status,
      ...nextBannerFields,
      updatedAt: stamp,
    };

    const scheduleChanged =
      updatedEvent.startAt !== target.startAt || updatedEvent.endAt !== target.endAt;
    const bannerChanged =
      updatedEvent.bannerImageId !== target.bannerImageId ||
      updatedEvent.bannerImageUrl !== target.bannerImageUrl;
    const publishedNow = target.status === 'Draft' && updatedEvent.status === 'Published';

    const changeNote = publishedNow
      ? `Published draft event "${updatedEvent.title}"`
      : bannerChanged && nextBannerFields.bannerImageUrl
        ? `Updated event banner for "${updatedEvent.title}"`
        : scheduleChanged
          ? `Adjusted event schedule for "${updatedEvent.title}" (${updatedEvent.startAt} – ${updatedEvent.endAt})`
          : `Updated event "${updatedEvent.title}"`;

    const nextState: BuildXState = {
      ...prev,
      events: existingList.map((e) => (e.id === id ? updatedEvent : e)),
      activities: pushActivity(prev, actorCtx.actor, 'updated event:', updatedEvent.title),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Event Updated',
          departmentCode: updatedEvent.departmentCode,
          summary: changeNote,
          affectedEntity: updatedEvent.title,
        },
        stamp,
      ),
    };

    return {
      db: { ...db, state: nextState },
      result: { state: nextState, event: updatedEvent },
    };
  });

  if (orphanedBannerId) {
    await deleteStoredEventBanner(orphanedBannerId);
  }

  return result;
}

export async function deleteCampusEventOnServer(id: string): Promise<BuildXState | null> {
  let orphanedBannerId: string | null = null;

  const result = await withDbMutation((db) => {
    const prev = db.state;
    const existingList = prev.events ?? [];
    const target = existingList.find((e) => e.id === id);
    if (!target) return { db, result: null };

    const remaining = existingList.filter((e) => e.id !== id);
    if (
      target.bannerImageId &&
      !remaining.some((e) => e.bannerImageId === target.bannerImageId)
    ) {
      orphanedBannerId = target.bannerImageId;
    }

    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, {
      departmentCode: target.departmentCode,
    });

    const nextState: BuildXState = {
      ...prev,
      events: remaining,
      activities: pushActivity(
        prev,
        actorCtx.actor,
        target.status === 'Draft' ? 'deleted event draft:' : 'deleted event:',
        target.title,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Event Deleted',
          departmentCode: target.departmentCode,
          summary: `Deleted ${target.status === 'Draft' ? 'draft ' : ''}event "${target.title}" (${target.hostingClub})`,
          affectedEntity: target.title,
        },
        stamp,
      ),
    };

    return { db: { ...db, state: nextState }, result: nextState };
  });

  if (orphanedBannerId) {
    await deleteStoredEventBanner(orphanedBannerId);
  }

  return result;
}

