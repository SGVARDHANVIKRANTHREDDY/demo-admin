import { NextRequest, NextResponse } from 'next/server';
import { validateCampusEventInput } from '@/lib/analytics';
import { guardMutation, guardRead } from '@/lib/api-guard';
import {
  createCampusEventOnServer,
  getPublicBuildXState,
} from '@/lib/server-store';
import type { CampusEventStatus, EventFacilitator } from '@/types/buildx';

export async function GET(req: NextRequest) {
  const denied = guardRead(req);
  if (denied) return denied;
  const state = await getPublicBuildXState();
  return NextResponse.json({ events: state.events ?? [] });
}

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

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
    };

    const status: CampusEventStatus = body.status === 'Draft' ? 'Draft' : 'Published';
    const capacity = Number(body.capacity ?? 100);
    const facilitators = Array.isArray(body.facilitators) ? body.facilitators : [];
    const collaboratingClubs = Array.isArray(body.collaboratingClubs)
      ? body.collaboratingClubs
      : [];

    const check = validateCampusEventInput({
      title: body.title ?? '',
      category: body.category ?? '',
      departmentCode: body.departmentCode ?? '',
      hostingClub: body.hostingClub ?? '',
      venue: body.venue ?? '',
      capacity,
      startAt: body.startAt ?? '',
      endAt: body.endAt ?? '',
      status,
      facilitators,
    });

    if (!check.valid) {
      return NextResponse.json({ errors: check.errors }, { status: 400 });
    }

    const result = await createCampusEventOnServer({
      title: body.title!,
      category: body.category!,
      description: body.description ?? '',
      departmentCode: body.departmentCode!,
      hostingClub: body.hostingClub!,
      collaboratingClubs,
      facilitators,
      venue: body.venue!,
      capacity,
      startAt: body.startAt!,
      endAt: body.endAt!,
      status,
      bannerImageId: body.bannerImageId,
      bannerImageUrl: body.bannerImageUrl,
      bannerFileName: body.bannerFileName,
    });

    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid event payload.' }, { status: 400 });
  }
}
