import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { bulkMutateStudents } from '@/lib/server-store';
import type { AccountStatus } from '@/types/buildx';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      ids?: string[];
      action?: 'status' | 'delete';
      status?: AccountStatus;
    };
    const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string') : [];
    if (ids.length === 0) {
      return NextResponse.json({ error: 'No student IDs provided.' }, { status: 400 });
    }
    if (body.action === 'delete') {
      const state = await bulkMutateStudents(ids, { type: 'delete' });
      return NextResponse.json({ state });
    }
    if (
      body.action === 'status' &&
      body.status &&
      ['Active', 'Inactive', 'Suspended'].includes(body.status)
    ) {
      const state = await bulkMutateStudents(ids, { type: 'status', status: body.status });
      return NextResponse.json({ state });
    }
    return NextResponse.json({ error: 'Invalid bulk operation.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
