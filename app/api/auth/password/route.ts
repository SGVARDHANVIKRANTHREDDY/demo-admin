import { NextRequest, NextResponse } from 'next/server';
import { validateChangePasswordInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import { getPublicBuildXState, updateAdminPasswordOnServer } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      newPassword?: string;
      confirmPassword?: string;
    };
    const current = await getPublicBuildXState();
    const validation = validateChangePasswordInput({
      newPassword: String(body.newPassword ?? ''),
      confirmPassword: String(body.confirmPassword ?? ''),
      minLength: current.settings.security.minPasswordLength,
      requireSpecialChars: current.settings.security.requireSpecialChars,
    });
    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }

    const state = await updateAdminPasswordOnServer(String(body.newPassword));
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json({ error: 'Invalid password payload.' }, { status: 400 });
  }
}
