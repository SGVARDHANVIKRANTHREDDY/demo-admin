import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import {
  createOrganizationRecord,
  listOrganizationsForUser,
  type CreateOrganizationPayload,
} from '@/lib/organizations';
import { canManageOrganizations } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const organizations = listOrganizationsForUser(auth.user);
    return NextResponse.json({ organizations });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load organizations.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canManageOrganizations(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admins and Admins can create organizations.' },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as CreateOrganizationPayload;
    const organization = await createOrganizationRecord(body, auth.user);
    return NextResponse.json({ organization }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to create organization.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
