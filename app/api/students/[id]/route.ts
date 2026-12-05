import { NextRequest, NextResponse } from 'next/server';
import { validateStudentInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import {
  bulkMutateStudents,
  getPublicBuildXState,
  updateStudentRecord,
} from '@/lib/server-store';
import type { AccountStatus, Student } from '@/types/buildx';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const { id } = await context.params;
  try {
    const body = (await req.json()) as Partial<Student>;
    const current = await getPublicBuildXState();
    const existing = current.students.find((s) => s.id === id);
    if (!existing) {
      return NextResponse.json({ error: 'Student not found.' }, { status: 404 });
    }

    const patch: Partial<Student> = {};
    if (body.name !== undefined || body.email !== undefined || body.studentId !== undefined || body.departmentCode !== undefined) {
      const merged = {
        name: String(body.name ?? existing.name),
        email: String(body.email ?? existing.email),
        studentId: String(body.studentId ?? existing.studentId),
        departmentCode: String(body.departmentCode ?? existing.departmentCode),
      };
      const validation = validateStudentInput(merged);
      if (!validation.valid) {
        return NextResponse.json({ errors: validation.errors }, { status: 400 });
      }
      patch.name = merged.name.trim();
      patch.email = merged.email.trim();
      patch.studentId = merged.studentId.trim().toUpperCase();
      patch.departmentCode = merged.departmentCode.trim();
    }
    if (body.year !== undefined && [1, 2, 3, 4].includes(Number(body.year))) {
      patch.year = Number(body.year) as 1 | 2 | 3 | 4;
    }
    if (body.status !== undefined && ['Active', 'Inactive', 'Suspended'].includes(body.status)) {
      patch.status = body.status as AccountStatus;
    }
    if (body.phone !== undefined) {
      patch.phone = body.phone ? String(body.phone).trim() : undefined;
    }

    const state = await updateStudentRecord(id, patch);
    if (!state) {
      return NextResponse.json({ error: 'Student not found.' }, { status: 404 });
    }
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const { id } = await context.params;
  const current = await getPublicBuildXState();
  const existing = current.students.find((s) => s.id === id);
  if (!existing) {
    return NextResponse.json({ error: 'Student not found.' }, { status: 404 });
  }
  const state = await bulkMutateStudents([id], { type: 'delete' });
  return NextResponse.json({ state });
}
