import type { NextRequest, NextResponse } from 'next/server';
import {
  hashPassword,
  type SessionPayload,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '@/lib/auth-crypto';
import { getDb, type StoredUserRow } from '@/lib/db';
import type { RoleId, UserAccount } from '@/types/buildx';

export { hashPassword, signSessionToken, verifyPassword, verifySessionToken };
export type { SessionPayload };

export const SESSION_COOKIE_NAME = 'buildx_session';

function mapUserRow(row: Record<string, unknown>): StoredUserRow {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as RoleId,
    title: row.title ? String(row.title) : undefined,
    departmentCode: row.department_code ? String(row.department_code) : undefined,
    departmentScopes: row.department_scopes_json
      ? (JSON.parse(String(row.department_scopes_json)) as string[])
      : undefined,
    organizationId: row.organization_id ? String(row.organization_id) : undefined,
    organizationName: row.organization_name ? String(row.organization_name) : undefined,
    domainId: row.domain_id ? String(row.domain_id) : undefined,
    domainName: row.domain_name ? String(row.domain_name) : undefined,
    studentId: row.student_id ? String(row.student_id) : undefined,
    phone: row.phone ? String(row.phone) : undefined,
    active: Boolean(row.active),
    hasPassword: Boolean(row.password_hash),
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    passwordSalt: row.password_salt ? String(row.password_salt) : null,
    createdAt: String(row.created_at),
  };
}

export function stripUserSecrets(row: StoredUserRow): UserAccount {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    departmentCode: row.departmentCode,
    departmentScopes: row.departmentScopes,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    domainId: row.domainId,
    domainName: row.domainName,
    studentId: row.studentId,
    phone: row.phone,
    active: row.active,
    hasPassword: Boolean(row.passwordHash),
    createdAt: row.createdAt,
  };
}

export function getUserRecordById(id: string): StoredUserRow | null {
  const db = getDb();
  const normalized = id === 'surya' ? 'usr-super-1' : id;
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(normalized) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function getUserRecordByIdentifier(identifier: string): StoredUserRow | null {
  const db = getDb();
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const row = db
    .prepare(
      'SELECT * FROM users WHERE lower(email) = ? OR lower(id) = ? OR lower(student_id) = ?',
    )
    .get(clean, clean, clean) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function listActiveAssignees(): UserAccount[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM users WHERE active = 1 AND role IN ('admin', 'super_admin') ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END, name ASC",
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => stripUserSecrets(mapUserRow(r)));
}

export function listAllUsersPublic(): UserAccount[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM users ORDER BY CASE role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 WHEN 'principal' THEN 2 WHEN 'hod' THEN 3 ELSE 4 END, name ASC",
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => stripUserSecrets(mapUserRow(r)));
}

export function resolveSessionFromToken(token: string | undefined): {
  signedOut: boolean;
  user: UserAccount | null;
} {
  if (token) {
    const payload = verifySessionToken(token);
    if (!payload || payload.signedOut) {
      return { signedOut: true, user: null };
    }
    const found = getUserRecordById(payload.sub);
    if (!found || !found.active) {
      return { signedOut: true, user: null };
    }
    return { signedOut: false, user: stripUserSecrets(found) };
  }

  // No session cookie present
  if (process.env.BUILDX_REQUIRE_LOGIN === 'true') {
    return { signedOut: true, user: null };
  }

  const defaultSuperAdmin = getUserRecordById('usr-super-1');
  if (!defaultSuperAdmin || !defaultSuperAdmin.active) {
    return { signedOut: true, user: null };
  }

  // Once an admin password has been set, require explicit sign-in
  if (defaultSuperAdmin.passwordHash) {
    return { signedOut: true, user: null };
  }

  return { signedOut: false, user: stripUserSecrets(defaultSuperAdmin) };
}

export function readSessionFromRequest(req: NextRequest): {
  signedOut: boolean;
  user: UserAccount | null;
} {
  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionFromToken(cookie);
}

export function attachSessionCookie(
  res: NextResponse,
  signedOut: boolean,
  req?: NextRequest,
  user?: { id: string; role: RoleId },
): void {
  const token = signSessionToken({
    sub: user?.id ?? 'usr-super-1',
    role: user?.role ?? 'super_admin',
    signedOut,
    iat: Date.now(),
  });
  const isHttps = req
    ? req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:'
    : process.env.NODE_ENV === 'production';

  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
    `Max-Age=${60 * 60 * 24 * 7}`,
  ];
  res.headers.append('Set-Cookie', cookieParts.join('; '));
}

export function verifyRequestOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const forwardedHost = req.headers.get('x-forwarded-host');
  const host = forwardedHost || req.headers.get('host');
  if (!host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

export function listAssignableEventCoordinators(): UserAccount[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM users WHERE active = 1 AND role IN ('super_admin', 'admin', 'organization_lead', 'domain_lead', 'hod') ORDER BY role ASC, name ASC",
    )
    .all() as Record<string, unknown>[];
  return rows.map((row) => stripUserSecrets(mapUserRow(row)));
}

export function createOrLinkOrganizationLeadUser(input: {
  name: string;
  email: string;
  role: 'organization_lead' | 'domain_lead';
  title: string;
  organizationId: string;
  organizationName: string;
  domainId?: string;
  domainName?: string;
  departmentCode?: string;
  studentId?: string;
  phone?: string;
}): UserAccount {
  const db = getDb();
  const emailLower = input.email.trim().toLowerCase();
  const existing = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1')
    .get(emailLower) as Record<string, unknown> | undefined;

  if (existing) {
    const existingRole = String(existing.role) as RoleId;
    const preservePrivileged = existingRole === 'super_admin' || existingRole === 'admin';
    const nextRole: RoleId = preservePrivileged
      ? existingRole
      : existingRole === 'organization_lead' && input.role === 'domain_lead'
        ? 'organization_lead'
        : input.role;

    db.prepare(
      `UPDATE users SET
        name = COALESCE(NULLIF(?, ''), name),
        role = ?,
        title = ?,
        organization_id = ?,
        organization_name = ?,
        domain_id = COALESCE(?, domain_id),
        domain_name = COALESCE(?, domain_name),
        department_code = COALESCE(NULLIF(?, ''), department_code),
        student_id = COALESCE(NULLIF(?, ''), student_id),
        phone = COALESCE(NULLIF(?, ''), phone),
        active = 1,
        updated_at = ?
      WHERE id = ?`,
    ).run(
      input.name.trim(),
      nextRole,
      input.title.trim(),
      input.organizationId,
      input.organizationName,
      input.domainId ?? null,
      input.domainName ?? null,
      input.departmentCode ?? null,
      input.studentId ?? null,
      input.phone ?? null,
      new Date().toISOString(),
      String(existing.id),
    );
    const updated = getUserRecordById(String(existing.id));
    if (!updated) throw new Error('Failed to load updated organization lead user.');
    return stripUserSecrets(updated);
  }

  const userId = `usr-org-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (
      id, name, email, role, title, department_code, department_scopes_json,
      organization_id, organization_name, domain_id, domain_name,
      student_id, phone, active, password_hash, password_salt, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL, ?, ?)`,
  ).run(
    userId,
    input.name.trim(),
    input.email.trim(),
    input.role,
    input.title.trim(),
    input.departmentCode?.trim() || null,
    null,
    input.organizationId,
    input.organizationName,
    input.domainId ?? null,
    input.domainName ?? null,
    input.studentId?.trim() || null,
    input.phone?.trim() || null,
    now,
    now,
  );
  const created = getUserRecordById(userId);
  if (!created) throw new Error('Failed to load created organization lead user.');
  return stripUserSecrets(created);
}
