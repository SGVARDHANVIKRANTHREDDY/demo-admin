import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie, verifyRequestOrigin } from '@/lib/auth';
import { getPublicBuildXState, verifySignInPassword } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      identifier?: string;
      email?: string;
      password?: string;
    };
    const identifier =
      typeof body.identifier === 'string'
        ? body.identifier
        : typeof body.email === 'string'
          ? body.email
          : undefined;

    const check = await verifySignInPassword(
      typeof body.password === 'string' ? body.password : undefined,
      identifier,
    );
    if (!check.ok || !check.user) {
      return NextResponse.json(
        {
          error: check.error ?? 'Authentication failed.',
          requiresPassword: check.requiresPassword,
        },
        { status: 401 },
      );
    }

    const state = await getPublicBuildXState(check.user);
    const res = NextResponse.json({ signedOut: false, state, user: check.user });
    attachSessionCookie(res, false, req, { id: check.user.id, role: check.user.role });
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid sign-in request.' }, { status: 400 });
  }
}
