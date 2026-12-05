import { NextRequest, NextResponse } from 'next/server';
import { guardRead } from '@/lib/api-guard';
import { getPublicBuildXState } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardRead(req);
  if (denied) return denied;
  const { id } = await context.params;
  const state = await getPublicBuildXState();
  const project = state.projects.find((p) => p.id === id);
  if (!project) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  }
  return NextResponse.json({ project });
}
