import 'server-only';

import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '@/lib/supabase/server';
import type { EmailAttachmentMeta } from '@/types/buildx';

export const SUPABASE_MEDIA_BUCKET = 'buildx-media';
export const SUPABASE_PRIVATE_BUCKET = 'buildx-private';

export async function uploadObjectToSupabaseStorage(input: {
  id: string;
  bucket: typeof SUPABASE_MEDIA_BUCKET | typeof SUPABASE_PRIVATE_BUCKET;
  assetKind: 'attachment' | 'org_banner' | 'event_poster' | 'cert_background' | 'cert_pdf' | 'media_asset';
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  visibility?: 'public' | 'private';
  entityId?: string;
  uploadedById?: string;
}): Promise<EmailAttachmentMeta> {
  const admin = createSupabaseAdminClient();
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const objectPath = `${input.assetKind}/${input.id}-${safeName}`;
  const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

  const { error: uploadError } = await admin.storage
    .from(input.bucket)
    .upload(objectPath, input.buffer, {
      contentType: input.mimeType,
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Supabase Storage upload failed: ${uploadError.message}`);
  }

  const { error: metaError } = await admin.from('stored_files').upsert({
    id: input.id,
    bucket: input.bucket,
    object_path: objectPath,
    asset_kind: input.assetKind,
    file_name: input.fileName,
    mime_type: input.mimeType,
    size_bytes: input.buffer.byteLength,
    sha256,
    visibility: input.visibility ?? 'private',
    entity_id: input.entityId ?? null,
    uploaded_by_id: input.uploadedById ?? null,
  });

  if (metaError) {
    await admin.storage.from(input.bucket).remove([objectPath]).catch(() => undefined);
    throw new Error(`Failed to persist stored_files metadata: ${metaError.message}`);
  }

  return {
    id: input.id,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.byteLength,
  };
}

export type StoredAssetKind =
  | 'attachment'
  | 'org_banner'
  | 'event_poster'
  | 'cert_background'
  | 'cert_pdf'
  | 'media_asset';

export interface SupabaseStoredFileInfo extends EmailAttachmentMeta {
  bucket: string;
  objectPath: string;
  assetKind: StoredAssetKind;
  visibility: 'public' | 'private';
  uploadedById: string | null;
}

export async function readSupabaseStoredFileMeta(
  id: string,
): Promise<SupabaseStoredFileInfo | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from('stored_files')
    .select('id, bucket, object_path, asset_kind, visibility, uploaded_by_id, file_name, mime_type, size_bytes')
    .eq('id', id)
    .maybeSingle();

  if (!data) return null;
  return {
    id: data.id,
    bucket: data.bucket,
    objectPath: data.object_path,
    assetKind: data.asset_kind as StoredAssetKind,
    visibility: data.visibility === 'public' ? 'public' : 'private',
    uploadedById: data.uploaded_by_id ?? null,
    fileName: data.file_name,
    mimeType: data.mime_type,
    sizeBytes: data.size_bytes,
  };
}

export async function downloadSupabaseStoredFilePayload(
  id: string,
  options?: { allowedBuckets?: string[]; allowedAssetKinds?: StoredAssetKind[] },
): Promise<{ meta: EmailAttachmentMeta; buffer: Buffer } | null> {
  const info = await readSupabaseStoredFileMeta(id);
  if (!info) return null;
  if (options?.allowedBuckets && !options.allowedBuckets.includes(info.bucket)) {
    return null;
  }
  if (options?.allowedAssetKinds && !options.allowedAssetKinds.includes(info.assetKind)) {
    return null;
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from(info.bucket)
    .download(info.objectPath);

  if (error || !data) {
    return null;
  }

  const arrayBuf = await data.arrayBuffer();
  return {
    meta: {
      id: info.id,
      fileName: info.fileName,
      mimeType: info.mimeType,
      sizeBytes: arrayBuf.byteLength || info.sizeBytes,
    },
    buffer: Buffer.from(arrayBuf),
  };
}

export async function createSignedSupabaseFileUrl(
  id: string,
  expiresInSeconds = 120,
): Promise<string | null> {
  const info = await readSupabaseStoredFileMeta(id);
  if (!info) return null;
  const admin = createSupabaseAdminClient();
  const { data } = await admin.storage
    .from(info.bucket)
    .createSignedUrl(info.objectPath, expiresInSeconds);
  return data?.signedUrl ?? null;
}

export async function deleteSupabaseStoredFile(id: string): Promise<boolean> {
  const info = await readSupabaseStoredFileMeta(id);
  if (!info) return false;
  const admin = createSupabaseAdminClient();
  await admin.storage.from(info.bucket).remove([info.objectPath]);
  await admin.from('stored_files').delete().eq('id', id);
  return true;
}
