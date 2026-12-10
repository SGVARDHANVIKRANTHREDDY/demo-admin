import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { attachSessionCookie } from '@/lib/auth';
import { recordSignOutEvent } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const state = await recordSignOutEvent();
  const res = NextResponse.json({
    signedOut: true,
    platformName: state.settings.general.platformName,
    hasCustomPassword: Boolean(auth.user.hasPassword),
  });
  attachSessionCookie(res, true, req, { id: auth.user.id, role: auth.user.role });
  return res;
}
