import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import {
  deleteStoredEventBanner,
  saveUploadedEventBannerOnServer,
} from '@/lib/event-banners';
import { updateCampusEventOnServer } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;

  let savedBannerId: string | null = null;

  try {
    const formData = await req.formData();
    const fileEntry = formData.get('file');
    const eventIdEntry = formData.get('eventId');

    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: 'Choose a PNG, JPG, WEBP, or GIF image file to upload.' },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const meta = await saveUploadedEventBannerOnServer({
      fileName: fileEntry.name || 'event-banner.png',
      mimeType: fileEntry.type || 'image/png',
      buffer,
    });
    savedBannerId = meta.id;

    const banner = {
      id: meta.id,
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      sizeBytes: meta.sizeBytes,
      url: `/api/events/banner/${encodeURIComponent(meta.id)}`,
    };

    const eventId = typeof eventIdEntry === 'string' ? eventIdEntry.trim() : '';
    if (eventId) {
      const updated = await updateCampusEventOnServer(eventId, {
        bannerImageId: meta.id,
        bannerImageUrl: banner.url,
        bannerFileName: meta.fileName,
      });
      if (!updated) {
        await deleteStoredEventBanner(meta.id);
        return NextResponse.json({ error: 'Target event not found.' }, { status: 404 });
      }
      return NextResponse.json(
        { banner, state: updated.state, event: updated.event },
        { status: 201 },
      );
    }

    return NextResponse.json({ banner }, { status: 201 });
  } catch (err) {
    if (savedBannerId) {
      await deleteStoredEventBanner(savedBannerId);
    }
    const message =
      err instanceof Error ? err.message : 'Unable to upload event banner image.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
