import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest } from '@/lib/auth';
import { getPublicBuildXState } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  const state = await getPublicBuildXState();
  if (session.signedOut) {
    return NextResponse.json({
      signedOut: true,
      platformName: state.settings.general.platformName,
      hasCustomPassword: Boolean(state.hasCustomPassword),
    });
  }
  return NextResponse.json({
    signedOut: false,
    state,
  });
}
