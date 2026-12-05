import { NextRequest, NextResponse } from 'next/server';
import { validatePrincipalInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import {
  deletePrincipalRecord,
  getPublicBuildXState,
  updatePrincipalRecord,
} from '@/lib/server-store';
import type { Principal } from '@/types/buildx';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;
  const { id } = await context.params;

  try {
    const body = (await req.json()) as {
      mode?: 'toggle_active' | 'password_reset' | 'patch';
      patch?: Partial<Principal>;
    };

    if (body.mode === 'toggle_active') {
      const state = await updatePrincipalRecord(id, { mode: 'toggle_active' });
      if (!state) return NextResponse.json({ error: 'Principal not found.' }, { status: 404 });
      return NextResponse.json({ state });
    }

    if (body.mode === 'password_reset') {
      const state = await updatePrincipalRecord(id, { mode: 'password_reset' });
      if (!state) return NextResponse.json({ error: 'Principal not found.' }, { status: 404 });
      return NextResponse.json({ state });
    }

    if (body.patch) {
      const current = await getPublicBuildXState();
      const existing = current.principals.find((p) => p.id === id);
      if (!existing) return NextResponse.json({ error: 'Principal not found.' }, { status: 404 });

      const merged = {
        name: String(body.patch.name ?? existing.name),
        email: String(body.patch.email ?? existing.email),
        institution: String(body.patch.institution ?? existing.institution),
        phone: String(body.patch.phone ?? existing.phone),
      };
      const validation = validatePrincipalInput(merged);
      if (!validation.valid) {
        return NextResponse.json({ errors: validation.errors }, { status: 400 });
      }
      const state = await updatePrincipalRecord(id, {
        mode: 'patch',
        patch: {
          name: merged.name.trim(),
          email: merged.email.trim(),
          institution: merged.institution.trim(),
          phone: merged.phone.trim(),
        },
      });
      return NextResponse.json({ state });
    }

    return NextResponse.json({ error: 'Invalid principal update.' }, { status: 400 });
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
  const state = await deletePrincipalRecord(id);
  if (!state) return NextResponse.json({ error: 'Principal not found.' }, { status: 404 });
  return NextResponse.json({ state });
}
