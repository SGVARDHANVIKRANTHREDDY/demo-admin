import { NextRequest, NextResponse } from 'next/server';
import { filterProjects } from '@/lib/analytics';
import { guardRead } from '@/lib/api-guard';
import { getPublicBuildXState } from '@/lib/server-store';
import type { ProjectStatus } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = guardRead(req);
  if (denied) return denied;
  const state = await getPublicBuildXState();
  const { searchParams } = req.nextUrl;
  const status = (searchParams.get('status') ?? 'All') as 'All' | ProjectStatus;
  const q = searchParams.get('q') ?? '';
  const dept = searchParams.get('dept') ?? 'all';
  const category = searchParams.get('category') ?? 'all';
  const projects = filterProjects(state.projects, status, q, dept, category);
  return NextResponse.json({ projects, total: projects.length });
}
