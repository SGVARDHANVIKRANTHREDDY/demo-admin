import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { markNotificationsReadOnServer } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json().catch(() => ({}))) as { id?: string };
    const state = await markNotificationsReadOnServer(
      typeof body.id === 'string' ? body.id : undefined,
    );
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
}
