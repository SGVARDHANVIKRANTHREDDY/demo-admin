import { NextRequest, NextResponse } from 'next/server';
import { validateSmtpSettingsInput } from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import { updatePlatformSettingsSection } from '@/lib/server-store';
import type { PlatformSettings } from '@/types/buildx';

export async function PATCH(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      section?: keyof PlatformSettings;
      data?: PlatformSettings[keyof PlatformSettings];
      label?: string;
    };

    const section = body.section;
    if (
      !section ||
      !['general', 'notifications', 'email', 'security'].includes(section) ||
      !body.data
    ) {
      return NextResponse.json({ error: 'Invalid settings section.' }, { status: 400 });
    }

    if (section === 'email') {
      const emailData = body.data as PlatformSettings['email'];
      const validation = validateSmtpSettingsInput({
        smtpHost: String(emailData.smtpHost ?? ''),
        port: Number(emailData.port ?? 0),
        senderName: String(emailData.senderName ?? ''),
        senderEmail: String(emailData.senderEmail ?? ''),
      });
      if (!validation.valid) {
        return NextResponse.json({ errors: validation.errors }, { status: 400 });
      }
    }

    const label = String(body.label ?? `${section} Settings`).trim();
    const state = await updatePlatformSettingsSection(section, body.data, label);
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json({ error: 'Invalid settings payload.' }, { status: 400 });
  }
}
