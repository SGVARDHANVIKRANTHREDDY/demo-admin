import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  EMAIL_ATTACHMENT_MAX_COUNT,
  EMAIL_ATTACHMENT_MAX_FILE_BYTES,
  EMAIL_ATTACHMENT_MAX_TOTAL_BYTES,
  sanitizeAttachmentFileName,
  validateAttachmentMetadata,
} from '@/lib/analytics';
import type { EmailAttachmentMeta } from '@/types/buildx';

const SAFE_ATTACHMENT_ID_REGEX = /^[a-zA-Z0-9_-]{6,80}$/;

function getAttachmentsBaseDir(): string {
  const dataDir = process.env.BUILDX_DATA_DIR
    ? path.resolve(process.env.BUILDX_DATA_DIR)
    : process.env.NODE_ENV === 'production'
      ? path.join(os.tmpdir(), 'buildx-admin-console')
      : path.resolve(process.cwd(), 'data');
  return path.resolve(dataDir, 'attachments');
}

function resolveContainedPath(baseDir: string, fileName: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function isValidAttachmentId(id: string): boolean {
  return SAFE_ATTACHMENT_ID_REGEX.test(id);
}

export interface StoredAttachmentPayload {
  meta: EmailAttachmentMeta;
  buffer: Buffer;
}

export async function saveUploadedAttachmentOnServer(input: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<EmailAttachmentMeta> {
  const cleanName = sanitizeAttachmentFileName(input.fileName);
  const check = validateAttachmentMetadata({
    fileName: cleanName,
    sizeBytes: input.buffer.byteLength,
  });
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid email attachment.');
  }

  const baseDir = getAttachmentsBaseDir();
  await fs.mkdir(baseDir, { recursive: true });

  const id = `att-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) {
    throw new Error('Failed to resolve attachment storage path.');
  }

  const meta: EmailAttachmentMeta = {
    id,
    fileName: cleanName,
    mimeType: input.mimeType?.trim() || 'application/octet-stream',
    sizeBytes: input.buffer.byteLength,
  };

  await fs.writeFile(binPath, input.buffer);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  return meta;
}

export async function readStoredAttachmentMeta(
  id: string,
): Promise<EmailAttachmentMeta | null> {
  if (!isValidAttachmentId(id)) return null;
  const baseDir = getAttachmentsBaseDir();
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  if (!metaPath || !binPath) return null;

  try {
    const [rawMeta, stat] = await Promise.all([
      fs.readFile(metaPath, 'utf8'),
      fs.stat(binPath),
    ]);
    const parsed = JSON.parse(rawMeta) as Partial<EmailAttachmentMeta>;
    if (!parsed || parsed.id !== id || typeof parsed.fileName !== 'string') {
      return null;
    }
    return {
      id,
      fileName: sanitizeAttachmentFileName(parsed.fileName),
      mimeType:
        typeof parsed.mimeType === 'string' && parsed.mimeType.trim()
          ? parsed.mimeType.trim()
          : 'application/octet-stream',
      sizeBytes: stat.size,
    };
  } catch {
    return null;
  }
}

export async function readStoredAttachmentPayload(
  id: string,
): Promise<StoredAttachmentPayload | null> {
  if (!isValidAttachmentId(id)) return null;
  const baseDir = getAttachmentsBaseDir();
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  if (!binPath) return null;

  const meta = await readStoredAttachmentMeta(id);
  if (!meta) return null;

  try {
    const buffer = await fs.readFile(binPath);
    return { meta, buffer };
  } catch {
    return null;
  }
}

export async function resolveVerifiedAttachmentsOnServer(
  requested: EmailAttachmentMeta[] | undefined,
): Promise<{
  attachments: EmailAttachmentMeta[];
  error?: string;
}> {
  if (!Array.isArray(requested) || requested.length === 0) {
    return { attachments: [] };
  }
  if (requested.length > EMAIL_ATTACHMENT_MAX_COUNT) {
    return {
      attachments: [],
      error: `Attach at most ${EMAIL_ATTACHMENT_MAX_COUNT} files per email.`,
    };
  }

  const seen = new Set<string>();
  const verified: EmailAttachmentMeta[] = [];
  let totalBytes = 0;

  for (const item of requested) {
    if (!item || typeof item.id !== 'string' || !isValidAttachmentId(item.id)) {
      return { attachments: [], error: 'Invalid attachment reference.' };
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);

    const meta = await readStoredAttachmentMeta(item.id);
    if (!meta) {
      return {
        attachments: [],
        error: 'One or more attached files could not be found on the server.',
      };
    }
    if (meta.sizeBytes > EMAIL_ATTACHMENT_MAX_FILE_BYTES) {
      return {
        attachments: [],
        error: `Attachment "${meta.fileName}" exceeds the 10 MB per-file limit.`,
      };
    }
    totalBytes += meta.sizeBytes;
    if (totalBytes > EMAIL_ATTACHMENT_MAX_TOTAL_BYTES) {
      return {
        attachments: [],
        error: 'Total email attachment size exceeds the 25 MB limit.',
      };
    }
    verified.push(meta);
  }

  return { attachments: verified };
}

export async function loadAttachmentPayloadsForRelay(
  attachments: EmailAttachmentMeta[] | undefined,
): Promise<{ filename: string; content: Buffer; contentType: string }[]> {
  if (!attachments || attachments.length === 0) return [];
  const results: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const att of attachments) {
    const payload = await readStoredAttachmentPayload(att.id);
    if (payload) {
      results.push({
        filename: payload.meta.fileName,
        content: payload.buffer,
        contentType: payload.meta.mimeType,
      });
    }
  }
  return results;
}

export async function deleteStoredAttachmentIfUnused(id: string): Promise<boolean> {
  if (!isValidAttachmentId(id)) return false;
  const baseDir = getAttachmentsBaseDir();
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) return false;

  await Promise.all([
    fs.unlink(binPath).catch(() => undefined),
    fs.unlink(metaPath).catch(() => undefined),
  ]);
  return true;
}

const MAX_MEDIA_ASSET_BYTES = 12 * 1024 * 1024;
const ALLOWED_MEDIA_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function getPrivateMediaBaseDir(): string {
  const dataDir = process.env.BUILDX_DATA_DIR
    ? path.resolve(process.env.BUILDX_DATA_DIR)
    : process.env.NODE_ENV === 'production'
      ? path.join(os.tmpdir(), 'buildx-admin-console')
      : path.resolve(process.cwd(), 'data');
  return path.resolve(dataDir, 'media-assets');
}

export async function savePrivateMediaAsset(input: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  allowPdf?: boolean;
  allowPptx?: boolean;
}): Promise<EmailAttachmentMeta> {
  const cleanName = sanitizeAttachmentFileName(input.fileName);
  const ext = cleanName.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_MEDIA_MIME[ext]) {
    throw new Error('Only PNG, JPG, JPEG, WEBP, PDF, or PPTX files are permitted.');
  }
  if (ext === 'pdf' && !input.allowPdf) {
    throw new Error('Only PNG, JPG, JPEG, or WEBP image files are permitted.');
  }
  if (ext === 'pptx' && !input.allowPptx) {
    throw new Error('PPTX uploads are not enabled for this asset endpoint.');
  }
  if (input.buffer.byteLength <= 0 || input.buffer.byteLength > MAX_MEDIA_ASSET_BYTES) {
    throw new Error('File must be between 1 byte and 12 MB.');
  }

  // Basic magic byte verification
  if (ext === 'png') {
    const isPng = input.buffer.length >= 8 && input.buffer.readUInt32BE(0) === 0x89504e47;
    if (!isPng) throw new Error('Uploaded file is not a valid PNG image.');
  } else if (ext === 'jpg' || ext === 'jpeg') {
    const isJpg = input.buffer.length >= 3 && input.buffer[0] === 0xff && input.buffer[1] === 0xd8;
    if (!isJpg) throw new Error('Uploaded file is not a valid JPEG image.');
  } else if (ext === 'pdf') {
    const isPdf = input.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (!isPdf) throw new Error('Uploaded file is not a valid PDF document.');
  } else if (ext === 'pptx') {
    const isZip = input.buffer.length >= 4 && input.buffer.readUInt32LE(0) === 0x04034b50;
    if (!isZip) throw new Error('Uploaded file is not a valid PowerPoint (.pptx) archive.');
  }

  const baseDir = getPrivateMediaBaseDir();
  await fs.mkdir(baseDir, { recursive: true });

  const id = `med-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) {
    throw new Error('Failed to resolve private media storage path.');
  }

  const meta: EmailAttachmentMeta = {
    id,
    fileName: cleanName,
    mimeType: ALLOWED_MEDIA_MIME[ext],
    sizeBytes: input.buffer.byteLength,
  };

  await fs.writeFile(binPath, input.buffer);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  return meta;
}

export async function readPrivateMediaAsset(id: string): Promise<StoredAttachmentPayload | null> {
  if (!isValidAttachmentId(id)) return null;
  const baseDir = getPrivateMediaBaseDir();
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) return null;

  try {
    const [rawMeta, buffer] = await Promise.all([
      fs.readFile(metaPath, 'utf8'),
      fs.readFile(binPath),
    ]);
    const parsed = JSON.parse(rawMeta) as Partial<EmailAttachmentMeta>;
    if (!parsed || parsed.id !== id || typeof parsed.fileName !== 'string') {
      return null;
    }
    return {
      meta: {
        id,
        fileName: sanitizeAttachmentFileName(parsed.fileName),
        mimeType: parsed.mimeType ?? 'application/octet-stream',
        sizeBytes: buffer.byteLength,
      },
      buffer,
    };
  } catch {
    return null;
  }
}
