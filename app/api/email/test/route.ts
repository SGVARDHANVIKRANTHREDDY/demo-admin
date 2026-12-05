import { NextRequest, NextResponse } from 'next/server';
import { validateSmtpSettingsInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import { testSmtpConnection } from '@/lib/email-transport';
import { getPublicBuildXState } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      smtpHost?: string;
      port?: number;
      senderName?: string;
      senderEmail?: string;
    };

    const config = {
      smtpHost: String(body.smtpHost ?? '').trim(),
      port: Number(body.port ?? 0),
      senderName: String(body.senderName ?? '').trim(),
      senderEmail: String(body.senderEmail ?? '').trim(),
    };

    const validation = validateSmtpSettingsInput(config);
    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }

    const state = await getPublicBuildXState();
    const res = await testSmtpConnection(config, state.settings.general.supportEmail);
    return NextResponse.json(res);
  } catch {
    return NextResponse.json({ error: 'Invalid SMTP test payload.' }, { status: 400 });
  }
}
