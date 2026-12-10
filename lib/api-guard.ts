import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest, verifyRequestOrigin } from '@/lib/auth';
import type { RoleId, UserAccount } from '@/types/buildx';

export function guardMutation(req: NextRequest): NextResponse | null {
  if (!verifyRequestOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const session = readSessionFromRequest(req);
  if (session.signedOut || !session.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (
    session.user.role === 'student' ||
    session.user.role === 'organization_lead' ||
    session.user.role === 'domain_lead'
  ) {
    return NextResponse.json({ error: 'Insufficient permissions.' }, { status: 403 });
  }
  return null;
}

export function guardRead(req: NextRequest): NextResponse | null {
  const session = readSessionFromRequest(req);
  if (session.signedOut || !session.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (
    session.user.role === 'student' ||
    session.user.role === 'organization_lead' ||
    session.user.role === 'domain_lead'
  ) {
    return NextResponse.json({ error: 'Insufficient permissions.' }, { status: 403 });
  }
  return null;
}

export function requireAuth(
  req: NextRequest,
  options?: {
    requireOrigin?: boolean;
    allowedRoles?: RoleId[];
  },
): { user: UserAccount; errorResponse: null } | { user: null; errorResponse: NextResponse } {
  if (options?.requireOrigin && !verifyRequestOrigin(req)) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 }),
    };
  }

  const session = readSessionFromRequest(req);
  if (session.signedOut || !session.user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }

  if (options?.allowedRoles && !options.allowedRoles.includes(session.user.role)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'You do not have permission to perform this action.' },
        { status: 403 },
      ),
    };
  }

  return { user: session.user, errorResponse: null };
}

export function requireStaffAuth(
  req: NextRequest,
  options?: { requireOrigin?: boolean },
) {
  return requireAuth(req, {
    requireOrigin: options?.requireOrigin,
    allowedRoles: ['super_admin', 'admin', 'principal', 'hod'],
  });
}
