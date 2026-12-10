import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { listActiveAssignees, listAssignableEventCoordinators } from '@/lib/auth';
import {
  getEventDetailBundle,
  updateEventRecord,
  type CreateOrUpdateEventInput,
} from '@/lib/events';
import { canManageEvent } from '@/lib/permissions';
import { sanitizeUserAccountForViewer } from '@/lib/privacy';
import type { EventStatus } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const bundle = getEventDetailBundle(id, auth.user);
  if (!bundle) {
    return NextResponse.json({ error: 'Event not found or access denied.' }, { status: 404 });
  }

  return NextResponse.json({
    ...bundle,
    assignableAdmins:
      auth.user.role === 'super_admin' ||
      auth.user.role === 'admin' ||
      auth.user.role === 'organization_lead'
        ? listActiveAssignees().map((u) => sanitizeUserAccountForViewer(u, auth.user))
        : [],
    assignableCoordinators:
      auth.user.role === 'super_admin' ||
      auth.user.role === 'admin' ||
      auth.user.role === 'organization_lead'
        ? listAssignableEventCoordinators().map((u) => sanitizeUserAccountForViewer(u, auth.user))
        : [],
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const bundle = getEventDetailBundle(id, auth.user);
  if (!bundle) {
    return NextResponse.json({ error: 'Event not found or access denied.' }, { status: 404 });
  }
  if (!canManageEvent(auth.user, bundle.event)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<CreateOrUpdateEventInput> & {
      status?: EventStatus;
      cancelledReason?: string;
    };
    const event = await updateEventRecord(id, body, auth.user);
    return NextResponse.json({ event });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update event.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
