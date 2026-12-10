import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie, verifyRequestOrigin } from '@/lib/auth';
import {
  activateOrganizationLeadAccount,
  inspectOrganizationInvitationToken,
} from '@/lib/organizations';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return NextResponse.json({ valid: false, reason: 'Missing activation token.' }, { status: 400 });
  }
  const result = inspectOrganizationInvitationToken(token);
  return NextResponse.json(result, { status: result.valid ? 200 : 400 });
}

export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { token?: string; password?: string };
    if (!body.token?.trim() || !body.password) {
      return NextResponse.json(
        { error: 'Activation token and password are required.' },
        { status: 400 },
      );
    }

    const { user, invitation } = await activateOrganizationLeadAccount({
      token: body.token.trim(),
      password: body.password,
    });

    const res = NextResponse.json({ user, invitation });
    attachSessionCookie(res, false, req, { id: user.id, role: user.role });
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Account activation failed.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
