export const STORAGE_BUCKETS = {
  media: "buildx-media",
  private: "buildx-private",
} as const;

export const MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_ATTACHMENT_UPLOAD_BYTES = 10 * 1024 * 1024;

export {
  SUPABASE_MEDIA_BUCKET,
  SUPABASE_PRIVATE_BUCKET,
  uploadObjectToSupabaseStorage,
  readSupabaseStoredFileMeta,
  downloadSupabaseStoredFilePayload,
  createSignedSupabaseFileUrl,
  deleteSupabaseStoredFile,
  type StoredAssetKind,
  type SupabaseStoredFileInfo,
} from "@/lib/supabase/storage";
