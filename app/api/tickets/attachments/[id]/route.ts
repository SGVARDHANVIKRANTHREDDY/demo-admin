import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import { isValidAttachmentId, readStoredAttachmentPayload } from '@/lib/email-attachments';
import { getTicketAttachmentWithPermissionCheck } from '@/lib/tickets';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!isValidAttachmentId(id)) {
    return NextResponse.json({ error: 'Invalid attachment identifier.' }, { status: 400 });
  }

  const permCheck = getTicketAttachmentWithPermissionCheck(id, auth.user);
  if (!permCheck.ok) {
    return NextResponse.json({ error: permCheck.error }, { status: permCheck.status });
  }

  const payload = await readStoredAttachmentPayload(id);
  if (!payload) {
    return NextResponse.json({ error: 'Attachment binary not found.' }, { status: 404 });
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

