import {
  buildMailSnippet,
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  getProjectAssociatedRecipients,
} from '@/lib/analytics';
import { getUserRecordById, getUserRecordByIdentifier, stripUserSecrets } from '@/lib/auth';
import { hashPassword, verifyPassword } from '@/lib/auth-crypto';
import { getDb, resolveDatabaseLocation, seedInitialTickets, syncSeedUsersIntoDb } from '@/lib/db';
import { loadAttachmentPayloadsForRelay } from '@/lib/email-attachments';
import { dispatchEmailsThroughRelay } from '@/lib/email-transport';
import { isStudentAssociatedWithProject, roleIdToAuditRole } from '@/lib/permissions';
import {
  sanitizePrincipalForViewer,
  sanitizeStudentForViewer,
  sanitizeUserAccountForViewer,
} from '@/lib/privacy';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import {
  ensureLinkedProjectReviewTicketSync,
  getTicketSummaryStatsForUser,
  recordProjectRevisionOnLinkedTicket,
  syncProjectCommentToLinkedTicket,
  syncProjectDecisionToLinkedTicket,
} from '@/lib/tickets';
import type {
  AccountStatus,
  AuditActionType,
  AuditActorRole,
  AuditLogEntry,
  AuditLogScope,
  BuildXState,
  Department,
  EmailAttachmentMeta,
  EmailCampaignLog,
  EmailTemplate,
  EmailTemplateCategory,
  EventSummaryStats,
  MailMessage,
  MailRecipientRef,
  NotificationItem,
  PlatformSettings,
  Principal,
  ProjectDocument,
  ProjectStatus,
  ProjectSubmission,
  RoleId,
  Student,
  TicketRecord,
  UserAccount,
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

const globalForStore = globalThis as unknown as {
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
  actorUser?: UserAccount | null,
): { actor: string; actorRole: AuditActorRole; scope: AuditLogScope } {
  if (actorUser) {
    const actorRole = roleIdToAuditRole(actorUser.role);
    const scope: AuditLogScope =
      actorUser.role === 'student'
        ? 'student'
        : actorUser.role === 'principal' || actorUser.role === 'hod'
          ? 'principal_hod'
          : 'admin';
    return {
      actor: actorUser.name,
      actorRole,
      scope,
    };
  }
  const fallbackSuper = getUserRecordById('usr-super-1');
  if (fallbackSuper) {
    return { actor: fallbackSuper.name, actorRole: 'Super Admin', scope: 'admin' };
  }
  void context;
  void state;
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
  const db = getDb();
  const row = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('buildx_state') as { value_json: string } | undefined;

  const superAdminRow = getUserRecordById('usr-super-1');
  const auth: StoredAuthRecord | undefined =
    superAdminRow?.passwordHash && superAdminRow?.passwordSalt
      ? {
          passwordHash: superAdminRow.passwordHash,
          passwordSalt: superAdminRow.passwordSalt,
          updatedAt: superAdminRow.createdAt,
        }
      : undefined;

  if (row) {
    const parsed = JSON.parse(row.value_json) as Partial<BuildXState>;
    const initialFallback = cloneInitialState();
    return {
      state: {
        ...initialFallback,
        ...parsed,
        mailbox: Array.isArray(parsed.mailbox) ? parsed.mailbox : initialFallback.mailbox,
        emailTemplates: Array.isArray(parsed.emailTemplates)
          ? parsed.emailTemplates
          : initialFallback.emailTemplates,
        roles: INITIAL_BUILDX_STATE.roles,
        settings: {
          ...INITIAL_BUILDX_STATE.settings,
          ...(parsed.settings ?? {}),
        },
        hasCustomPassword: Boolean(auth?.passwordHash),
      },
      auth,
    };
  }

  const seededState = cloneInitialState();
  db.prepare('INSERT OR REPLACE INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
    'buildx_state',
    JSON.stringify(seededState),
    formatNowTimestamp(),
  );
  return { state: seededState, auth };
}

async function persistDbToDisk(persisted: PersistedDatabase): Promise<void> {
  const db = getDb();
  db.prepare('INSERT OR REPLACE INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
    'buildx_state',
    JSON.stringify(persisted.state),
    formatNowTimestamp(),
  );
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

function getQuickEventStatsSnapshot(): EventSummaryStats {
  const sqlite = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const evRow = sqlite
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status IN ('Published', 'Ongoing') AND event_date >= ? THEN 1 ELSE 0 END) AS upcoming,
         SUM(CASE WHEN status = 'Published' THEN 1 ELSE 0 END) AS published,
         SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled
       FROM events`,
    )
    .get(today) as {
      total: number | null;
      upcoming: number | null;
      published: number | null;
      completed: number | null;
      cancelled: number | null;
    };
  const regRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS cnt FROM event_registrations WHERE status IN ('Confirmed', 'Pending Approval')`,
    )
    .get() as { cnt: number | null };
  const taskRow = sqlite
    .prepare(
      `SELECT
         SUM(CASE WHEN status != 'Completed' THEN 1 ELSE 0 END) AS open_cnt,
         SUM(CASE WHEN status != 'Completed' AND due_date < ? THEN 1 ELSE 0 END) AS overdue_cnt
       FROM event_tasks`,
    )
    .get(today) as { open_cnt: number | null; overdue_cnt: number | null };
  const certRow = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM certificates WHERE validity_status = 'Valid'`)
    .get() as { cnt: number | null };

  return {
    totalEvents: Number(evRow?.total ?? 0),
    upcomingEvents: Number(evRow?.upcoming ?? 0),
    publishedEvents: Number(evRow?.published ?? 0),
    activeRegistrations: Number(regRow?.cnt ?? 0),
    completedEvents: Number(evRow?.completed ?? 0),
    cancelledEvents: Number(evRow?.cancelled ?? 0),
    openTasks: Number(taskRow?.open_cnt ?? 0),
    overdueTasks: Number(taskRow?.overdue_cnt ?? 0),
    certificatesIssued: Number(certRow?.cnt ?? 0),
  };
}

function buildPublicStateEnvelope(
  rawState: BuildXState,
  currentUser?: UserAccount | null,
): BuildXState {
  const resolvedUser =
    currentUser ??
    (() => {
      const row = getUserRecordById('usr-super-1');
      return row ? stripUserSecrets(row) : undefined;
    })();

  const storageHealth = resolveDatabaseLocation();
  const ticketStats = resolvedUser ? getTicketSummaryStatsForUser(resolvedUser) : undefined;
  const eventStats = getQuickEventStatsSnapshot();
  const orgRow = getDb().prepare('SELECT COUNT(*) AS cnt FROM organizations').get() as
    | { cnt: number }
    | undefined;
  const organizationsCount = Number(orgRow?.cnt ?? 0);

  if (resolvedUser?.role === 'organization_lead' || resolvedUser?.role === 'domain_lead') {
    const ownNotifications = rawState.notifications.filter(
      (n) =>
        n.targetRoute.startsWith('/organizations') ||
        n.targetRoute.startsWith('/events') ||
        n.targetRoute.startsWith('/tickets'),
    );
    return {
      ...rawState,
      students: [],
      projects: [],
      principals: [],
      emailLogs: [],
      emailTemplates: [],
      mailbox: [],
      auditLogs: [],
      activities: [],
      notifications: ownNotifications,
      hasCustomPassword: Boolean(resolvedUser.hasPassword),
      currentUser: sanitizeUserAccountForViewer(resolvedUser, resolvedUser, { allowOwn: true }),
      ticketStats,
      eventStats,
      organizationsCount,
      storageHealth,
    };
  }

  if (resolvedUser?.role === 'student') {
    const ownStudents = rawState.students
      .filter(
        (s) =>
          s.email.toLowerCase() === resolvedUser.email.toLowerCase() ||
          (resolvedUser.studentId &&
            s.studentId.toLowerCase() === resolvedUser.studentId.toLowerCase()),
      )
      .map((s) => sanitizeStudentForViewer(s, resolvedUser));
    const ownProjects = rawState.projects.filter((p) =>
      isStudentAssociatedWithProject(resolvedUser, p),
    );
    const ownNotifications = rawState.notifications.filter(
      (n) =>
        n.targetRoute.startsWith('/tickets') ||
        n.targetRoute.startsWith('/projects') ||
        n.targetRoute.startsWith('/events'),
    );
    return {
      ...rawState,
      students: ownStudents,
      projects: ownProjects,
      principals: [],
      emailLogs: [],
      emailTemplates: [],
      mailbox: [],
      auditLogs: [],
      activities: [],
      notifications: ownNotifications,
      hasCustomPassword: Boolean(resolvedUser.hasPassword),
      currentUser: sanitizeUserAccountForViewer(resolvedUser, resolvedUser, { allowOwn: true }),
      ticketStats,
      eventStats,
      organizationsCount,
      storageHealth,
    };
  }

  return {
    ...rawState,
    students: rawState.students.map((s) => sanitizeStudentForViewer(s, resolvedUser)),
    principals: rawState.principals.map((p) => sanitizePrincipalForViewer(p, resolvedUser)),
    hasCustomPassword: Boolean(resolvedUser?.hasPassword ?? rawState.hasCustomPassword),
    currentUser: resolvedUser
      ? sanitizeUserAccountForViewer(resolvedUser, resolvedUser, { allowOwn: true })
      : undefined,
    ticketStats,
    eventStats,
    organizationsCount,
    storageHealth,
  };
}

export async function getPublicBuildXState(currentUser?: UserAccount | null): Promise<BuildXState> {
  const db = getDb();
  void db;
  const persisted = await readDbFromDisk();
  return buildPublicStateEnvelope(
    {
      ...persisted.state,
      hasCustomPassword: Boolean(persisted.auth?.passwordHash),
    },
    currentUser,
  );
}

export async function resetServerDatabase(): Promise<BuildXState> {
  return withDbMutation((current) => {
    const db = getDb();
    const freshState = cloneInitialState();
    db.exec(`
      DELETE FROM ticket_email_deliveries;
      DELETE FROM ticket_assignment_history;
      DELETE FROM ticket_activities;
      DELETE FROM ticket_attachments;
      DELETE FROM ticket_messages;
      DELETE FROM tickets;
      DELETE FROM ticket_counters;
    `);
    syncSeedUsersIntoDb(db, freshState);
    seedInitialTickets(db, freshState);

    const fresh: PersistedDatabase = {
      state: freshState,
      auth: current.auth,
    };
    fresh.state.hasCustomPassword = Boolean(current.auth?.passwordHash);
    if (current.auth?.updatedAt) {
      fresh.state.passwordLastUpdated = current.auth.updatedAt;
    }
    return { db: fresh, result: buildPublicStateEnvelope(fresh.state) };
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
  actorUser?: UserAccount | null,
): Promise<{
  state: BuildXState;
  recipientsCount: number;
  deliveryMode: string;
  linkedTicket?: TicketRecord;
} | null> {
  return withDbMutation(async (db) => {
    const prev = db.state;
    const proj = prev.projects.find((p) => p.id === projectId);
    if (!proj) return { db, result: null };

    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(
      prev,
      {
        departmentCode: proj.departmentCode,
        projectSupervisor: proj.supervisor,
        studentName: proj.studentName,
      },
      actorUser,
    );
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

    const sqlite = getDb();
    const resolvedUser: UserAccount =
      actorUser ??
      stripUserSecrets(
        getUserRecordById('usr-super-1') ?? {
          id: 'usr-super-1',
          name: 'Surya',
          email: 'surya@buildx.edu',
          role: 'super_admin',
          active: true,
          createdAt: stamp,
        },
      );
    const linkedTicket = syncProjectDecisionToLinkedTicket(
      sqlite,
      proj,
      status,
      cleanNote,
      resolvedUser,
    );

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
        state: buildPublicStateEnvelope(nextState, actorUser),
        recipientsCount: recipients.length,
        deliveryMode: relayResult.deliveryMode,
        linkedTicket,
      },
    };
  });
}

export async function appendProjectComment(
  projectId: string,
  text: string,
  actorUser?: UserAccount | null,
): Promise<BuildXState | null> {
  return withDbMutation((db) => {
    const prev = db.state;
    const proj = prev.projects.find((p) => p.id === projectId);
    if (!proj) return { db, result: null };
    const trimmed = text.trim();
    if (!trimmed) return { db, result: buildPublicStateEnvelope(prev, actorUser) };
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(
      prev,
      {
        departmentCode: proj.departmentCode,
        projectSupervisor: proj.supervisor,
        studentName: proj.studentName,
      },
      actorUser,
    );

    const sqlite = getDb();
    const resolvedUser: UserAccount =
      actorUser ??
      stripUserSecrets(
        getUserRecordById('usr-super-1') ?? {
          id: 'usr-super-1',
          name: 'Surya',
          email: 'surya@buildx.edu',
          role: 'super_admin',
          active: true,
          createdAt: stamp,
        },
      );
    syncProjectCommentToLinkedTicket(sqlite, proj, trimmed, resolvedUser);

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
    return {
      db: { ...db, state: nextState },
      result: buildPublicStateEnvelope(nextState, actorUser),
    };
  });
}

export async function createProjectSubmissionOnServer(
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
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const today = new Date().toISOString().slice(0, 10);
    const nextNum = prev.projects.length + 1;
    const code = `PR${nextNum}`;
    const dept = prev.departments.find((d) => d.code === input.departmentCode);
    const studentName = actorUser.role === 'student' ? actorUser.name : actorUser.name;
    const studentId = actorUser.studentId ?? `BX2026${input.departmentCode.slice(0, 2)}${String(100 + nextNum)}`;

    const doc: ProjectDocument = {
      id: `doc-${Date.now()}`,
      name: input.documentName?.trim() || `${code}_Project_Report.pdf`,
      sizeLabel: '2.4 MB',
      pages: 24,
      summary: input.documentSummary?.trim() || input.abstract.trim().slice(0, 220),
    };

    const project: ProjectSubmission = {
      id: `pr${Date.now()}`,
      code,
      title: input.title.trim(),
      category: input.category.trim() || 'Engineering',
      studentName,
      studentId,
      departmentCode: input.departmentCode,
      departmentName: dept?.name ?? input.departmentCode,
      supervisor: input.supervisor?.trim() || dept?.hodName || 'Department Supervisor',
      submittedDate: today,
      status: 'Pending',
      abstract: input.abstract.trim(),
      documents: [doc],
      comments: [],
      history: [
        {
          id: `h-${Date.now()}`,
          action: 'Submitted',
          actor: studentName,
          timestamp: stamp,
        },
      ],
    };

    const sqlite = getDb();
    const { ticket: linkedTicket } = ensureLinkedProjectReviewTicketSync(
      sqlite,
      project,
      actorUser,
      actorUser.email,
    );

    const actorCtx = resolveActorContext(
      prev,
      { departmentCode: project.departmentCode, studentName: project.studentName },
      actorUser,
    );

    const nextState: BuildXState = {
      ...prev,
      projects: [project, ...prev.projects],
      departments: prev.departments.map((d) =>
        d.code === project.departmentCode
          ? { ...d, projectCount: d.projectCount + 1 }
          : d,
      ),
      notifications: [
        {
          id: `not-${Date.now()}`,
          title: `New Project & Review Ticket ${linkedTicket.ticketNumber}`,
          description: `${project.title} (${project.code}) submitted in ${project.departmentCode}.`,
          timeLabel: 'Just now',
          read: false,
          targetRoute: `/tickets/${linkedTicket.id}`,
        },
        ...prev.notifications.slice(0, 29),
      ],
      activities: pushActivity(prev, actorCtx.actor, 'submitted project', project.title),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Submitted',
          summary: `Submitted project ${project.title} (${project.code}) and created ${linkedTicket.ticketNumber}`,
          projectId: project.id,
          projectCode: project.code,
          projectTitle: project.title,
          departmentCode: project.departmentCode,
          newStatus: 'Pending',
        },
        stamp,
      ),
    };

    return {
      db: { ...db, state: nextState },
      result: {
        state: buildPublicStateEnvelope(nextState, actorUser),
        project,
        linkedTicket,
      },
    };
  });
}

export async function submitProjectRevisionOnServer(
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
  return withDbMutation((db) => {
    const prev = db.state;
    const proj = prev.projects.find((p) => p.id === projectId);
    if (!proj) return { db, result: null };

    const stamp = formatNowTimestamp();
    const newDoc: ProjectDocument = {
      id: `doc-rev-${Date.now()}`,
      name: input.documentName.trim(),
      sizeLabel: '2.8 MB',
      pages: 28,
      summary: input.documentSummary.trim(),
    };

    const updatedProj: ProjectSubmission = {
      ...proj,
      status: proj.status === 'Revision Required' ? 'Under Review' : proj.status,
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

    const sqlite = getDb();
    const linkedTicket = recordProjectRevisionOnLinkedTicket(
      sqlite,
      updatedProj,
      input.revisionNote.trim(),
      newDoc.name,
      actorUser,
    );

    const actorCtx = resolveActorContext(
      prev,
      { departmentCode: proj.departmentCode, studentName: proj.studentName },
      actorUser,
    );

    const nextState: BuildXState = {
      ...prev,
      projects: prev.projects.map((p) => (p.id === projectId ? updatedProj : p)),
      notifications: [
        {
          id: `not-rev-${Date.now()}`,
          title: `Revision Uploaded on ${linkedTicket.ticketNumber}`,
          description: `${actorUser.name} uploaded ${newDoc.name} for ${proj.code}.`,
          timeLabel: 'Just now',
          read: false,
          targetRoute: `/tickets/${linkedTicket.id}`,
        },
        ...prev.notifications.slice(0, 29),
      ],
      activities: pushActivity(prev, actorCtx.actor, 'uploaded revision for', proj.title),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Project Updated',
          summary: `Submitted revised document ${newDoc.name} on ${proj.code} (linked ${linkedTicket.ticketNumber})`,
          projectId: proj.id,
          projectCode: proj.code,
          projectTitle: proj.title,
          departmentCode: proj.departmentCode,
          previousStatus: proj.status,
          newStatus: updatedProj.status,
          reasonOrNote: input.revisionNote.trim(),
        },
        stamp,
      ),
    };

    return {
      db: { ...db, state: nextState },
      result: {
        state: buildPublicStateEnvelope(nextState, actorUser),
        project: updatedProj,
        linkedTicket,
      },
    };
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

export async function updateAdminPasswordOnServer(
  newPassword: string,
  userId: string = 'usr-super-1',
): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const targetUserRow = getUserRecordById(userId);
    const targetUser = targetUserRow ? stripUserSecrets(targetUserRow) : undefined;
    const actorCtx = resolveActorContext(prev, undefined, targetUser);
    const { salt, hash } = hashPassword(newPassword);

    const sqlite = getDb();
    sqlite
      .prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?')
      .run(hash, salt, stamp, targetUser?.id ?? 'usr-super-1');

    const nextState: BuildXState = {
      ...prev,
      passwordLastUpdated: stamp,
      hasCustomPassword: true,
      activities: pushActivity(
        prev,
        actorCtx.actor,
        'updated password for',
        targetUser?.name ?? 'Admin account',
      ),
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
      result: buildPublicStateEnvelope(nextState, targetUser),
    };
  });
}

export async function verifySignInPassword(
  password?: string,
  identifier?: string,
): Promise<{
  ok: boolean;
  requiresPassword: boolean;
  user?: UserAccount;
  error?: string;
}> {
  const db = getDb();
  void db;
  const userRow = identifier
    ? getUserRecordByIdentifier(identifier)
    : getUserRecordById('usr-super-1');

  if (!userRow) {
    return {
      ok: false,
      requiresPassword: false,
      error: 'Account not found. Check your email or student ID.',
    };
  }
  if (!userRow.active) {
    return {
      ok: false,
      requiresPassword: false,
      error: 'This account is inactive or suspended.',
    };
  }

  const requiresPassword =
    Boolean(userRow.passwordHash) || process.env.BUILDX_REQUIRE_PASSWORD === 'true';

  if (!userRow.passwordHash) {
    if (process.env.BUILDX_REQUIRE_PASSWORD === 'true') {
      return {
        ok: false,
        requiresPassword: true,
        error: 'Password sign-in is enforced and this account has no password configured.',
      };
    }
    return {
      ok: true,
      requiresPassword: false,
      user: stripUserSecrets(userRow),
    };
  }

  if (!password) {
    return {
      ok: false,
      requiresPassword: true,
      error: `Enter the password for ${userRow.name} (${userRow.email}) to sign in.`,
    };
  }

  const valid = verifyPassword(
    password,
    userRow.passwordSalt ?? '',
    userRow.passwordHash,
  );
  if (!valid) {
    return {
      ok: false,
      requiresPassword: true,
      error: 'Incorrect password. Please try again.',
    };
  }
  return {
    ok: true,
    requiresPassword,
    user: stripUserSecrets(userRow),
  };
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

export async function readBuildXRawState(): Promise<BuildXState> {
  const persisted = await readDbFromDisk();
  return persisted.state;
}

export async function appendBuildXNotificationAndAudit(input: {
  actorUser?: UserAccount | null;
  activityAction?: string;
  activityTarget?: string;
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
}): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, undefined, input.actorUser);

    let nextNotifications = prev.notifications;
    if (input.notifications && input.notifications.length > 0) {
      const additions: NotificationItem[] = [];
      for (const item of input.notifications) {
        const candidateId =
          item.id ?? `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const alreadyExists = prev.notifications.some(
          (existing) =>
            existing.id === candidateId ||
            (existing.title === item.title && existing.targetRoute === item.targetRoute),
        );
        if (!alreadyExists) {
          additions.push({
            id: candidateId,
            title: item.title,
            description: item.description,
            timeLabel: 'Just now',
            read: false,
            targetRoute: item.targetRoute,
          });
        }
      }
      if (additions.length > 0) {
        nextNotifications = [...additions, ...prev.notifications].slice(0, 60);
      }
    }

    const nextState: BuildXState = {
      ...prev,
      notifications: nextNotifications,
      activities:
        input.activityAction && input.activityTarget
          ? pushActivity(prev, actorCtx.actor, input.activityAction, input.activityTarget)
          : prev.activities,
      auditLogs: input.audit
        ? pushAuditLog(
            prev,
            {
              ...actorCtx,
              action: input.audit.action,
              summary: input.audit.summary,
              affectedEntity: input.audit.affectedEntity,
              departmentCode: input.audit.departmentCode,
              recipientsNotified: input.audit.recipientsNotified,
              reasonOrNote: input.audit.reasonOrNote,
              previousStatus: input.audit.previousStatus,
              newStatus: input.audit.newStatus,
            },
            stamp,
          )
        : prev.auditLogs,
    };

    return { db: { ...db, state: nextState }, result: nextState };
  });
}

export async function recordPersonalizedEmailBatchLogInStore(input: {
  actorUser?: UserAccount | null;
  subject: string;
  bodyPreview: string;
  audienceSummary: string;
  recipients: Array<{
    name: string;
    email: string;
    departmentCode?: string;
  }>;
  deliveryMode: 'smtp' | 'server_queue';
  auditSummary: string;
  attachments?: EmailAttachmentMeta[];
  rolePreviews?: Array<{
    role: 'Student' | 'HOD' | 'Principal' | 'Custom';
    recipientEmail: string;
    formattedEmail: string;
  }>;
}): Promise<BuildXState> {
  return withDbMutation((db) => {
    const prev = db.state;
    const stamp = formatNowTimestamp();
    const actorCtx = resolveActorContext(prev, undefined, input.actorUser);
    const verifiedAttachments = input.attachments ?? [];

    const entry: EmailCampaignLog = {
      id: `mail-batch-${Date.now()}`,
      subject: input.subject.trim(),
      audienceSummary: input.audienceSummary,
      recipientCount: input.recipients.length,
      sentAt: stamp,
      senderEmail: prev.settings.email.senderEmail,
      status: 'Sent',
      deliveryMode: input.deliveryMode,
      sampleRecipients: input.recipients.slice(0, 3).map((r) => r.email),
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
      rolePreviews: input.rolePreviews,
    };

    const sentMailRecord: MailMessage = {
      id: `msg-batch-${Date.now()}`,
      folder: 'sent',
      fromName: prev.settings.email.senderName,
      fromEmail: prev.settings.email.senderEmail,
      fromRole: actorCtx.actorRole,
      to: input.recipients.slice(0, 100).map((r) => ({
        name: r.name || r.email,
        email: r.email,
        role: 'Custom',
        departmentCode: r.departmentCode,
      })),
      subject: input.subject.trim(),
      body: input.bodyPreview.trim(),
      snippet: buildMailSnippet(input.bodyPreview),
      timestamp: stamp,
      read: true,
      starred: false,
      category: 'Bulk Broadcast',
      recipientCount: input.recipients.length,
      deliveryMode: input.deliveryMode,
      attachments: verifiedAttachments.length > 0 ? verifiedAttachments : undefined,
    };

    const nextState: BuildXState = {
      ...prev,
      emailLogs: [entry, ...prev.emailLogs],
      mailbox: [sentMailRecord, ...(prev.mailbox ?? [])],
      activities: pushActivity(
        prev,
        actorCtx.actor,
        `dispatched personalized batch email to ${input.recipients.length} recipients:`,
        entry.subject,
      ),
      auditLogs: pushAuditLog(
        prev,
        {
          ...actorCtx,
          action: 'Email Sent',
          summary: input.auditSummary,
          recipientsNotified: input.recipients.length,
          affectedEntity: entry.subject,
        },
        stamp,
      ),
    };

    return { db: { ...db, state: nextState }, result: nextState };
  });
}
