import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest, verifyRequestOrigin } from '@/lib/auth';

export function guardMutation(req: NextRequest): NextResponse | null {
  if (!verifyRequestOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const session = readSessionFromRequest(req);
  if (session.signedOut) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  return null;
}

export function guardRead(req: NextRequest): NextResponse | null {
  const session = readSessionFromRequest(req);
  if (session.signedOut) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  return null;
}
