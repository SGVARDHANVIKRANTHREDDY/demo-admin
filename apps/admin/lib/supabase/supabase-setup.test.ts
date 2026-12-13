import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EMPTY_BUILDX_STATE,
  SYSTEM_ROLES,
  createEmptyBuildXState,
} from '@/lib/config/platform';
import { getNavigationForRole } from '@/lib/config/navigation';
import {
  canApproveOrganizationSubmissions,
  canCreateOrPublishEvent,
  canViewOrganization,
  canViewTicket,
} from '@/lib/permissions';
import {
  canViewAllContactNumbers,
  canViewSupportTicketContactNumber,
  sanitizeOrganizationMemberForViewer,
  sanitizeStudentForViewer,
} from '@/lib/privacy';
import {
  assertSupabaseAdminConfig,
  assertSupabasePublicConfig,
  getDataBackendMode,
  hasSupabasePublicEnv,
  SupabaseConfigError,
} from '@/lib/supabase/env';
import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  hasEmailPasswordIdentity,
  isVerifiedAuthEmail,
} from '@/lib/supabase/auth-helpers';
import type { RoleId, TicketRecord, UserAccount } from '@/types/buildx';

test('Supabase env validation detects missing public and admin config without leaking secrets', () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevMode = process.env.BUILDX_DATA_BACKEND;
  const prevDbPath = process.env.BUILDX_DB_PATH;

  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.BUILDX_DATA_BACKEND;
    delete process.env.BUILDX_DB_PATH;

    // Missing Supabase config must NEVER fall back to SQLite in runtime mode.
    assert.equal(hasSupabasePublicEnv(), false);
    assert.equal(getDataBackendMode(), 'supabase');

    // Legacy SQLite env flags are ignored; Supabase remains the sole runtime backend.
    process.env.BUILDX_DB_PATH = '/tmp/isolated-test.sqlite';
    assert.equal(getDataBackendMode(), 'supabase');
    delete process.env.BUILDX_DB_PATH;

    process.env.BUILDX_DATA_BACKEND = 'sqlite';
    assert.equal(getDataBackendMode(), 'supabase');
    delete process.env.BUILDX_DATA_BACKEND;

    assert.throws(
      () => assertSupabasePublicConfig(),
      (err: unknown) =>
        err instanceof SupabaseConfigError &&
        err.missingVars.includes('NEXT_PUBLIC_SUPABASE_URL') &&
        err.missingVars.includes('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    );

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_key';

    assert.equal(hasSupabasePublicEnv(), true);
    assert.equal(getDataBackendMode(), 'supabase');
    assert.deepEqual(assertSupabasePublicConfig(), {
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
    });

    assert.throws(
      () => assertSupabaseAdminConfig(),
      (err: unknown) =>
        err instanceof SupabaseConfigError &&
        err.missingVars.includes('SUPABASE_SERVICE_ROLE_KEY'),
    );
  } finally {
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (prevKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevKey;
    else delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (prevAnon !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
    else delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (prevSvc !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (prevMode !== undefined) process.env.BUILDX_DATA_BACKEND = prevMode;
    else delete process.env.BUILDX_DATA_BACKEND;
    if (prevDbPath !== undefined) process.env.BUILDX_DB_PATH = prevDbPath;
    else delete process.env.BUILDX_DB_PATH;
  }
});

test('Empty runtime baseline contains zero synthetic business records', () => {
  const empty = createEmptyBuildXState();
  assert.equal(empty.students.length, 0);
  assert.equal(empty.departments.length, 0);
  assert.equal(empty.principals.length, 0);
  assert.equal(empty.projects.length, 0);
  assert.equal(empty.auditLogs.length, 0);
  assert.equal(empty.emailLogs.length, 0);
  assert.equal(empty.mailbox.length, 0);
  assert.equal(EMPTY_BUILDX_STATE.students.length, 0);

  const roleIds = SYSTEM_ROLES.map((r) => r.id);
  for (const required of [
    'super_admin',
    'admin',
    'principal',
    'hod',
    'organization_lead',
    'domain_lead',
    'student',
  ]) {
    assert.ok(roleIds.includes(required as (typeof roleIds)[number]));
  }
});

test('Single navigation config scopes routes strictly by role without duplicate paths', () => {
  const superNav = getNavigationForRole({ role: 'super_admin' });
  const superPaths = [...superNav.workspace, ...superNav.administration].map((n) => n.path);
  assert.equal(new Set(superPaths).size, superPaths.length);
  assert.ok(superPaths.includes('/tickets'));
  assert.ok(superPaths.includes('/events'));
  assert.ok(superPaths.includes('/organizations'));
  assert.ok(superPaths.includes('/settings'));

  const studentNav = getNavigationForRole({ role: 'student' });
  assert.equal(studentNav.administration.length, 0);
  assert.ok(!studentNav.workspace.some((n) => n.path === '/settings'));

  const orgLeadNav = getNavigationForRole({
    role: 'organization_lead',
    organizationId: 'org-gdg',
    organizationName: 'GDG On Campus',
  });
  assert.equal(orgLeadNav.administration.length, 0);
  assert.ok(orgLeadNav.workspace.some((n) => n.path === '/organizations/org-gdg'));
});

function resolveRepoRoot(): string {
  if (fs.existsSync(path.join(process.cwd(), 'supabase'))) return process.cwd();
  return path.resolve(process.cwd(), '..', '..');
}

function resolveAdminRoot(): string {
  if (fs.existsSync(path.join(process.cwd(), 'src', 'app'))) return process.cwd();
  return path.join(process.cwd(), 'apps', 'admin');
}

test('Supabase SQL migrations cover every table with RLS and safe privacy views', () => {
  const repoRoot = resolveRepoRoot();
  const schemaPath = path.join(
    repoRoot,
    'supabase',
    'migrations',
    '202612120001_buildx_schema.sql',
  );
  const rlsPath = path.join(
    repoRoot,
    'supabase',
    'migrations',
    '202612120002_rls_and_privacy.sql',
  );

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const rlsSql = fs.readFileSync(rlsPath, 'utf8');

  const createdTables = [...schemaSql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map(
    (m) => m[1],
  );
  const rlsEnabledTables = [
    ...rlsSql.matchAll(/ALTER TABLE public\.(\w+) ENABLE ROW LEVEL SECURITY;/g),
  ].map((m) => m[1]);

  assert.ok(createdTables.length >= 40);
  for (const tbl of createdTables) {
    assert.ok(
      rlsEnabledTables.includes(tbl),
      `Missing ENABLE ROW LEVEL SECURITY for table public.${tbl}`,
    );
  }

  for (const safeView of [
    'students_safe',
    'principals_safe',
    'organizations_safe',
    'organization_members_safe',
    'event_registrations_safe',
  ]) {
    assert.ok(
      rlsSql.includes(`CREATE OR REPLACE VIEW public.${safeView}`),
      `Missing safe view ${safeView}`,
    );
  }

  assert.ok(rlsSql.includes('CREATE OR REPLACE FUNCTION public.get_authorized_ticket_contact'));
  assert.ok(rlsSql.includes("ticket_type = 'Student Support'"));
  assert.ok(rlsSql.includes('INSERT INTO public.contact_access_logs'));

  const storageSqlPath = path.join(
    resolveRepoRoot(),
    'supabase',
    'migrations',
    '202612120004_storage_and_helpers.sql',
  );
  const storageSql = fs.readFileSync(storageSqlPath, 'utf8');
  assert.ok(storageSql.includes('CREATE TABLE IF NOT EXISTS public.stored_files'));
  assert.ok(storageSql.includes('ALTER TABLE public.stored_files ENABLE ROW LEVEL SECURITY;'));
  assert.ok(storageSql.includes("'buildx-media'"));
  assert.ok(storageSql.includes("'buildx-private'"));
  assert.ok(storageSql.includes('CREATE POLICY bx_storage_staff_all ON storage.objects'));
});

test('Seven-role RBAC scopes, org boundaries, and contact privacy gates hold strictly', () => {
  const mkUser = (role: RoleId, extra?: Partial<UserAccount>): UserAccount => ({
    id: `u-${role}`,
    name: `${role} user`,
    email: `${role}@buildx.edu`,
    role,
    active: true,
    createdAt: '2026-01-01',
    ...extra,
  });

  const superAdmin = mkUser('super_admin');
  const admin = mkUser('admin');
  const principal = mkUser('principal');
  const hod = mkUser('hod', { departmentCode: 'CSE' });
  const orgLead = mkUser('organization_lead', { organizationId: 'org-1' });
  const domainLead = mkUser('domain_lead', { organizationId: 'org-1', domainId: 'dom-1' });
  const student = mkUser('student', { departmentCode: 'CSE', studentId: '24CS001' });

  // Contact numbers: only Super Admin globally; Admins only on assigned Student Support ticket
  assert.equal(canViewAllContactNumbers(superAdmin), true);
  assert.equal(canViewAllContactNumbers(admin), false);
  assert.equal(canViewAllContactNumbers(orgLead), false);
  assert.equal(canViewAllContactNumbers(hod), false);

  const supportTicket: TicketRecord = {
    id: 'tkt-1',
    ticketNumber: 'BX-TKT-000001',
    title: 'Login issue',
    description: 'Cannot log in',
    category: 'Login Problems',
    ticketType: 'Student Support',
    source: 'Student Portal',
    status: 'Assigned',
    priority: 'High',
    requesterName: 'Student A',
    requesterEmail: 'student@buildx.edu',
    requesterRole: 'Student',
    assignedAdminId: admin.id,
    contactInfo: '+91 90000 11111',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
  assert.equal(canViewSupportTicketContactNumber(admin, supportTicket), true);
  assert.equal(canViewSupportTicketContactNumber(mkUser('admin', { id: 'other-adm' }), supportTicket), false);
  assert.equal(canViewTicket(hod, supportTicket, []), false);
  assert.equal(canViewTicket(principal, supportTicket, []), false);

  // Student & member phone redaction for non-Super Admin
  assert.equal(
    sanitizeStudentForViewer(
      {
        id: 'stu-1',
        name: 'A',
        email: 'a@buildx.edu',
        studentId: '24CS001',
        departmentCode: 'CSE',
        year: 2,
        status: 'Active',
        joinedDate: '2026-01-01',
        projectsCount: 0,
        phone: '+91 99999 00000',
      },
      admin,
    ).phone,
    undefined,
  );
  assert.equal(
    sanitizeOrganizationMemberForViewer(
      {
        id: 'm-1',
        organizationId: 'org-1',
        name: 'B',
        email: 'b@buildx.edu',
        phone: '+91 88888 00000',
        hierarchyTier: 'Executive',
        leadershipRole: 'Executive Member',
        roleTitle: 'Exec',
        departmentCode: 'CSE',
        joinedDate: '2026-01-01',
        status: 'Active',
        approvalStatus: 'Approved',
      },
      orgLead,
    ).phone,
    undefined,
  );

  // Org scoping & approvals: orgLead scoped to org-1 and cannot approve submissions
  assert.equal(canViewOrganization(orgLead, 'org-1'), true);
  assert.equal(canViewOrganization(orgLead, 'org-2'), false);
  assert.equal(canApproveOrganizationSubmissions(superAdmin), true);
  assert.equal(canApproveOrganizationSubmissions(orgLead), false);
  assert.equal(canApproveOrganizationSubmissions(domainLead), false);
  assert.equal(canCreateOrPublishEvent(orgLead, 'org-1'), true);
  assert.equal(canCreateOrPublishEvent(orgLead, 'org-2'), false);
  assert.equal(canCreateOrPublishEvent(student, 'org-1'), false);
});

test('Layout and state API fail fast with SupabaseConfigError instead of falling back to SQLite', () => {
  const adminRoot = resolveAdminRoot();
  const layoutSrc = fs.readFileSync(path.join(adminRoot, 'src', 'app', 'layout.tsx'), 'utf8');
  const stateApiSrc = fs.readFileSync(
    path.join(adminRoot, 'src', 'app', 'api', 'state', 'route.ts'),
    'utf8',
  );
  assert.ok(layoutSrc.includes('SupabaseConfigError'));
  assert.ok(layoutSrc.includes('Supabase Connection Not Configured'));
  assert.ok(stateApiSrc.includes('SupabaseConfigError'));
  assert.ok(stateApiSrc.includes('status: 503'));
});

test('Email ownership check and OAuth has_password guard prevent unsafe linking', () => {
  const unconfirmedUser = {
    id: 'auth-1',
    email: 'user@buildx.edu',
    email_confirmed_at: null,
    app_metadata: { provider: 'email', providers: ['email'] },
    identities: [{ provider: 'email' }],
  } as unknown as SupabaseAuthUser;
  assert.equal(isVerifiedAuthEmail(unconfirmedUser), false);

  const confirmedOAuthUser = {
    id: 'auth-2',
    email: 'oauth@buildx.edu',
    email_confirmed_at: '2026-12-12T00:00:00Z',
    app_metadata: { provider: 'google', providers: ['google'] },
    identities: [{ provider: 'google' }],
  } as unknown as SupabaseAuthUser;
  assert.equal(isVerifiedAuthEmail(confirmedOAuthUser), true);
  assert.equal(hasEmailPasswordIdentity(confirmedOAuthUser), false);

  const confirmedEmailUser = {
    id: 'auth-3',
    email: 'admin@buildx.edu',
    email_confirmed_at: '2026-12-12T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    identities: [{ provider: 'email' }],
  } as unknown as SupabaseAuthUser;
  assert.equal(isVerifiedAuthEmail(confirmedEmailUser), true);
  assert.equal(hasEmailPasswordIdentity(confirmedEmailUser), true);
});

test('Hardening migration enforces security_invoker on all five safe views and client code never uses service role', () => {
  const repoRoot = resolveRepoRoot();
  const adminRoot = resolveAdminRoot();
  const hardeningSql = fs.readFileSync(
    path.join(
      repoRoot,
      'supabase',
      'migrations',
      '202612130001_privacy_views_and_rls_hardening.sql',
    ),
    'utf8',
  );
  for (const viewName of [
    'students_safe',
    'principals_safe',
    'organizations_safe',
    'organization_members_safe',
    'event_registrations_safe',
  ]) {
    assert.ok(
      hardeningSql.includes(`ALTER VIEW public.${viewName} SET (security_invoker = true);`),
      `Missing security_invoker hardening for ${viewName}`,
    );
  }

  const clientRoots = [
    path.join('src', 'components'),
    path.join('src', 'context'),
    path.join('src', 'app', 'activate'),
    path.join('src', 'app', 'verify'),
  ];
  for (const root of clientRoots) {
    const absRoot = path.join(adminRoot, root);
    if (!fs.existsSync(absRoot)) continue;
    const stack = [absRoot];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          assert.ok(
            !src.includes('SUPABASE_SERVICE_ROLE_KEY') && !src.includes('createSupabaseAdminClient'),
            `Client code must never reference service role key or admin client: ${full}`,
          );
        }
      }
    }
  }
});
