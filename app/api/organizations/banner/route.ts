import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import {
  readPrivateMediaAsset,
  savePrivateMediaAsset,
} from '@/lib/email-attachments';
import { canManageOrganizations } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Banner asset id is required.' }, { status: 400 });
  }

  const asset = await readPrivateMediaAsset(id);
  if (!asset) {
    return NextResponse.json({ error: 'Organization banner not found.' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(asset.buffer), {
    status: 200,
    headers: {
      'Content-Type': asset.meta.mimeType,
      'Cache-Control': 'private, max-age=3600',
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, { requireOrigin: true });
  if (auth.errorResponse) return auth.errorResponse;

  if (!canManageOrganizations(auth.user)) {
    return NextResponse.json(
      { error: 'Only Super Admins and Admins can upload organization banners.' },
      { status: 403 },
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No banner image file uploaded.' }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const meta = await savePrivateMediaAsset({
      fileName: file.name || 'organization-banner.png',
      mimeType: file.type,
      buffer,
      allowPdf: false,
    });

    return NextResponse.json(
      {
        id: meta.id,
        fileName: meta.fileName,
        bannerUrl: `/api/organizations/banner?id=${encodeURIComponent(meta.id)}`,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Banner upload failed.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
