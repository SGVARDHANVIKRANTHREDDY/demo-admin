import { NextRequest, NextResponse } from 'next/server';
import {
  type BulkEmailRecipient,
  validateBulkEmailInput,
} from '@/lib/analytics';
import { guardMutation } from '@/lib/api-guard';
import { sendAndLogEmailCampaign } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      subject?: string;
      body?: string;
      audienceSummary?: string;
      recipients?: BulkEmailRecipient[];
      invalidEmails?: string[];
    };

    const subject = String(body.subject ?? '');
    const messageBody = String(body.body ?? '');
    const recipients = Array.isArray(body.recipients) ? body.recipients : [];
    const invalidEmails = Array.isArray(body.invalidEmails) ? body.invalidEmails : [];

    const validation = validateBulkEmailInput({
      subject,
      body: messageBody,
      recipientCount: recipients.length,
      invalidEmails,
    });

    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }

    const result = await sendAndLogEmailCampaign({
      subject: subject.trim(),
      body: messageBody.trim(),
      audienceSummary: String(body.audienceSummary ?? `${recipients.length} recipients`),
      recipients,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: 'Invalid email dispatch payload.' }, { status: 400 });
  }
}
