import { NextRequest, NextResponse } from 'next/server';
import { validateCampusEventInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import {
  deleteCampusEventOnServer,
  getPublicBuildXState,
  updateCampusEventOnServer,
} from '@/lib/server-store';
import type { CampusEventStatus, EventFacilitator } from '@/types/buildx';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const { id } = await context.params;
  const state = await getPublicBuildXState();
  const existing = (state.events ?? []).find((e) => e.id === id);
  if (!existing) {
    return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
  }

  try {
    const body = (await req.json()) as {
      title?: string;
      category?: string;
      description?: string;
      departmentCode?: string;
      hostingClub?: string;
      collaboratingClubs?: string[];
      facilitators?: EventFacilitator[];
      venue?: string;
      capacity?: number;
      startAt?: string;
      endAt?: string;
      status?: CampusEventStatus;
      bannerImageId?: string;
      bannerImageUrl?: string;
      bannerFileName?: string;
      clearBanner?: boolean;
    };

    const nextStatus: CampusEventStatus =
      body.status === 'Draft' || body.status === 'Published'
        ? body.status
        : existing.status;

    const merged = {
      title: body.title ?? existing.title,
      category: body.category ?? existing.category,
      description: body.description ?? existing.description,
      departmentCode: body.departmentCode ?? existing.departmentCode,
      hostingClub: body.hostingClub ?? existing.hostingClub,
      collaboratingClubs: Array.isArray(body.collaboratingClubs)
        ? body.collaboratingClubs
        : existing.collaboratingClubs,
      facilitators: Array.isArray(body.facilitators)
        ? body.facilitators
        : existing.facilitators,
      venue: body.venue ?? existing.venue,
      capacity: body.capacity !== undefined ? Number(body.capacity) : existing.capacity,
      startAt: body.startAt ?? existing.startAt,
      endAt: body.endAt ?? existing.endAt,
      status: nextStatus,
    };

    const check = validateCampusEventInput(merged);
    if (!check.valid) {
      return NextResponse.json({ errors: check.errors }, { status: 400 });
    }

    const result = await updateCampusEventOnServer(id, {
      ...merged,
      bannerImageId: body.bannerImageId,
      bannerImageUrl: body.bannerImageUrl,
      bannerFileName: body.bannerFileName,
      clearBanner: body.clearBanner,
    });

    if (!result) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: 'Invalid event update payload.' }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const { id } = await context.params;
  const nextState = await deleteCampusEventOnServer(id);
  if (!nextState) {
    return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
  }

  return NextResponse.json({ state: nextState });
}
