import { NextRequest, NextResponse } from 'next/server';
import {
  type AuditTimelinePreset,
  countAuditLogScopes,
  filterAuditLogs,
} from '@/lib/analytics';
import { guardRead } from '@/lib/api-guard';
import { getPublicBuildXState } from '@/lib/server-store';
import type { AuditActionType, AuditLogScope } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = guardRead(req);
  if (denied) return denied;
  const state = await getPublicBuildXState();
  const sp = req.nextUrl.searchParams;

  const logs = filterAuditLogs(state.auditLogs, {
    scope: (sp.get('scope') ?? 'all') as 'all' | AuditLogScope,
    leadershipRole: (sp.get('leadershipRole') ?? 'all') as 'all' | 'Principal' | 'HOD',
    query: sp.get('q') ?? sp.get('query') ?? '',
    action: (sp.get('action') ?? 'all') as 'all' | AuditActionType,
    projectId: sp.get('projectId') ?? 'all',
    departmentCode: sp.get('departmentCode') ?? 'all',
    timelinePreset: (sp.get('timelinePreset') ?? 'all') as AuditTimelinePreset,
    fromDate: sp.get('fromDate') ?? '',
    fromTime: sp.get('fromTime') ?? '',
    toDate: sp.get('toDate') ?? '',
    toTime: sp.get('toTime') ?? '',
    sortOrder: (sp.get('sortOrder') ?? 'newest') as 'newest' | 'oldest',
  });

  return NextResponse.json({
    logs,
    counts: countAuditLogScopes(state.auditLogs),
  });
}
