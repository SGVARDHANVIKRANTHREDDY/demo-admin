import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { listActiveAssignees, listAssignableEventCoordinators } from '@/lib/auth';
import {
  createEventRecord,
  getEventSummaryStatsForUser,
  listEventsForUser,
  type CreateOrUpdateEventInput,
} from '@/lib/events';
import { canCreateOrPublishEvent } from '@/lib/permissions';
import { sanitizeUserAccountForViewer } from '@/lib/privacy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const events = listEventsForUser(auth.user);
  const stats = getEventSummaryStatsForUser(auth.user);
  const assignableAdmins =
    auth.user.role === 'super_admin' ||
    auth.user.role === 'admin' ||
    auth.user.role === 'organization_lead'
      ? listActiveAssignees().map((u) => sanitizeUserAccountForViewer(u, auth.user))
      : [];
  const assignableCoordinators =
    auth.user.role === 'super_admin' ||
    auth.user.role === 'admin' ||
    auth.user.role === 'organization_lead'
      ? listAssignableEventCoordinators().map((u) => sanitizeUserAccountForViewer(u, auth.user))
      : [];

  return NextResponse.json({
    events,
    stats,
    assignableAdmins,
    assignableCoordinators,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = (await req.json()) as CreateOrUpdateEventInput;
    if (!canCreateOrPublishEvent(auth.user, body.organizationId)) {
      return NextResponse.json(
        { error: 'Only Super Admin or scoped Organization Leads can create events.' },
        { status: 403 },
      );
    }
    const event = await createEventRecord(body, auth.user);
    return NextResponse.json({ event }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create event.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
