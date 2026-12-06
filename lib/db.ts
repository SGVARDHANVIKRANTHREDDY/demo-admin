import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '@/lib/auth-crypto';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import { formatTicketNumber } from '@/lib/tickets-helpers';
import type {
  AuditActorRole,
  BuildXState,
  ProjectSubmission,
  RoleId,
  StorageHealthInfo,
  TicketPriority,
  TicketStatus,
  UserAccount,
} from '@/types/buildx';

const require = createRequire(import.meta.url);

function loadSqliteModule(): typeof import('node:sqlite') {
  // Suppress Node's built-in ExperimentalWarning for node:sqlite so Next.js dev server
  // does not surface it as an RSC Console Error overlay during RootLayout SSR.
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
    const message = typeof warning === 'string' ? warning : warning?.message;
    if (message && message.includes('SQLite is an experimental feature')) {
      return;
    }
    return (originalEmitWarning as (...params: unknown[]) => void).call(
      process,
      warning,
      ...args,
    );
  }) as typeof process.emitWarning;

  try {
    return require('node:sqlite') as typeof import('node:sqlite');
  } finally {
    process.emitWarning = originalEmitWarning;
  }
}

export interface StoredUserRow extends UserAccount {
  passwordHash?: string | null;
  passwordSalt?: string | null;
}

const globalForDb = globalThis as unknown as {
  __buildxSqlite?: DatabaseSync;
  __buildxSqlitePath?: string;
  __buildxDbInitialized?: boolean;
};

export function resolveDatabaseLocation(): StorageHealthInfo {
  const explicitDb = process.env.BUILDX_DB_PATH?.trim();
  const explicitDir = process.env.BUILDX_DATA_DIR?.trim();
  const hasExternalDbUrl = Boolean(process.env.DATABASE_URL?.trim());

  if (explicitDb) {
    return {
      engine: 'sqlite',
      dbPath: path.resolve(explicitDb),
      isDurable: true,
    };
  }

  if (explicitDir) {
    return {
      engine: 'sqlite',
      dbPath: path.join(path.resolve(explicitDir), 'buildx.sqlite'),
      isDurable: true,
    };
  }

  if (process.env.NODE_ENV === 'production') {
    return {
      engine: 'sqlite',
      dbPath: path.join(os.tmpdir(), 'buildx-admin-console', 'buildx.sqlite'),
      isDurable: false,
      warning: hasExternalDbUrl
        ? 'DATABASE_URL is set, but SQLite fallback is currently pointing at os.tmpdir(). Set BUILDX_DB_PATH to a persistent volume or wire a Postgres driver for multi-instance production.'
        : 'Production is running without BUILDX_DB_PATH or BUILDX_DATA_DIR; temporary OS directory storage is ephemeral across restarts/instances.',
    };
  }

  return {
    engine: 'sqlite',
    dbPath: path.resolve(process.cwd(), 'data', 'buildx.sqlite'),
    isDurable: true,
  };
}

function getLegacyJsonPath(): string {
  const baseDir = process.env.BUILDX_DATA_DIR
    ? path.resolve(process.env.BUILDX_DATA_DIR)
    : process.env.NODE_ENV === 'production'
      ? path.join(os.tmpdir(), 'buildx-admin-console')
      : path.resolve(process.cwd(), 'data');
  return path.join(baseDir, 'buildx-db.json');
}

function nowStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function getDb(): DatabaseSync {
  const loc = resolveDatabaseLocation();
  if (
    globalForDb.__buildxSqlite &&
    globalForDb.__buildxSqlitePath === loc.dbPath &&
    globalForDb.__buildxDbInitialized
  ) {
    return globalForDb.__buildxSqlite;
  }

  fs.mkdirSync(path.dirname(loc.dbPath), { recursive: true });
  const { DatabaseSync } = loadSqliteModule();
  const db = new DatabaseSync(loc.dbPath);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  runMigrations(db);
  seedInitialDataIfNeeded(db);

  globalForDb.__buildxSqlite = db;
  globalForDb.__buildxSqlitePath = loc.dbPath;
  globalForDb.__buildxDbInitialized = true;
  return db;
}

export function resetDbHandleForTests(): void {
  if (globalForDb.__buildxSqlite) {
    try {
      globalForDb.__buildxSqlite.close();
    } catch {
      // ignore close errors during test teardown
    }
  }
  globalForDb.__buildxSqlite = undefined;
  globalForDb.__buildxSqlitePath = undefined;
  globalForDb.__buildxDbInitialized = false;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>();
  const rows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  for (const r of rows) {
    applied.add(r.version);
  }

  if (!applied.has(1)) {
    db.exec(`
      BEGIN IMMEDIATE;

      CREATE TABLE IF NOT EXISTS app_state_kv (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL,
        title TEXT,
        department_code TEXT,
        department_scopes_json TEXT,
        student_id TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        password_salt TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ticket_counters (
        prefix TEXT PRIMARY KEY,
        last_seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tickets (
        id TEXT PRIMARY KEY,
        ticket_number TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        ticket_type TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        priority TEXT NOT NULL,
        requester_id TEXT,
        requester_name TEXT NOT NULL,
        requester_email TEXT NOT NULL,
        requester_role TEXT NOT NULL,
        student_id TEXT,
        department_code TEXT,
        contact_info TEXT,
        project_id TEXT,
        project_code TEXT,
        project_title TEXT,
        project_revision_count INTEGER NOT NULL DEFAULT 0,
        team_details_json TEXT,
        assigned_admin_id TEXT,
        assigned_admin_name TEXT,
        assigned_admin_email TEXT,
        assigned_by_id TEXT,
        assigned_by_name TEXT,
        assigned_at TEXT,
        department_scope TEXT,
        due_at TEXT,
        sla_label TEXT,
        resolution_type TEXT,
        resolution_reason TEXT,
        resolved_by_id TEXT,
        resolved_by_name TEXT,
        resolved_at TEXT,
        closed_by_id TEXT,
        closed_by_name TEXT,
        closed_at TEXT,
        reopening_reason TEXT,
        reopened_by_id TEXT,
        reopened_by_name TEXT,
        reopened_at TEXT,
        escalated INTEGER NOT NULL DEFAULT 0,
        escalated_at TEXT,
        created_by_id TEXT,
        created_by_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_project_review_unique
        ON tickets(project_id)
        WHERE project_id IS NOT NULL AND ticket_type = 'Project Review';

      CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
      CREATE INDEX IF NOT EXISTS idx_tickets_type ON tickets(ticket_type);
      CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(assigned_admin_id);
      CREATE INDEX IF NOT EXISTS idx_tickets_dept ON tickets(department_code);
      CREATE INDEX IF NOT EXISTS idx_tickets_requester ON tickets(requester_id, requester_email);

      CREATE TABLE IF NOT EXISTS ticket_messages (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL,
        author_id TEXT,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL,
        visibility TEXT NOT NULL CHECK(visibility IN ('public', 'internal')),
        message_type TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id, created_at);

      CREATE TABLE IF NOT EXISTS ticket_attachments (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL,
        message_id TEXT,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        uploaded_by_id TEXT,
        uploaded_by_name TEXT NOT NULL,
        uploaded_by_role TEXT NOT NULL,
        visibility TEXT NOT NULL CHECK(visibility IN ('public', 'internal')),
        created_at TEXT NOT NULL,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket ON ticket_attachments(ticket_id);

      CREATE TABLE IF NOT EXISTS ticket_activities (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        previous_value TEXT,
        new_value TEXT,
        reason_or_note TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ticket_activities_ticket ON ticket_activities(ticket_id, created_at);

      CREATE TABLE IF NOT EXISTS ticket_assignment_history (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL,
        previous_assignee_id TEXT,
        previous_assignee_name TEXT,
        new_assignee_id TEXT,
        new_assignee_name TEXT,
        assigned_by_id TEXT,
        assigned_by_name TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ticket_assign_hist_ticket ON ticket_assignment_history(ticket_id, created_at);

      CREATE TABLE IF NOT EXISTS ticket_email_deliveries (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        recipients_json TEXT NOT NULL,
        subject TEXT NOT NULL,
        delivery_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        retry_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_attempt_at TEXT NOT NULL,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ticket_email_ticket ON ticket_email_deliveries(ticket_id, created_at);

      INSERT INTO schema_migrations (version, name, applied_at)
      VALUES (1, 'initial_buildx_tickets_and_auth', '${nowStamp()}');

      COMMIT;
    `);
  }
}

export function allocateNextTicketNumber(db: DatabaseSync): string {
  const existing = db
    .prepare('SELECT last_seq FROM ticket_counters WHERE prefix = ?')
    .get('BX-TKT') as { last_seq: number } | undefined;

  const nextSeq = existing ? existing.last_seq + 1 : 1;
  if (existing) {
    db.prepare('UPDATE ticket_counters SET last_seq = ? WHERE prefix = ?').run(nextSeq, 'BX-TKT');
  } else {
    db.prepare('INSERT INTO ticket_counters (prefix, last_seq) VALUES (?, ?)').run('BX-TKT', nextSeq);
  }
  return formatTicketNumber(nextSeq);
}

function cloneInitialState(): BuildXState {
  return JSON.parse(JSON.stringify(INITIAL_BUILDX_STATE)) as BuildXState;
}

function buildSeedUsersFromState(state: BuildXState): StoredUserRow[] {
  const stamp = nowStamp();
  const defaultDemoPassword = process.env.BUILDX_DEFAULT_DEMO_PASSWORD?.trim();
  const makeDefaultAuth = () => {
    if (!defaultDemoPassword) return { passwordHash: null, passwordSalt: null };
    const { hash, salt } = hashPassword(defaultDemoPassword);
    return { passwordHash: hash, passwordSalt: salt };
  };

  const users: StoredUserRow[] = [
    {
      id: 'usr-super-1',
      name: 'Surya',
      email: 'surya@buildx.edu',
      role: 'super_admin',
      title: 'Chief Platform Administrator',
      departmentScopes: state.departments.map((d) => d.code),
      active: true,
      createdAt: '2026-08-01',
      ...makeDefaultAuth(),
    },
    {
      id: 'usr-adm-1',
      name: 'Ananya',
      email: 'ananya@buildx.edu',
      role: 'admin',
      title: 'Senior Review Admin · AI & CS',
      departmentCode: 'CSM',
      departmentScopes: ['CSM', 'CSE', 'CSD'],
      active: true,
      createdAt: '2026-08-10',
      ...makeDefaultAuth(),
    },
    {
      id: 'usr-adm-2',
      name: 'Meera',
      email: 'meera@buildx.edu',
      role: 'admin',
      title: 'Operations Admin · Civil & Mech',
      departmentCode: 'CIVIL',
      departmentScopes: ['CIVIL', 'MECH'],
      active: true,
      createdAt: '2026-08-12',
      ...makeDefaultAuth(),
    },
    {
      id: 'usr-adm-3',
      name: 'Rakesh',
      email: 'rakesh@buildx.edu',
      role: 'admin',
      title: 'Technical Admin · Core Engineering',
      departmentCode: 'EEE',
      departmentScopes: ['EEE', 'ECE', 'MECH'],
      active: true,
      createdAt: '2026-08-14',
      ...makeDefaultAuth(),
    },
    {
      id: 'usr-adm-4',
      name: 'Kavya',
      email: 'kavya@buildx.edu',
      role: 'admin',
      title: 'Security & Support Admin · IT & Cyber',
      departmentCode: 'IT',
      departmentScopes: ['IT', 'CSC'],
      active: true,
      createdAt: '2026-08-16',
      ...makeDefaultAuth(),
    },
  ];

  const seenEmails = new Set(users.map((u) => u.email.toLowerCase()));

  for (const pri of state.principals) {
    const email = pri.email.trim().toLowerCase();
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    users.push({
      id: `usr-${pri.id}`,
      name: pri.name,
      email: pri.email.trim(),
      role: 'principal',
      title: `Principal · ${pri.institution}`,
      active: pri.active,
      createdAt: pri.joinedDate || stamp,
      ...makeDefaultAuth(),
    });
  }

  for (const dept of state.departments) {
    if (!dept.hodName || !dept.hodEmail) continue;
    const email = dept.hodEmail.trim().toLowerCase();
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);
    users.push({
      id: `usr-hod-${dept.code.toLowerCase()}`,
      name: dept.hodName,
      email: dept.hodEmail.trim(),
      role: 'hod',
      title: `HOD · ${dept.code}`,
      departmentCode: dept.code,
      departmentScopes: [dept.code],
      active: dept.status === 'Active',
      createdAt: '2026-08-05',
      ...makeDefaultAuth(),
    });
  }

  for (const stu of state.students) {
    const email = stu.email.trim().toLowerCase();
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    users.push({
      id: `usr-${stu.id}`,
      name: stu.name,
      email: stu.email.trim(),
      role: 'student',
      title: `Student · ${stu.departmentCode}`,
      departmentCode: stu.departmentCode,
      studentId: stu.studentId,
      active: stu.status !== 'Suspended',
      createdAt: stu.joinedDate || stamp,
      ...makeDefaultAuth(),
    });
  }

  return users;
}

export function syncSeedUsersIntoDb(db: DatabaseSync, state: BuildXState): void {
  const users = buildSeedUsersFromState(state);
  const stamp = nowStamp();
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO users (
      id, name, email, role, title, department_code, department_scopes_json,
      student_id, active, password_hash, password_salt, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const u of users) {
    insertStmt.run(
      u.id,
      u.name,
      u.email,
      u.role,
      u.title ?? null,
      u.departmentCode ?? null,
      u.departmentScopes ? JSON.stringify(u.departmentScopes) : null,
      u.studentId ?? null,
      u.active ? 1 : 0,
      u.passwordHash ?? null,
      u.passwordSalt ?? null,
      u.createdAt,
      stamp,
    );
  }
}

function mapProjectToInitialTicketMeta(
  proj: ProjectSubmission,
  adminByName: Map<string, StoredUserRow>,
): {
  status: TicketStatus;
  priority: TicketPriority;
  assignee?: StoredUserRow;
  resolutionType?: string;
  resolutionReason?: string;
  resolvedAt?: string;
  closedAt?: string;
} {
  const verifier = proj.verifiedBy ? adminByName.get(proj.verifiedBy.toLowerCase()) : undefined;

  if (proj.status === 'Approved') {
    return {
      status: 'Closed',
      priority: 'Normal',
      assignee: verifier ?? adminByName.get('meera'),
      resolutionType: 'Approved',
      resolutionReason: proj.verificationNote || 'Project approved through BuildX Project Approvals.',
      resolvedAt: proj.verifiedAt || `${proj.submittedDate} 16:00`,
      closedAt: proj.verifiedAt || `${proj.submittedDate} 16:00`,
    };
  }
  if (proj.status === 'Rejected') {
    return {
      status: 'Closed',
      priority: 'High',
      assignee: verifier ?? adminByName.get('surya'),
      resolutionType: 'Rejected',
      resolutionReason: proj.verificationNote || 'Project rejected during technical review.',
      resolvedAt: proj.verifiedAt || `${proj.submittedDate} 17:00`,
      closedAt: proj.verifiedAt || `${proj.submittedDate} 17:00`,
    };
  }
  if (proj.status === 'Revision Required') {
    return {
      status: 'Waiting for Student',
      priority: 'High',
      assignee: verifier ?? adminByName.get('rakesh'),
    };
  }
  if (proj.status === 'Under Review') {
    return {
      status: 'In Progress',
      priority: 'Normal',
      assignee: verifier ?? adminByName.get('ananya'),
    };
  }
  // Pending projects: keep some unassigned (like pr6) and some newly submitted
  if (proj.id === 'pr6' || proj.id === 'pr11' || proj.id === 'pr14') {
    return { status: 'New', priority: 'Normal', assignee: undefined };
  }
  return {
    status: proj.id === 'pr1' ? 'New' : 'Assigned',
    priority: 'Normal',
    assignee: proj.id === 'pr1' ? undefined : adminByName.get('ananya'),
  };
}

function seedInitialDataIfNeeded(db: DatabaseSync): void {
  const existingKv = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('buildx_state') as { value_json: string } | undefined;

  let state: BuildXState;
  let legacyAuth: { passwordHash: string; passwordSalt: string; updatedAt: string } | undefined;

  if (!existingKv) {
    state = cloneInitialState();
    const legacyPath = getLegacyJsonPath();
    if (fs.existsSync(legacyPath)) {
      try {
        const raw = fs.readFileSync(legacyPath, 'utf8');
        const parsed = JSON.parse(raw) as {
          state?: Partial<BuildXState>;
          auth?: { passwordHash: string; passwordSalt: string; updatedAt: string };
        };
        if (parsed?.state && Array.isArray(parsed.state.students) && Array.isArray(parsed.state.projects)) {
          state = {
            ...state,
            ...parsed.state,
            roles: INITIAL_BUILDX_STATE.roles,
            settings: {
              ...INITIAL_BUILDX_STATE.settings,
              ...(parsed.state.settings ?? {}),
            },
          };
          legacyAuth = parsed.auth;
        }
      } catch {
        // Fall back to clean seed state if legacy file is unreadable
      }
    }

    db.prepare(
      'INSERT INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run('buildx_state', JSON.stringify(state), nowStamp());
  } else {
    const parsed = JSON.parse(existingKv.value_json) as BuildXState;
    state = {
      ...cloneInitialState(),
      ...parsed,
      roles: INITIAL_BUILDX_STATE.roles,
    };
    db.prepare('UPDATE app_state_kv SET value_json = ? WHERE key = ?').run(
      JSON.stringify(state),
      'buildx_state',
    );
  }

  syncSeedUsersIntoDb(db, state);

  if (legacyAuth?.passwordHash && legacyAuth?.passwordSalt) {
    db.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?',
    ).run(legacyAuth.passwordHash, legacyAuth.passwordSalt, legacyAuth.updatedAt, 'usr-super-1');
  }

  const ticketsSeeded = db
    .prepare('SELECT value_json FROM app_state_kv WHERE key = ?')
    .get('tickets_seeded_v1') as { value_json: string } | undefined;

  if (!ticketsSeeded) {
    seedInitialTickets(db, state);
    db.prepare('INSERT INTO app_state_kv (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'tickets_seeded_v1',
      JSON.stringify({ seededAt: nowStamp() }),
      nowStamp(),
    );
  }
}

export function seedInitialTickets(db: DatabaseSync, state: BuildXState): void {
  const allUsers = db.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>;
  const adminByName = new Map<string, StoredUserRow>();
  const studentByStudentId = new Map<string, StoredUserRow>();
  const studentByName = new Map<string, StoredUserRow>();

  for (const row of allUsers) {
    const u: StoredUserRow = {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      role: row.role as RoleId,
      title: row.title ? String(row.title) : undefined,
      departmentCode: row.department_code ? String(row.department_code) : undefined,
      studentId: row.student_id ? String(row.student_id) : undefined,
      active: Boolean(row.active),
      createdAt: String(row.created_at),
    };
    if (u.role === 'admin' || u.role === 'super_admin') {
      adminByName.set(u.name.toLowerCase(), u);
    }
    if (u.role === 'student') {
      if (u.studentId) studentByStudentId.set(u.studentId.toLowerCase(), u);
      studentByName.set(u.name.toLowerCase(), u);
    }
  }

  const insertTicket = db.prepare(`
    INSERT INTO tickets (
      id, ticket_number, title, description, category, ticket_type, source, status, priority,
      requester_id, requester_name, requester_email, requester_role, student_id, department_code,
      contact_info, project_id, project_code, project_title, project_revision_count,
      team_details_json, assigned_admin_id, assigned_admin_name, assigned_admin_email,
      assigned_by_id, assigned_by_name, assigned_at, department_scope, due_at, sla_label,
      resolution_type, resolution_reason, resolved_by_id, resolved_by_name, resolved_at,
      closed_by_id, closed_by_name, closed_at, reopening_reason, reopened_by_id, reopened_by_name,
      reopened_at, escalated, escalated_at, created_by_id, created_by_name, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?
    )
  `);

  const insertMessage = db.prepare(`
    INSERT INTO ticket_messages (
      id, ticket_id, author_id, author_name, author_role, visibility, message_type, body, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertActivity = db.prepare(`
    INSERT INTO ticket_activities (
      id, ticket_id, actor_id, actor_name, actor_role, action, previous_value, new_value, reason_or_note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAssignHist = db.prepare(`
    INSERT INTO ticket_assignment_history (
      id, ticket_id, previous_assignee_id, previous_assignee_name, new_assignee_id, new_assignee_name,
      assigned_by_id, assigned_by_name, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // 1. Linked Project Review tickets for existing projects (no duplicates)
  for (const proj of state.projects) {
    const existing = db
      .prepare("SELECT id FROM tickets WHERE project_id = ? AND ticket_type = 'Project Review'")
      .get(proj.id) as { id: string } | undefined;
    if (existing) continue;

    const ticketNumber = allocateNextTicketNumber(db);
    const ticketId = `tkt-proj-${proj.id}`;
    const studentMatch =
      studentByStudentId.get(proj.studentId.toLowerCase()) ??
      studentByName.get(proj.studentName.toLowerCase());
    const reqEmail =
      studentMatch?.email ?? `${proj.studentName.toLowerCase().replace(/[^a-z]+/g, '.')}@student.buildx.edu`;
    const meta = mapProjectToInitialTicketMeta(proj, adminByName);
    const createdAt = `${proj.submittedDate} 10:30`;
    const updatedAt = meta.closedAt ?? proj.verifiedAt ?? createdAt;

    insertTicket.run(
      ticketId,
      ticketNumber,
      `Project Review: ${proj.title}`,
      `Linked review ticket for project submission ${proj.code} ("${proj.title}") in ${proj.departmentCode}. Abstract: ${proj.abstract}`,
      'Project Submission',
      'Project Review',
      'Project Upload',
      meta.status,
      meta.priority,
      studentMatch?.id ?? null,
      proj.studentName,
      reqEmail,
      'Student',
      proj.studentId,
      proj.departmentCode,
      null,
      proj.id,
      proj.code,
      proj.title,
      proj.status === 'Revision Required' ? 1 : 0,
      null,
      meta.assignee?.id ?? null,
      meta.assignee?.name ?? null,
      meta.assignee?.email ?? null,
      meta.assignee ? 'usr-super-1' : null,
      meta.assignee ? 'Surya' : null,
      meta.assignee ? createdAt : null,
      proj.departmentCode,
      null,
      '72h Review SLA',
      meta.resolutionType ?? null,
      meta.resolutionReason ?? null,
      meta.resolvedAt ? (meta.assignee?.id ?? 'usr-super-1') : null,
      meta.resolvedAt ? (meta.assignee?.name ?? 'Surya') : null,
      meta.resolvedAt ?? null,
      meta.closedAt ? (meta.assignee?.id ?? 'usr-super-1') : null,
      meta.closedAt ? (meta.assignee?.name ?? 'Surya') : null,
      meta.closedAt ?? null,
      null,
      null,
      null,
      null,
      0,
      null,
      studentMatch?.id ?? null,
      proj.studentName,
      createdAt,
      updatedAt,
    );

    insertActivity.run(
      `tact-${proj.id}-1`,
      ticketId,
      studentMatch?.id ?? null,
      proj.studentName,
      'Student',
      'Ticket Created',
      null,
      'New',
      `Automatically created linked Project Review ticket for ${proj.code}.`,
      createdAt,
    );

    if (meta.assignee) {
      insertAssignHist.run(
        `tah-${proj.id}-1`,
        ticketId,
        null,
        null,
        meta.assignee.id,
        meta.assignee.name,
        'usr-super-1',
        'Surya',
        `Assigned ${proj.departmentCode} project review ticket to ${meta.assignee.name}.`,
        createdAt,
      );
    }

    if (proj.verificationNote) {
      insertMessage.run(
        `tmsg-${proj.id}-1`,
        ticketId,
        meta.assignee?.id ?? null,
        meta.assignee?.name ?? 'Surya',
        'Admin',
        'public',
        'reply',
        proj.verificationNote,
        updatedAt,
      );
    }
  }

  // 2. Seed representative Student Support, Team Request, Phone, Closed, and Reopened tickets
  const rakesh = adminByName.get('rakesh')!;
  const kavya = adminByName.get('kavya')!;
  const meera = adminByName.get('meera')!;
  const ananya = adminByName.get('ananya')!;

  const customTickets: Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    ticketType: string;
    source: string;
    status: TicketStatus;
    priority: TicketPriority;
    requesterId: string | null;
    requesterName: string;
    requesterEmail: string;
    requesterRole: AuditActorRole;
    studentId?: string;
    departmentCode?: string;
    contactInfo?: string;
    projectId?: string;
    projectCode?: string;
    projectTitle?: string;
    teamDetails?: Record<string, unknown>;
    assignee?: StoredUserRow;
    resolutionType?: string;
    resolutionReason?: string;
    resolvedBy?: StoredUserRow;
    resolvedAt?: string;
    closedBy?: StoredUserRow;
    closedAt?: string;
    reopeningReason?: string;
    reopenedByName?: string;
    reopenedAt?: string;
    createdById?: string;
    createdByName?: string;
    createdAt: string;
    updatedAt: string;
    messages: Array<{
      authorId?: string;
      authorName: string;
      authorRole: AuditActorRole;
      visibility: 'public' | 'internal';
      messageType: string;
      body: string;
      createdAt: string;
    }>;
  }> = [
    {
      id: 'tkt-sup-1',
      title: 'Unable to upload HFSS antenna schematic (>8 MB PDF)',
      description:
        'When attaching our updated 5G antenna simulation annexure in the submission portal, the upload spinner resets with an HTTP 413 message.',
      category: 'File Upload Errors',
      ticketType: 'Student Support',
      source: 'Student Portal',
      status: 'New',
      priority: 'High',
      requesterId: 'usr-stu-16',
      requesterName: 'Samarth',
      requesterEmail: 'samarth15@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2023EC019',
      departmentCode: 'ECE',
      projectId: 'pr6',
      projectCode: 'PR6',
      projectTitle: '5G Antenna Design for Rural Connectivity',
      createdById: 'usr-stu-16',
      createdByName: 'Samarth',
      createdAt: '2026-12-04 10:15',
      updatedAt: '2026-12-04 10:15',
      messages: [],
    },
    {
      id: 'tkt-sup-2',
      title: 'Student portal 2FA recovery after phone change',
      description:
        'Student cannot sign in to verify IT capstone submission status because their registered campus authenticator device was replaced.',
      category: 'Login Problems',
      ticketType: 'Student Support',
      source: 'Student Portal',
      status: 'In Progress',
      priority: 'Urgent',
      requesterId: 'usr-stu-1',
      requesterName: 'Karthikeya',
      requesterEmail: 'karthikeya0@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2025IT000',
      departmentCode: 'IT',
      assignee: kavya,
      createdById: 'usr-stu-1',
      createdByName: 'Karthikeya',
      createdAt: '2026-12-04 14:20',
      updatedAt: '2026-12-05 09:45',
      messages: [
        {
          authorId: kavya.id,
          authorName: kavya.name,
          authorRole: 'Admin',
          visibility: 'public',
          messageType: 'reply',
          body: 'We have verified your student ID BX2025IT000. Please confirm your alternate institutional recovery email so we can issue a reset token.',
          createdAt: '2026-12-05 09:30',
        },
        {
          authorId: kavya.id,
          authorName: kavya.name,
          authorRole: 'Admin',
          visibility: 'internal',
          messageType: 'internal_note',
          body: 'Internal check: verified enrollment status in IT dept roster; awaiting student confirmation before resetting MFA secret.',
          createdAt: '2026-12-05 09:45',
        },
      ],
    },
    {
      id: 'tkt-sup-3',
      title: 'Clarification on CT isolation test documentation for PR1',
      description:
        'Our EEE team uploaded the revised burden resistor tolerance report. Should we also attach the oscilloscope waveform CSV before panel review?',
      category: 'Approval Questions',
      ticketType: 'Student Support',
      source: 'Student Portal',
      status: 'Waiting for Student',
      priority: 'Normal',
      requesterId: 'usr-stu-11',
      requesterName: 'Charan',
      requesterEmail: 'charan10@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2023EE014',
      departmentCode: 'EEE',
      projectId: 'pr1',
      projectCode: 'PR1',
      projectTitle: 'Smart Campus Energy Monitoring with IoT',
      assignee: rakesh,
      createdById: 'usr-stu-11',
      createdByName: 'Charan',
      createdAt: '2026-12-03 16:00',
      updatedAt: '2026-12-04 11:10',
      messages: [
        {
          authorId: rakesh.id,
          authorName: rakesh.name,
          authorRole: 'Admin',
          visibility: 'public',
          messageType: 'info_request',
          body: 'Yes, please attach the 230V AC three-phase calibration CSV and Dr. Balasubramanian’s signed safety sign-off sheet.',
          createdAt: '2026-12-04 11:10',
        },
      ],
    },
    {
      id: 'tkt-sup-4',
      title: 'Profile department code mismatch corrected for Civil cohort',
      description:
        'Student profile displayed outdated section tag during project registration export.',
      category: 'Profile Problems',
      ticketType: 'Student Support',
      source: 'Student Portal',
      status: 'Closed',
      priority: 'Normal',
      requesterId: 'usr-stu-2',
      requesterName: 'Vishnu',
      requesterEmail: 'vishnu1@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2025CI007',
      departmentCode: 'CIVIL',
      assignee: meera,
      resolutionType: 'Fixed',
      resolutionReason: 'Synchronized student profile department code to CIVIL and regenerated project roster mapping.',
      resolvedBy: meera,
      resolvedAt: '2026-12-02 15:20',
      closedBy: meera,
      closedAt: '2026-12-02 15:30',
      createdById: 'usr-stu-2',
      createdByName: 'Vishnu',
      createdAt: '2026-12-01 09:50',
      updatedAt: '2026-12-02 15:30',
      messages: [
        {
          authorId: meera.id,
          authorName: meera.name,
          authorRole: 'Admin',
          visibility: 'public',
          messageType: 'reply',
          body: 'Your department mapping has been updated to CIVIL and verified in the roster.',
          createdAt: '2026-12-02 15:20',
        },
        {
          authorId: meera.id,
          authorName: meera.name,
          authorRole: 'Admin',
          visibility: 'internal',
          messageType: 'internal_note',
          body: 'Staff audit note: fixed legacy import mapping from CI -> CIVIL.',
          createdAt: '2026-12-02 15:25',
        },
      ],
    },
    {
      id: 'tkt-sup-5',
      title: 'Project registration sync error on contributor roll number',
      description:
        'Initially closed after roster refresh, but contributor roll number still failed validation during final submission export.',
      category: 'Registration Problems',
      ticketType: 'Student Support',
      source: 'Student Portal',
      status: 'Reopened',
      priority: 'High',
      requesterId: 'usr-stu-3',
      requesterName: 'Pranav',
      requesterEmail: 'pranav2@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2026EC014',
      departmentCode: 'ECE',
      assignee: ananya,
      resolutionType: 'Fixed',
      resolutionReason: 'Refreshed registration cache for ECE first-year batch.',
      resolvedBy: ananya,
      resolvedAt: '2026-11-30 14:00',
      closedBy: ananya,
      closedAt: '2026-11-30 14:15',
      reopeningReason: 'Student reported the contributor roll number validation still fails on PDF export.',
      reopenedByName: 'Pranav',
      reopenedAt: '2026-12-04 08:50',
      createdById: 'usr-stu-3',
      createdByName: 'Pranav',
      createdAt: '2026-11-29 11:00',
      updatedAt: '2026-12-04 08:50',
      messages: [
        {
          authorId: ananya.id,
          authorName: ananya.name,
          authorRole: 'Admin',
          visibility: 'public',
          messageType: 'reply',
          body: 'We cleared the registration cache. Let us know if the contributor check passes now.',
          createdAt: '2026-11-30 14:00',
        },
        {
          authorId: 'usr-stu-3',
          authorName: 'Pranav',
          authorRole: 'Student',
          visibility: 'public',
          messageType: 'reply',
          body: 'Reopening because the final PDF export still rejects BX2026EC014 when listed as co-contributor.',
          createdAt: '2026-12-04 08:50',
        },
      ],
    },
    {
      id: 'tkt-team-1',
      title: 'Add 4th contributor (Deepak) to PR6 5G Antenna team',
      description:
        'Requesting approval to add Deepak (ECE) as PCB Fabrication & VNA Measurement contributor for PR6.',
      category: 'Team Member Addition',
      ticketType: 'Team Request',
      source: 'Team Request',
      status: 'New',
      priority: 'Normal',
      requesterId: 'usr-stu-16',
      requesterName: 'Samarth',
      requesterEmail: 'samarth15@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2023EC019',
      departmentCode: 'ECE',
      projectId: 'pr6',
      projectCode: 'PR6',
      projectTitle: '5G Antenna Design for Rural Connectivity',
      teamDetails: {
        requestType: 'Add Member',
        targetMemberName: 'Deepak',
        targetMemberStudentId: 'BX2024EC091',
        targetMemberEmail: 'deepak24@student.buildx.edu',
        targetMemberRole: 'VNA Measurement',
        requestedChanges: 'Add Deepak to PR6 team roster prior to RF bay booking.',
      },
      createdById: 'usr-stu-16',
      createdByName: 'Samarth',
      createdAt: '2026-12-05 11:05',
      updatedAt: '2026-12-05 11:05',
      messages: [],
    },
    {
      id: 'tkt-team-2',
      title: 'Update contributor role assignment on PR4 Robotics rover',
      description:
        'Reassigning ROS2 Firmware lead responsibility to Vigneshwaran and updating CAD Assembly milestone notes.',
      category: 'Team Information Change',
      ticketType: 'Team Request',
      source: 'Team Request',
      status: 'In Progress',
      priority: 'Normal',
      requesterId: 'usr-stu-14',
      requesterName: 'Anirudh',
      requesterEmail: 'anirudh13@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2023ME032',
      departmentCode: 'MECH',
      projectId: 'pr4',
      projectCode: 'PR4',
      projectTitle: 'Autonomous Line-following Delivery Robot',
      teamDetails: {
        requestType: 'Update Team Info',
        targetMemberName: 'Vigneshwaran',
        targetMemberRole: 'Lead Firmware & Thermal Testing',
        requestedChanges: 'Update team role title and notify Dr. Rajendra.',
      },
      assignee: rakesh,
      createdById: 'usr-stu-14',
      createdByName: 'Anirudh',
      createdAt: '2026-12-03 10:40',
      updatedAt: '2026-12-04 14:00',
      messages: [],
    },
    {
      id: 'tkt-phone-1',
      title: 'Phone request: Shake-table lab slot & certificate spelling check',
      description:
        'Dhanush called the BuildX helpdesk regarding certificate spelling verification for PR8 contributors and lab safety gate pass.',
      category: 'Incorrect Project Information',
      ticketType: 'Student Support',
      source: 'Phone',
      status: 'Assigned',
      priority: 'Normal',
      requesterId: 'usr-stu-10',
      requesterName: 'Dhanush',
      requesterEmail: 'dhanush9@student.buildx.edu',
      requesterRole: 'Student',
      studentId: 'BX2024CI063',
      departmentCode: 'CIVIL',
      contactInfo: '+91 98102 44163',
      projectId: 'pr8',
      projectCode: 'PR8',
      projectTitle: 'Earthquake-resistant Low-rise Housing Model',
      assignee: meera,
      createdById: 'usr-super-1',
      createdByName: 'Surya',
      createdAt: '2026-12-05 13:15',
      updatedAt: '2026-12-05 13:15',
      messages: [
        {
          authorId: 'usr-super-1',
          authorName: 'Surya',
          authorRole: 'Super Admin',
          visibility: 'internal',
          messageType: 'internal_note',
          body: 'Logged from phone call on campus extension #204. Assigned to Meera for Civil certificate roster verification.',
          createdAt: '2026-12-05 13:15',
        },
      ],
    },
  ];

  for (const item of customTickets) {
    const ticketNumber = allocateNextTicketNumber(db);
    insertTicket.run(
      item.id,
      ticketNumber,
      item.title,
      item.description,
      item.category,
      item.ticketType,
      item.source,
      item.status,
      item.priority,
      item.requesterId,
      item.requesterName,
      item.requesterEmail,
      item.requesterRole,
      item.studentId ?? null,
      item.departmentCode ?? null,
      item.contactInfo ?? null,
      item.projectId ?? null,
      item.projectCode ?? null,
      item.projectTitle ?? null,
      0,
      item.teamDetails ? JSON.stringify(item.teamDetails) : null,
      item.assignee?.id ?? null,
      item.assignee?.name ?? null,
      item.assignee?.email ?? null,
      item.assignee ? 'usr-super-1' : null,
      item.assignee ? 'Surya' : null,
      item.assignee ? item.createdAt : null,
      item.departmentCode ?? null,
      null,
      item.priority === 'Urgent' ? '4h SLA' : '24h SLA',
      item.resolutionType ?? null,
      item.resolutionReason ?? null,
      item.resolvedBy?.id ?? null,
      item.resolvedBy?.name ?? null,
      item.resolvedAt ?? null,
      item.closedBy?.id ?? null,
      item.closedBy?.name ?? null,
      item.closedAt ?? null,
      item.reopeningReason ?? null,
      item.reopenedByName ? item.requesterId : null,
      item.reopenedByName ?? null,
      item.reopenedAt ?? null,
      item.priority === 'Urgent' ? 1 : 0,
      item.priority === 'Urgent' ? item.createdAt : null,
      item.createdById ?? null,
      item.createdByName ?? null,
      item.createdAt,
      item.updatedAt,
    );

    insertActivity.run(
      `tact-${item.id}-create`,
      item.id,
      item.createdById ?? null,
      item.createdByName ?? item.requesterName,
      item.source === 'Phone' ? 'Super Admin' : item.requesterRole,
      'Ticket Created',
      null,
      'New',
      `Ticket created via ${item.source}.`,
      item.createdAt,
    );

    if (item.assignee) {
      insertAssignHist.run(
        `tah-${item.id}-assign`,
        item.id,
        null,
        null,
        item.assignee.id,
        item.assignee.name,
        'usr-super-1',
        'Surya',
        `Assigned to ${item.assignee.name}.`,
        item.createdAt,
      );
    }

    if (item.closedAt && item.closedBy) {
      insertActivity.run(
        `tact-${item.id}-close`,
        item.id,
        item.closedBy.id,
        item.closedBy.name,
        'Admin',
        'Ticket Closed',
        'Resolved',
        'Closed',
        item.resolutionReason ?? 'Resolved and closed.',
        item.closedAt,
      );
    }

    if (item.reopenedAt && item.reopenedByName) {
      insertActivity.run(
        `tact-${item.id}-reopen`,
        item.id,
        item.requesterId,
        item.reopenedByName,
        'Student',
        'Ticket Reopened',
        'Closed',
        'Reopened',
        item.reopeningReason ?? 'Reopened for follow-up.',
        item.reopenedAt,
      );
    }

    item.messages.forEach((m, idx) => {
      insertMessage.run(
        `tmsg-${item.id}-${idx + 1}`,
        item.id,
        m.authorId ?? null,
        m.authorName,
        m.authorRole,
        m.visibility,
        m.messageType,
        m.body,
        m.createdAt,
      );
    });
  }
}

