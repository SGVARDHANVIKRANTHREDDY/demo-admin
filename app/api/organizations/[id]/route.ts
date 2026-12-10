import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import {
  addOrganizationMemberRecord,
  getOrganizationBundle,
  removeOrganizationMemberRecord,
  updateOrganizationRecord,
  type CreateOrganizationPayload,
} from '@/lib/organizations';
import { canManageOrganizations } from '@/lib/permissions';
import type { OrganizationHierarchyTier } from '@/types/buildx';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const bundle = getOrganizationBundle(id, auth.user);
  if (!bundle) {
    return NextResponse.json({ error: 'Organization not found.' }, { status: 404 });
  }

  return NextResponse.json(bundle);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canManageOrganizations(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admins and Admins can update organizations.' },
      { status: 403 },
    );
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as Partial<CreateOrganizationPayload>;
    const organization = await updateOrganizationRecord(id, body, auth.user);
    return NextResponse.json({ organization });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to update organization.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canManageOrganizations(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admins and Admins can add organization members.' },
      { status: 403 },
    );
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      name: string;
      email: string;
      phone: string;
      hierarchyTier: OrganizationHierarchyTier;
      roleTitle: string;
      studentId?: string;
      departmentCode: string;
      academicYear?: number;
      bio?: string;
      status?: 'Active' | 'Inactive';
    };
    const member = await addOrganizationMemberRecord(id, body, auth.user);
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to add member to organization.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canManageOrganizations(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admins and Admins can remove organization members.' },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const memberId = req.nextUrl.searchParams.get('memberId')?.trim();
  if (!memberId) {
    return NextResponse.json({ error: 'memberId is required.' }, { status: 400 });
  }

  const removed = await removeOrganizationMemberRecord(id, memberId, auth.user);
  if (!removed) {
    return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
