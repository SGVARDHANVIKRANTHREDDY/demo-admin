import { NextRequest, NextResponse } from 'next/server';
import { guardMutation, guardRead } from '@/lib/api-guard';
import {
  deleteStoredEventBanner,
  isValidEventBannerId,
  readStoredEventBannerPayload,
} from '@/lib/event-banners';
import { getPublicBuildXState } from '@/lib/server-store';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardRead(req);
  if (denied) return denied;

  const { id } = await context.params;
  if (!isValidEventBannerId(id)) {
    return NextResponse.json({ error: 'Invalid banner identifier.' }, { status: 400 });
  }

  const payload = await readStoredEventBannerPayload(id);
  if (!payload) {
    return NextResponse.json({ error: 'Event banner not found.' }, { status: 404 });
  }

  const safeFileName = payload.meta.fileName.replace(/["\\\r\n]/g, '_');

  return new NextResponse(new Uint8Array(payload.buffer), {
    status: 200,
    headers: {
      'Content-Type': payload.meta.mimeType,
      'Content-Length': String(payload.buffer.byteLength),
      'Content-Disposition': `inline; filename="${safeFileName}"`,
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
  if (!isValidEventBannerId(id)) {
    return NextResponse.json({ error: 'Invalid banner identifier.' }, { status: 400 });
  }

  const state = await getPublicBuildXState();
  const stillReferenced = (state.events ?? []).some((e) => e.bannerImageId === id);
  if (stillReferenced) {
    return NextResponse.json({ ok: true, preserved: true });
  }

  await deleteStoredEventBanner(id);
  return NextResponse.json({ ok: true, preserved: false });
}
