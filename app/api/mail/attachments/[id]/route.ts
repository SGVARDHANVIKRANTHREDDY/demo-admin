import { NextRequest, NextResponse } from 'next/server';
import { guardMutation, guardRead } from '@/lib/api-guard';
import {
  deleteStoredAttachmentIfUnused,
  isValidAttachmentId,
  readStoredAttachmentPayload,
} from '@/lib/email-attachments';
import { getPublicBuildXState } from '@/lib/server-store';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardRead(req);
  if (denied) return denied;

  const { id } = await context.params;
  if (!isValidAttachmentId(id)) {
    return NextResponse.json({ error: 'Invalid attachment identifier.' }, { status: 400 });
  }

  const payload = await readStoredAttachmentPayload(id);
  if (!payload) {
    return NextResponse.json({ error: 'Attachment not found.' }, { status: 404 });
  }

  const safeFileName = payload.meta.fileName.replace(/["\\\r\n]/g, '_');

  return new NextResponse(new Uint8Array(payload.buffer), {
    status: 200,
    headers: {
      'Content-Type': payload.meta.mimeType || 'application/octet-stream',
      'Content-Length': String(payload.buffer.byteLength),
      'Content-Disposition': `attachment; filename="${safeFileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;

  const { id } = await context.params;
  if (!isValidAttachmentId(id)) {
    return NextResponse.json({ error: 'Invalid attachment identifier.' }, { status: 400 });
  }

  const state = await getPublicBuildXState();
  const referencedInMail = (state.mailbox ?? []).some((m) =>
    m.attachments?.some((a) => a.id === id),
  );
  const referencedInLogs = state.emailLogs.some((log) =>
    log.attachments?.some((a) => a.id === id),
  );

  if (referencedInMail || referencedInLogs) {
    return NextResponse.json({ ok: true, preserved: true });
  }

  await deleteStoredAttachmentIfUnused(id);
  return NextResponse.json({ ok: true, preserved: false });
}
