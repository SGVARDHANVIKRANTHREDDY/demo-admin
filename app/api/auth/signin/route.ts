import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie, verifyRequestOrigin } from '@/lib/auth';
import { getPublicBuildXState, verifySignInPassword } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { password?: string };
    const check = await verifySignInPassword(
      typeof body.password === 'string' ? body.password : undefined,
    );
    if (!check.ok) {
      return NextResponse.json(
        { error: check.error ?? 'Authentication failed.', requiresPassword: check.requiresPassword },
        { status: 401 },
      );
    }

    const state = await getPublicBuildXState();
    const res = NextResponse.json({ signedOut: false, state });
    attachSessionCookie(res, false, req);
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid sign-in request.' }, { status: 400 });
  }
}
