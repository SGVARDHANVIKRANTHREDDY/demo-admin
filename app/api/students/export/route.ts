import { NextRequest, NextResponse } from 'next/server';
import { filterStudents, formatCsv } from '@/lib/analytics';
import { guardRead } from '@/lib/api-guard';
import { getPublicBuildXState } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = guardRead(req);
  if (denied) return denied;
  const state = await getPublicBuildXState();
  const { searchParams } = req.nextUrl;
  const filtered = filterStudents(
    state.students,
    searchParams.get('q') ?? searchParams.get('query') ?? '',
    searchParams.get('dept') ?? searchParams.get('department') ?? 'all',
    searchParams.get('year') ?? 'all',
    searchParams.get('status') ?? 'all',
  );
  const csv = formatCsv(
    ['Name', 'Email', 'Phone', 'Student ID', 'Department', 'Year', 'Status', 'Joined'],
    filtered.map((s) => [
      s.name,
      s.email,
      s.phone,
      s.studentId,
      s.departmentCode,
      `Year ${s.year}`,
      s.status,
      s.joinedDate,
    ]),
  );
  const filename = `buildx-students-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
