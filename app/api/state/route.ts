import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest } from '@/lib/auth';
import { getPublicBuildXState } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  if (session.signedOut || !session.user) {
    const state = await getPublicBuildXState(null);
    return NextResponse.json({
      signedOut: true,
      platformName: state.settings.general.platformName,
      hasCustomPassword: Boolean(state.hasCustomPassword),
    });
  }
  const state = await getPublicBuildXState(session.user);
  return NextResponse.json({
    signedOut: false,
    state,
  });
}
