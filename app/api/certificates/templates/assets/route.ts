import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-guard';
import {
  readPrivateMediaAsset,
  savePrivateMediaAsset,
} from '@/lib/email-attachments';
import { canManageCertificateTemplates } from '@/lib/permissions';
import { extractPptxSlideBackground } from '@/lib/pptx-template-parser';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Asset id is required.' }, { status: 400 });
  }

  const asset = await readPrivateMediaAsset(id);
  if (!asset) {
    return NextResponse.json({ error: 'Template asset not found.' }, { status: 404 });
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

  if (!canManageCertificateTemplates(auth.user)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No background file uploaded.' }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const originalMeta = await savePrivateMediaAsset({
      fileName: file.name || 'certificate-bg.png',
      mimeType: file.type,
      buffer,
      allowPdf: true,
      allowPptx: true,
    });

    if (originalMeta.fileName.toLowerCase().endsWith('.pptx')) {
      const pptx = await extractPptxSlideBackground(buffer, originalMeta.fileName);
      const effectiveId = pptx.extractedAssetId ?? originalMeta.id;
      const effectiveMime = pptx.extractedMimeType ?? originalMeta.mimeType;
      const previewUrl =
        pptx.extractedPreviewUrl ??
        `/api/certificates/templates/assets?id=${encodeURIComponent(effectiveId)}`;
      return NextResponse.json(
        {
          id: effectiveId,
          originalAssetId: originalMeta.id,
          fileName: originalMeta.fileName,
          mimeType: effectiveMime,
          previewUrl,
          backgroundColor: pptx.backgroundColor,
          detectedTextRuns: pptx.detectedTextRuns,
          note: pptx.note,
        },
        { status: 201 },
      );
    }

    return NextResponse.json(
      {
        id: originalMeta.id,
        fileName: originalMeta.fileName,
        mimeType: originalMeta.mimeType,
        previewUrl: `/api/certificates/templates/assets?id=${encodeURIComponent(originalMeta.id)}`,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Asset upload failed.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
