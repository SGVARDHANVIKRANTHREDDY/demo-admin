import { NextRequest, NextResponse } from 'next/server';
import { validatePrincipalInput } from '@/lib/analytics';
import { requireStaffAuth } from '@/lib/api-guard';
import { createPrincipalRecord, getPublicBuildXState } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaffAuth(req);
  if (auth.errorResponse) return auth.errorResponse;
  const state = await getPublicBuildXState(auth.user);
  return NextResponse.json({ principals: state.principals });
}

export async function POST(req: NextRequest) {
  const auth = requireStaffAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      institution?: string;
      phone?: string;
      active?: boolean;
    };
    const validation = validatePrincipalInput({
      name: String(body.name ?? ''),
      email: String(body.email ?? ''),
      institution: String(body.institution ?? ''),
      phone: String(body.phone ?? ''),
    });
    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }
    await createPrincipalRecord({
      name: String(body.name).trim(),
      email: String(body.email).trim(),
      institution: String(body.institution).trim(),
      phone: String(body.phone).trim(),
      active: body.active !== undefined ? Boolean(body.active) : true,
    });
    const state = await getPublicBuildXState(auth.user);
    return NextResponse.json({ state }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
