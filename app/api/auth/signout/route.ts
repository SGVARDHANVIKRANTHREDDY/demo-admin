import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { attachSessionCookie } from '@/lib/auth';
import { recordSignOutEvent } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const state = await recordSignOutEvent();
  const res = NextResponse.json({
    signedOut: true,
    platformName: state.settings.general.platformName,
    hasCustomPassword: Boolean(state.hasCustomPassword),
  });
  attachSessionCookie(res, true, req);
  return res;
}
