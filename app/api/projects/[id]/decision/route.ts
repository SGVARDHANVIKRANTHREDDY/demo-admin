import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { applyProjectDecision } from '@/lib/server-store';
import type { ProjectStatus } from '@/types/buildx';

const ALLOWED_STATUSES: ProjectStatus[] = [
  'Pending',
  'Under Review',
  'Revision Required',
  'Approved',
  'Rejected',
];

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;
  const { id } = await context.params;

  try {
    const body = (await req.json()) as { status?: ProjectStatus; note?: string };
    if (!body.status || !ALLOWED_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: 'Invalid project status.' }, { status: 400 });
    }
    const cleanNote = body.note?.trim() ?? '';
    if (
      (body.status === 'Rejected' || body.status === 'Revision Required') &&
      !cleanNote
    ) {
      return NextResponse.json(
        {
          error:
            body.status === 'Rejected'
              ? 'Please enter the reason for rejection before sending.'
              : 'Please enter what revisions are needed before continuing.',
        },
        { status: 400 },
      );
    }

    const result = await applyProjectDecision(id, body.status, cleanNote || undefined);
    if (!result) {
      return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
