import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { listActiveAssignees } from '@/lib/auth';
import { getPublicBuildXState } from '@/lib/server-store';
import {
  getTicketDetailBundleForUser,
  updateTicketPriorityOnServer,
  updateTicketStatusOnServer,
} from '@/lib/tickets';
import { TICKET_PRIORITIES, TICKET_STATUSES } from '@/lib/tickets-helpers';
import type { TicketPriority, TicketStatus } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const res = getTicketDetailBundleForUser(id, auth.user);
  if (res.status !== 200) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  const assignees =
    auth.user.role === 'super_admin' ? listActiveAssignees() : [];

  return NextResponse.json({ bundle: res.bundle, assignees });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  try {
    const body = (await req.json()) as {
      priority?: TicketPriority;
      status?: TicketStatus;
      note?: string;
    };

    if (body.priority) {
      if (!TICKET_PRIORITIES.includes(body.priority)) {
        return NextResponse.json({ error: 'Invalid ticket priority.' }, { status: 400 });
      }
      const res = await updateTicketPriorityOnServer(id, body.priority, auth.user, body.note);
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
    }

    if (body.status) {
      if (!TICKET_STATUSES.includes(body.status)) {
        return NextResponse.json({ error: 'Invalid ticket status.' }, { status: 400 });
      }
      const res = await updateTicketStatusOnServer(id, body.status, auth.user, body.note);
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
    }

    const detail = getTicketDetailBundleForUser(id, auth.user);
    if (detail.status !== 200) {
      return NextResponse.json({ error: detail.error }, { status: detail.status });
    }
    const state = await getPublicBuildXState(auth.user);
    return NextResponse.json({ bundle: detail.bundle, state });
  } catch {
    return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400 });
  }
}

