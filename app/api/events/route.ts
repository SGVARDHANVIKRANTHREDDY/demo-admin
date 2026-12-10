import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { listActiveAssignees } from '@/lib/auth';
import {
  createEventRecord,
  getEventSummaryStatsForUser,
  listEventsForUser,
  type CreateOrUpdateEventInput,
} from '@/lib/events';
import { canCreateOrPublishEvent } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const events = listEventsForUser(auth.user);
  const stats = getEventSummaryStatsForUser(auth.user);
  const assignableAdmins =
    auth.user.role === 'super_admin' || auth.user.role === 'admin'
      ? listActiveAssignees()
      : [];

  return NextResponse.json({
    events,
    stats,
    assignableAdmins,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canCreateOrPublishEvent(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admin accounts can create events.' },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as CreateOrUpdateEventInput;
    const event = await createEventRecord(body, auth.user);
    return NextResponse.json({ event }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create event.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
