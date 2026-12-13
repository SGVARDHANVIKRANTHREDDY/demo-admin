-- =============================================================================
-- BuildX-admin Supabase Storage Buckets, Object Policies & File Metadata
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.stored_files (
  id TEXT PRIMARY KEY,
  bucket TEXT NOT NULL CHECK (bucket IN ('buildx-media', 'buildx-private')),
  object_path TEXT NOT NULL,
  asset_kind TEXT NOT NULL CHECK (
    asset_kind IN ('attachment', 'org_banner', 'event_poster', 'cert_background', 'cert_pdf', 'media_asset')
  ),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  entity_id TEXT,
  uploaded_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stored_files_bucket ON public.stored_files(bucket, asset_kind);
CREATE INDEX IF NOT EXISTS idx_stored_files_entity ON public.stored_files(entity_id);

ALTER TABLE public.stored_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stored_files_read_scoped ON public.stored_files;
CREATE POLICY stored_files_read_scoped ON public.stored_files
FOR SELECT TO authenticated
USING (
  public.bx_is_staff_admin()
  OR public.bx_current_role() IN ('principal', 'hod')
  OR (bucket = 'buildx-media' AND visibility = 'public')
  OR uploaded_by_id = (SELECT id FROM public.bx_current_profile())
);

DROP POLICY IF EXISTS stored_files_write_scoped ON public.stored_files;
CREATE POLICY stored_files_write_scoped ON public.stored_files
FOR ALL TO authenticated
USING (
  public.bx_is_staff_admin()
  OR public.bx_current_role() IN ('organization_lead', 'domain_lead')
  OR uploaded_by_id = (SELECT id FROM public.bx_current_profile())
)
WITH CHECK (
  public.bx_is_staff_admin()
  OR public.bx_current_role() IN ('organization_lead', 'domain_lead', 'student', 'principal', 'hod')
);

-- Private buckets: assets are served only through authenticated API routes or signed URLs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'buildx-media',
    'buildx-media',
    FALSE,
    12582912,
    ARRAY['image/png','image/jpeg','image/webp','application/pdf','application/vnd.openxmlformats-officedocument.presentationml.presentation']
  ),
  (
    'buildx-private',
    'buildx-private',
    FALSE,
    26214400,
    NULL
  )
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS bx_storage_staff_all ON storage.objects;
CREATE POLICY bx_storage_staff_all ON storage.objects
FOR ALL TO authenticated
USING (
  bucket_id IN ('buildx-media', 'buildx-private')
  AND (
    public.bx_is_staff_admin()
    OR (bucket_id = 'buildx-media' AND public.bx_current_role() IN ('organization_lead', 'domain_lead', 'principal', 'hod'))
  )
)
WITH CHECK (
  bucket_id IN ('buildx-media', 'buildx-private')
  AND (
    public.bx_is_staff_admin()
    OR (bucket_id = 'buildx-media' AND public.bx_current_role() IN ('organization_lead', 'domain_lead'))
  )
);

ALTER TABLE public.mail_messages
  ADD COLUMN IF NOT EXISTS original_folder TEXT,
  ADD COLUMN IF NOT EXISTS recipient_count INTEGER,
  ADD COLUMN IF NOT EXISTS delivery_mode TEXT;
