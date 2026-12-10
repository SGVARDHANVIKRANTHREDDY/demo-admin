import { NextRequest, NextResponse } from 'next/server';
import { filterStudents, validateStudentInput } from '@/lib/analytics';
import { guardMutation, guardRead } from '@/lib/api-guard';
import { createStudentRecord, getPublicBuildXState } from '@/lib/server-store';
import type { AccountStatus } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = guardRead(req);
  if (denied) return denied;
  const state = await getPublicBuildXState();
  const { searchParams } = req.nextUrl;
  const q = searchParams.get('q') ?? searchParams.get('query') ?? '';
  const dept = searchParams.get('dept') ?? searchParams.get('department') ?? 'all';
  const year = searchParams.get('year') ?? 'all';
  const status = searchParams.get('status') ?? 'all';
  const students = filterStudents(state.students, q, dept, year, status);
  return NextResponse.json({ students, total: students.length });
}

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      studentId?: string;
      departmentCode?: string;
      year?: number;
      status?: AccountStatus;
      phone?: string;
      gpa?: string;
    };
    const validation = validateStudentInput({
      name: String(body.name ?? ''),
      email: String(body.email ?? ''),
      studentId: String(body.studentId ?? ''),
      departmentCode: String(body.departmentCode ?? ''),
      phone: String(body.phone ?? ''),
    });
    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }
    const yearNum = Number(body.year);
    const validYear = ([1, 2, 3, 4].includes(yearNum) ? yearNum : 1) as 1 | 2 | 3 | 4;
    const allowedStatuses: AccountStatus[] = ['Active', 'Inactive', 'Suspended'];
    const validStatus: AccountStatus = allowedStatuses.includes(body.status as AccountStatus)
      ? (body.status as AccountStatus)
      : 'Active';

    const { state, student } = await createStudentRecord({
      name: String(body.name).trim(),
      email: String(body.email).trim(),
      studentId: String(body.studentId).trim().toUpperCase(),
      departmentCode: String(body.departmentCode).trim(),
      year: validYear,
      status: validStatus,
      phone: String(body.phone).trim(),
      gpa: body.gpa ? String(body.gpa).trim() : '8.5',
    });

    return NextResponse.json({ state, student }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
