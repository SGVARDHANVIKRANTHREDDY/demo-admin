import 'server-only';

import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';
import { hasSupabaseAdminEnv, SupabaseConfigError } from '@/lib/supabase/env';
import type { RoleId, UserAccount } from '@/types/buildx';
import type { Database } from '@/types/database';

type ProfileRow = Database['public']['Tables']['profiles']['Row'];

export type AuthSessionState =
  | 'authenticated'
  | 'signed_out'
  | 'missing_profile'
  | 'inactive_profile';

export interface ResolvedSupabaseSession {
  authState: AuthSessionState;
  signedOut: boolean;
  user: UserAccount | null;
  authEmail?: string;
}

const VALID_ROLES: RoleId[] = [
  'super_admin',
  'admin',
  'principal',
  'hod',
  'organization_lead',
  'domain_lead',
  'student',
];

function mapProfileRowToUserAccount(row: ProfileRow): UserAccount {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as RoleId,
    title: row.title ?? undefined,
    departmentCode: row.department_code ?? undefined,
    departmentScopes: row.department_scopes ?? [],
    organizationId: row.organization_id ?? undefined,
    organizationName: row.organization_name ?? undefined,
    domainId: row.domain_id ?? undefined,
    domainName: row.domain_name ?? undefined,
    studentId: row.student_id ?? undefined,
    phone: row.phone ?? undefined,
    active: row.active,
    hasPassword: row.has_password,
    createdAt: row.created_at,
  };
}

import {
  hasEmailPasswordIdentity,
  isVerifiedAuthEmail,
} from '@/lib/supabase/auth-helpers';
export { hasEmailPasswordIdentity, isVerifiedAuthEmail };

export async function findSupabaseAuthUserByEmail(
  email: string,
): Promise<SupabaseAuthUser | null> {
  if (!hasSupabaseAdminEnv()) return null;
  const admin = createSupabaseAdminClient();
  const target = email.trim().toLowerCase();
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users) return null;
    const found = data.users.find((u) => u.email?.trim().toLowerCase() === target);
    if (found) return found;
    if (data.users.length < perPage) return null;
    page += 1;
  }
}

export async function resolveProfileForAuthUser(
  authUser: SupabaseAuthUser,
  options?: { usedPasswordLogin?: boolean },
): Promise<ResolvedSupabaseSession> {
  const supabase = await createSupabaseServerClient();
  const { data: profileByUid } = await supabase
    .from('profiles')
    .select('*')
    .eq('auth_user_id', authUser.id)
    .maybeSingle();

  const shouldMarkPassword =
    Boolean(options?.usedPasswordLogin) && hasEmailPasswordIdentity(authUser);

  if (profileByUid) {
    if (!profileByUid.active) {
      return {
        authState: 'inactive_profile',
        signedOut: true,
        user: null,
        authEmail: authUser.email ?? profileByUid.email,
      };
    }

    if (shouldMarkPassword && !profileByUid.has_password && hasSupabaseAdminEnv()) {
      const admin = createSupabaseAdminClient();
      await admin
        .from('profiles')
        .update({ has_password: true, updated_at: new Date().toISOString() })
        .eq('id', profileByUid.id);
      return {
        authState: 'authenticated',
        signedOut: false,
        user: mapProfileRowToUserAccount({ ...profileByUid, has_password: true }),
      };
    }

    return {
      authState: 'authenticated',
      signedOut: false,
      user: mapProfileRowToUserAccount(profileByUid),
    };
  }

  // First-time sign-in link: match pre-provisioned profile ONLY if email ownership is verified
  // and the target profile is not already bound to a different Auth user.
  if (isVerifiedAuthEmail(authUser) && hasSupabaseAdminEnv() && authUser.email) {
    const admin = createSupabaseAdminClient();
    const { data: matched } = await admin
      .from('profiles')
      .select('*')
      .eq('email_lower', authUser.email.trim().toLowerCase())
      .maybeSingle();

    if (matched) {
      if (matched.auth_user_id && matched.auth_user_id !== authUser.id) {
        return {
          authState: 'missing_profile',
          signedOut: true,
          user: null,
          authEmail: authUser.email,
        };
      }
      if (!matched.active) {
        return {
          authState: 'inactive_profile',
          signedOut: true,
          user: null,
          authEmail: authUser.email,
        };
      }

      const nextHasPassword = Boolean(matched.has_password) || shouldMarkPassword;
      await admin
        .from('profiles')
        .update({
          auth_user_id: authUser.id,
          has_password: nextHasPassword,
          updated_at: new Date().toISOString(),
        })
        .eq('id', matched.id);

      return {
        authState: 'authenticated',
        signedOut: false,
        user: mapProfileRowToUserAccount({
          ...matched,
          auth_user_id: authUser.id,
          has_password: nextHasPassword,
        }),
      };
    }
  }

  return {
    authState: 'missing_profile',
    signedOut: true,
    user: null,
    authEmail: authUser.email ?? undefined,
  };
}

/**
 * Verifies the active Supabase Auth session and fetches the authoritative profile
 * & role mapping from `public.profiles`.
 */
export async function resolveSupabaseSession(): Promise<ResolvedSupabaseSession> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData.user) {
      return { authState: 'signed_out', signedOut: true, user: null };
    }

    return resolveProfileForAuthUser(authData.user);
  } catch (err) {
    if (err instanceof SupabaseConfigError) {
      throw err;
    }
    return { authState: 'signed_out', signedOut: true, user: null };
  }
}

export async function signInWithSupabasePassword(
  identifier: string,
  password: string,
): Promise<{
  ok: boolean;
  user?: UserAccount;
  error?: string;
  authState?: AuthSessionState;
  authEmail?: string;
  requiresPasswordReset?: boolean;
}> {
  const cleanIdentifier = identifier.trim();
  if (!cleanIdentifier || !password) {
    return { ok: false, error: 'Email and password are required.' };
  }

  let emailToUse = cleanIdentifier;
  if (!cleanIdentifier.includes('@') && hasSupabaseAdminEnv()) {
    const admin = createSupabaseAdminClient();
    const safeIdent = cleanIdentifier.replace(/[,%()]/g, '');
    const { data: byStudent } = await admin
      .from('profiles')
      .select('email')
      .or(`student_id.ilike.${safeIdent},id.eq.${safeIdent}`)
      .maybeSingle();
    if (byStudent?.email) {
      emailToUse = byStudent.email;
    }
  }

  if (!emailToUse.includes('@')) {
    return {
      ok: false,
      error: 'Please enter the institutional email address associated with your account.',
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: emailToUse.toLowerCase(),
    password,
  });

  if (error || !data.user) {
    return {
      ok: false,
      error:
        error?.message ||
        'Invalid login credentials. Use your Supabase Auth password or trigger a password reset.',
      requiresPasswordReset: true,
    };
  }

  const resolved = await resolveProfileForAuthUser(data.user, {
    usedPasswordLogin: true,
  });
  if (resolved.signedOut || !resolved.user) {
    await supabase.auth.signOut();
    return {
      ok: false,
      authState: resolved.authState,
      authEmail: resolved.authEmail ?? data.user.email ?? emailToUse.toLowerCase(),
      error:
        resolved.authState === 'inactive_profile'
          ? 'Your BuildX account has been deactivated or suspended. Contact a Super Admin.'
          : 'Your Supabase Auth user is verified, but no BuildX profile has been provisioned for this email yet. Ask a Super Admin to provision your account.',
    };
  }

  return { ok: true, authState: 'authenticated', user: resolved.user };
}

export async function signOutSupabaseSession(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
}

export async function updateSupabaseUserPassword(
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data: current } = await supabase.auth.getUser();
  if (!current.user) {
    return { ok: false, error: 'Authentication required.' };
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    return { ok: false, error: error.message };
  }

  const writer = hasSupabaseAdminEnv() ? createSupabaseAdminClient() : supabase;
  await writer
    .from('profiles')
    .update({ has_password: true, updated_at: new Date().toISOString() })
    .eq('auth_user_id', current.user.id);

  return { ok: true };
}

export async function requestSupabasePasswordResetEmail(
  email: string,
  redirectTo?: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function listSupabaseActiveAssignees(): Promise<UserAccount[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('active', true)
    .in('role', ['super_admin', 'admin'])
    .order('name', { ascending: true });

  return (data ?? []).map(mapProfileRowToUserAccount);
}

export async function listSupabaseAllProfiles(): Promise<UserAccount[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .order('name', { ascending: true });

  return (data ?? []).map(mapProfileRowToUserAccount);
}

export async function listSupabaseAssignableEventCoordinators(): Promise<UserAccount[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('active', true)
    .in('role', ['super_admin', 'admin', 'organization_lead', 'domain_lead', 'hod'])
    .order('role', { ascending: true })
    .order('name', { ascending: true });

  return (data ?? []).map(mapProfileRowToUserAccount);
}

export async function createOrLinkOrganizationLeadProfileInSupabase(input: {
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
}): Promise<UserAccount> {
  const writer = hasSupabaseAdminEnv()
    ? createSupabaseAdminClient()
    : await createSupabaseServerClient();
  const emailLower = input.email.trim().toLowerCase();
  const { data: existing } = await writer
    .from('profiles')
    .select('*')
    .eq('email_lower', emailLower)
    .maybeSingle();

  if (existing) {
    const existingRole = existing.role as RoleId;
    const preservePrivileged = existingRole === 'super_admin' || existingRole === 'admin';
    const nextRole: RoleId = preservePrivileged
      ? existingRole
      : existingRole === 'organization_lead' && input.role === 'domain_lead'
        ? 'organization_lead'
        : input.role;

    const { data: updated, error } = await writer
      .from('profiles')
      .update({
        name: input.name.trim() || existing.name,
        role: nextRole,
        title: input.title.trim(),
        organization_id: input.organizationId,
        organization_name: input.organizationName,
        domain_id: input.domainId ?? existing.domain_id,
        domain_name: input.domainName ?? existing.domain_name,
        department_code: input.departmentCode?.trim() || existing.department_code,
        student_id: input.studentId?.trim() || existing.student_id,
        phone: input.phone?.trim() || existing.phone,
        active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error || !updated) throw new Error(error?.message || 'Failed to update organization lead profile.');
    return mapProfileRowToUserAccount(updated);
  }

  const profileId = `usr-org-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const verifiedExistingAuth = await findSupabaseAuthUserByEmail(emailLower);
  const { data: created, error } = await writer
    .from('profiles')
    .insert({
      id: profileId,
      auth_user_id:
        verifiedExistingAuth && isVerifiedAuthEmail(verifiedExistingAuth)
          ? verifiedExistingAuth.id
          : null,
      name: input.name.trim(),
      email: emailLower,
      role: input.role,
      title: input.title.trim(),
      department_code: input.departmentCode?.trim() || null,
      organization_id: input.organizationId,
      organization_name: input.organizationName,
      domain_id: input.domainId ?? null,
      domain_name: input.domainName ?? null,
      student_id: input.studentId?.trim() || null,
      phone: input.phone?.trim() || null,
      active: true,
      has_password: false,
    })
    .select('*')
    .single();
  if (error || !created) throw new Error(error?.message || 'Failed to create organization lead profile.');
  return mapProfileRowToUserAccount(created);
}

/**
 * Invites an authorized institutional member via Supabase Auth so they set their
 * own password without generating shared or plain-text passwords.
 */
export async function inviteUserViaSupabaseAuth(input: {
  profileId: string;
  email: string;
  name: string;
  role: RoleId;
  departmentCode?: string;
  organizationId?: string;
  organizationName?: string;
  domainId?: string;
  domainName?: string;
  redirectTo?: string;
}): Promise<{ invited: boolean; authUserId?: string; resetLinkGenerated?: boolean; error?: string }> {
  if (!hasSupabaseAdminEnv()) {
    return {
      invited: false,
      error: 'SUPABASE_SERVICE_ROLE_KEY is required to send Supabase Auth email invitations.',
    };
  }

  const cleanEmail = input.email.trim().toLowerCase();
  const admin = createSupabaseAdminClient();
  const existingProfileRes = await admin
    .from('profiles')
    .select('id, auth_user_id, has_password')
    .eq('email_lower', cleanEmail)
    .maybeSingle();
  const existingProfile = existingProfileRes.data;

  const existingAuthUser = await findSupabaseAuthUserByEmail(cleanEmail);
  let authUserId = existingProfile?.auth_user_id ?? existingAuthUser?.id ?? undefined;
  let resetLinkGenerated = false;

  if (!existingAuthUser) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(cleanEmail, {
      data: {
        name: input.name,
        role: input.role,
        organization_id: input.organizationId ?? null,
      },
      redirectTo: input.redirectTo,
    });
    if (error) {
      return { invited: false, error: error.message };
    }
    authUserId = data.user?.id;
  } else {
    const { error: recErr } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: cleanEmail,
      options: input.redirectTo ? { redirectTo: input.redirectTo } : undefined,
    });
    if (!recErr) {
      resetLinkGenerated = true;
    }
  }

  if (existingProfile) {
    await admin
      .from('profiles')
      .update({
        auth_user_id: existingProfile.auth_user_id ?? authUserId ?? null,
        name: input.name,
        role: existingProfile.id === 'usr-super-1' ? 'super_admin' : input.role,
        department_code: input.departmentCode ?? null,
        organization_id: input.organizationId ?? null,
        organization_name: input.organizationName ?? null,
        domain_id: input.domainId ?? null,
        domain_name: input.domainName ?? null,
        active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingProfile.id);
  } else {
    await admin.from('profiles').insert({
      id: input.profileId,
      auth_user_id: authUserId ?? null,
      name: input.name,
      email: cleanEmail,
      role: input.role,
      department_code: input.departmentCode ?? null,
      organization_id: input.organizationId ?? null,
      organization_name: input.organizationName ?? null,
      domain_id: input.domainId ?? null,
      domain_name: input.domainName ?? null,
      active: true,
      has_password: false,
    });
  }

  return { invited: true, authUserId, resetLinkGenerated };
}

/**
 * Super Admin / Staff Admin account provisioning across all 7 BuildX roles.
 * Public registration is strictly disallowed; privileged roles require `super_admin`.
 */
export async function provisionAccountInSupabase(
  input: {
    name: string;
    email: string;
    role: RoleId;
    title?: string;
    departmentCode?: string;
    departmentScopes?: string[];
    organizationId?: string;
    organizationName?: string;
    domainId?: string;
    domainName?: string;
    studentId?: string;
    phone?: string;
    active?: boolean;
    sendInvite?: boolean;
    redirectTo?: string;
  },
  actor: UserAccount,
): Promise<{
  account: UserAccount;
  invited: boolean;
  inviteNote?: string;
}> {
  if (!VALID_ROLES.includes(input.role)) {
    throw new Error('Invalid role specified.');
  }

  if (actor.role !== 'super_admin') {
    if (actor.role !== 'admin' || input.role !== 'student') {
      throw new Error('Only Super Admin accounts can provision non-student institutional accounts.');
    }
  }

  const cleanName = input.name.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanName) throw new Error('Account holder name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Valid institutional email is required.');
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('profiles')
    .select('*')
    .eq('email_lower', cleanEmail)
    .maybeSingle();

  if (existing?.id === 'usr-super-1' && input.role !== 'super_admin') {
    throw new Error('The primary Super Admin bootstrap account role cannot be downgraded.');
  }

  const existingAuthUser = await findSupabaseAuthUserByEmail(cleanEmail);
  const verifiedAuthId =
    existing?.auth_user_id ??
    (existingAuthUser && isVerifiedAuthEmail(existingAuthUser) ? existingAuthUser.id : null);

  const profileId =
    existing?.id ??
    `usr-${input.role.replace('_', '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const payload = {
    id: profileId,
    auth_user_id: verifiedAuthId,
    name: cleanName,
    email: cleanEmail,
    role: input.role,
    title: input.title?.trim() || null,
    department_code: input.departmentCode?.trim() || null,
    department_scopes: input.departmentScopes ?? existing?.department_scopes ?? [],
    organization_id: input.organizationId?.trim() || null,
    organization_name: input.organizationName?.trim() || null,
    domain_id: input.domainId?.trim() || null,
    domain_name: input.domainName?.trim() || null,
    student_id: input.studentId?.trim().toUpperCase() || null,
    phone: input.phone?.trim() || null,
    active: input.active ?? true,
    has_password: Boolean(existing?.has_password),
    updated_at: new Date().toISOString(),
  };

  let savedRow: ProfileRow | null = null;
  if (existing) {
    const { data, error } = await admin
      .from('profiles')
      .update(payload)
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to update provisioned profile.');
    savedRow = data;
  } else {
    const { data, error } = await admin
      .from('profiles')
      .insert(payload)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create provisioned profile.');
    savedRow = data;
  }

  if (savedRow.auth_user_id) {
    await admin.auth.admin
      .updateUserById(savedRow.auth_user_id, {
        ban_duration: savedRow.active ? 'none' : '876000h',
      })
      .catch(() => undefined);
  }

  let invited = false;
  let inviteNote: string | undefined;
  if (input.sendInvite && savedRow.active) {
    const inv = await inviteUserViaSupabaseAuth({
      profileId: savedRow.id,
      email: cleanEmail,
      name: cleanName,
      role: input.role,
      departmentCode: input.departmentCode,
      organizationId: input.organizationId,
      organizationName: input.organizationName,
      domainId: input.domainId,
      domainName: input.domainName,
      redirectTo: input.redirectTo,
    });
    invited = inv.invited;
    inviteNote = inv.error
      ? inv.error
      : inv.resetLinkGenerated
        ? 'Auth user already existed; generated recovery/activation flow cleanly.'
        : 'Supabase Auth email invitation dispatched.';

    // Reload linked profile in case invite populated auth_user_id
    const { data: reloaded } = await admin
      .from('profiles')
      .select('*')
      .eq('id', savedRow.id)
      .maybeSingle();
    if (reloaded) savedRow = reloaded;
  }

  return {
    account: mapProfileRowToUserAccount(savedRow),
    invited,
    inviteNote,
  };
}

export async function updateAccountLifecycleInSupabase(
  profileId: string,
  input: {
    action?: 'toggle_active' | 'set_active' | 'send_invite' | 'send_password_reset' | 'patch';
    active?: boolean;
    role?: RoleId;
    name?: string;
    title?: string;
    departmentCode?: string | null;
    phone?: string | null;
    redirectTo?: string;
  },
  actor: UserAccount,
): Promise<{ account: UserAccount; note: string }> {
  const admin = createSupabaseAdminClient();
  const { data: target } = await admin
    .from('profiles')
    .select('*')
    .eq('id', profileId)
    .maybeSingle();
  if (!target) {
    throw new Error('Target user profile not found.');
  }

  if (actor.role !== 'super_admin') {
    if (actor.role !== 'admin' || target.role !== 'student') {
      throw new Error('Only Super Admin accounts can modify institutional staff accounts.');
    }
  }

  if (input.action === 'send_invite') {
    const inv = await inviteUserViaSupabaseAuth({
      profileId: target.id,
      email: target.email,
      name: target.name,
      role: target.role as RoleId,
      departmentCode: target.department_code ?? undefined,
      organizationId: target.organization_id ?? undefined,
      organizationName: target.organization_name ?? undefined,
      domainId: target.domain_id ?? undefined,
      domainName: target.domain_name ?? undefined,
      redirectTo: input.redirectTo,
    });
    if (!inv.invited) {
      throw new Error(inv.error ?? 'Failed to dispatch invitation.');
    }
    const { data: refreshed } = await admin
      .from('profiles')
      .select('*')
      .eq('id', target.id)
      .single();
    return {
      account: mapProfileRowToUserAccount(refreshed ?? target),
      note: inv.resetLinkGenerated
        ? 'Auth account already existed; generated recovery flow.'
        : 'Supabase Auth invitation sent.',
    };
  }

  if (input.action === 'send_password_reset') {
    const res = await requestSupabasePasswordResetEmail(target.email, input.redirectTo);
    if (!res.ok) {
      throw new Error(res.error ?? 'Failed to send password reset email.');
    }
    return {
      account: mapProfileRowToUserAccount(target),
      note: `Password reset email triggered for ${target.email}.`,
    };
  }

  const nextActive =
    input.action === 'toggle_active'
      ? !target.active
      : input.active !== undefined
        ? Boolean(input.active)
        : target.active;

  const nextRole = (input.role ?? target.role) as RoleId;
  if (!VALID_ROLES.includes(nextRole)) {
    throw new Error('Invalid role specified.');
  }

  if (target.id === actor.id && !nextActive) {
    throw new Error('You cannot deactivate your own active session account.');
  }

  if (target.id === 'usr-super-1' && (!nextActive || nextRole !== 'super_admin')) {
    throw new Error('The primary Super Admin bootstrap account must remain active with super_admin role.');
  }

  if (target.role === 'super_admin' && (!nextActive || nextRole !== 'super_admin')) {
    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'super_admin')
      .eq('active', true);
    if ((count ?? 0) <= 1) {
      throw new Error('At least one active Super Admin account must remain enabled.');
    }
  }

  const updateFields: Database['public']['Tables']['profiles']['Update'] = {
    active: nextActive,
    role: nextRole,
    updated_at: new Date().toISOString(),
  };
  if (input.name !== undefined && input.name.trim()) updateFields.name = input.name.trim();
  if (input.title !== undefined) updateFields.title = input.title.trim() || null;
  if (input.departmentCode !== undefined) updateFields.department_code = input.departmentCode;
  if (input.phone !== undefined) updateFields.phone = input.phone;

  const { data: updated, error } = await admin
    .from('profiles')
    .update(updateFields)
    .eq('id', target.id)
    .select('*')
    .single();
  if (error || !updated) {
    throw new Error(error?.message || 'Failed to update profile.');
  }

  if (updated.auth_user_id) {
    await admin.auth.admin
      .updateUserById(updated.auth_user_id, {
        ban_duration: updated.active ? 'none' : '876000h',
      })
      .catch(() => undefined);
  }

  return {
    account: mapProfileRowToUserAccount(updated),
    note: updated.active ? 'Account active and enabled.' : 'Account deactivated and Auth access revoked.',
  };
}
