import { NextRequest, NextResponse } from 'next/server';
import {
  type AuditTimelinePreset,
  exportAuditLogsCsv,
  filterAuditLogs,
  filterAuditLogsForEntity,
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

  const scope = (sp.get('scope') ?? 'all') as 'all' | AuditLogScope;
  const filterOpts = {
    scope,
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
  };

  const entityKind = sp.get('entityKind');
  const entityKey = sp.get('entityKey');
  const logs =
    (entityKind === 'person' || entityKind === 'project') && entityKey
      ? filterAuditLogsForEntity(
          state.auditLogs,
          { kind: entityKind, key: entityKey, label: entityKey },
          filterOpts,
        )
      : filterAuditLogs(state.auditLogs, filterOpts);

  const csv = exportAuditLogsCsv(logs);
  const suffix = scope === 'all' ? 'all' : scope;
  const filename = `buildx-audit-logs-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
