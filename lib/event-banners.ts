import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  EVENT_BANNER_MAX_FILE_BYTES,
  sanitizeAttachmentFileName,
  validateEventBannerFile,
} from '@/lib/analytics';

const SAFE_BANNER_ID_REGEX = /^evt-img-[0-9]{10,16}-[a-f0-9]{8,24}$/;

export interface StoredBannerMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StoredBannerPayload {
  meta: StoredBannerMeta;
  buffer: Buffer;
}

function getEventBannersBaseDir(): string {
  const dataDir = process.env.BUILDX_DATA_DIR
    ? path.resolve(process.env.BUILDX_DATA_DIR)
    : process.env.NODE_ENV === 'production'
      ? path.join(os.tmpdir(), 'buildx-admin-console')
      : path.resolve(process.cwd(), 'data');
  return path.resolve(dataDir, 'event-banners');
}

function resolveContainedPath(baseDir: string, fileName: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function isValidEventBannerId(id: string): boolean {
  return SAFE_BANNER_ID_REGEX.test(id);
}

/**
 * Verifies magic bytes for supported raster image formats (PNG, JPEG, GIF, WEBP)
 * to prevent spoofed file extensions or active script uploads (e.g. SVG/HTML).
 */
export function detectImageMagicMime(buffer: Buffer): string | null {
  if (buffer.byteLength < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return 'image/gif';
  }

  // WEBP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

export async function saveUploadedEventBannerOnServer(input: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<StoredBannerMeta> {
  const cleanName = sanitizeAttachmentFileName(input.fileName || 'event-banner.png');
  const check = validateEventBannerFile({
    fileName: cleanName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.byteLength,
  });
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid event banner image.');
  }
  if (input.buffer.byteLength > EVENT_BANNER_MAX_FILE_BYTES) {
    throw new Error('Event banner image must be 5 MB or smaller.');
  }

  const verifiedMime = detectImageMagicMime(input.buffer);
  if (!verifiedMime) {
    throw new Error(
      'Uploaded file is not a valid PNG, JPG, WEBP, or GIF image.',
    );
  }

  const baseDir = getEventBannersBaseDir();
  await fs.mkdir(baseDir, { recursive: true });

  const id = `evt-img-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) {
    throw new Error('Failed to resolve event banner storage path.');
  }

  const meta: StoredBannerMeta = {
    id,
    fileName: cleanName,
    mimeType: verifiedMime,
    sizeBytes: input.buffer.byteLength,
  };

  await fs.writeFile(binPath, input.buffer);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  return meta;
}

export async function readStoredEventBannerMeta(
  id: string,
): Promise<StoredBannerMeta | null> {
  if (!isValidEventBannerId(id)) return null;
  const baseDir = getEventBannersBaseDir();
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  if (!metaPath || !binPath) return null;

  try {
    const [rawMeta, stat] = await Promise.all([
      fs.readFile(metaPath, 'utf8'),
      fs.stat(binPath),
    ]);
    const parsed = JSON.parse(rawMeta) as Partial<StoredBannerMeta>;
    if (!parsed || parsed.id !== id || typeof parsed.fileName !== 'string') {
      return null;
    }
    return {
      id,
      fileName: sanitizeAttachmentFileName(parsed.fileName),
      mimeType:
        typeof parsed.mimeType === 'string' && parsed.mimeType.startsWith('image/')
          ? parsed.mimeType
          : 'image/png',
      sizeBytes: stat.size,
    };
  } catch {
    return null;
  }
}

export async function readStoredEventBannerPayload(
  id: string,
): Promise<StoredBannerPayload | null> {
  if (!isValidEventBannerId(id)) return null;
  const baseDir = getEventBannersBaseDir();
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  if (!binPath) return null;

  const meta = await readStoredEventBannerMeta(id);
  if (!meta) return null;

  try {
    const buffer = await fs.readFile(binPath);
    return { meta, buffer };
  } catch {
    return null;
  }
}

export async function deleteStoredEventBanner(id: string): Promise<boolean> {
  if (!isValidEventBannerId(id)) return false;
  const baseDir = getEventBannersBaseDir();
  const binPath = resolveContainedPath(baseDir, `${id}.bin`);
  const metaPath = resolveContainedPath(baseDir, `${id}.meta.json`);
  if (!binPath || !metaPath) return false;

  await Promise.all([
    fs.unlink(binPath).catch(() => undefined),
    fs.unlink(metaPath).catch(() => undefined),
  ]);
  return true;
}
