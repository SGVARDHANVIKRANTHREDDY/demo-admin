-- =============================================================================
-- BuildX-admin Security & Privacy View Hardening (Migration 202612130001)
-- Ensures all five *_safe views run with caller RLS (`security_invoker = true`)
-- and tightens write checks on tickets, notifications, and stored_files.
-- =============================================================================

-- 1. Enforce caller RLS on all five privacy-redacting views (PostgreSQL 15+)
ALTER VIEW public.students_safe SET (security_invoker = true);
ALTER VIEW public.principals_safe SET (security_invoker = true);
ALTER VIEW public.organizations_safe SET (security_invoker = true);
ALTER VIEW public.organization_members_safe SET (security_invoker = true);
ALTER VIEW public.event_registrations_safe SET (security_invoker = true);

-- 2. Tighten tickets write policy so non-staff cannot forge another user's requester_id
DROP POLICY IF EXISTS tickets_write_scoped ON public.tickets;
CREATE POLICY tickets_write_scoped ON public.tickets FOR ALL TO authenticated
USING (
  public.bx_is_super_admin()
  OR (public.bx_current_role() = 'admin' AND assigned_admin_id = (SELECT id FROM public.bx_current_profile()) AND status <> 'Closed')
  OR requester_id = (SELECT id FROM public.bx_current_profile())
  OR lower(requester_email) = (SELECT email_lower FROM public.bx_current_profile())
)
WITH CHECK (
  public.bx_is_super_admin()
  OR (public.bx_current_role() = 'admin' AND assigned_admin_id = (SELECT id FROM public.bx_current_profile()))
  OR requester_id = (SELECT id FROM public.bx_current_profile())
  OR lower(requester_email) = (SELECT email_lower FROM public.bx_current_profile())
);

-- 3. Restrict global notification updates/deletes away from students
DROP POLICY IF EXISTS notifications_update ON public.notifications;
DROP POLICY IF EXISTS notifications_insert_auth ON public.notifications;
DROP POLICY IF EXISTS notifications_manage_staff ON public.notifications;

CREATE POLICY notifications_insert_auth ON public.notifications FOR INSERT TO authenticated
WITH CHECK (TRUE);

CREATE POLICY notifications_manage_staff ON public.notifications FOR UPDATE TO authenticated
USING (public.bx_current_role() <> 'student')
WITH CHECK (public.bx_current_role() <> 'student');

-- 4. Tighten stored_files scoping so private attachments aren't readable by unrelated roles
DROP POLICY IF EXISTS stored_files_read_scoped ON public.stored_files;
CREATE POLICY stored_files_read_scoped ON public.stored_files
FOR SELECT TO authenticated
USING (
  public.bx_is_staff_admin()
  OR (bucket = 'buildx-media' AND visibility = 'public')
  OR (public.bx_current_role() IN ('principal', 'hod') AND asset_kind <> 'attachment')
  OR uploaded_by_id = (SELECT id FROM public.bx_current_profile())
);

DROP POLICY IF EXISTS stored_files_write_scoped ON public.stored_files;
CREATE POLICY stored_files_write_scoped ON public.stored_files
FOR ALL TO authenticated
USING (
  public.bx_is_staff_admin()
  OR (
    public.bx_current_role() IN ('organization_lead', 'domain_lead')
    AND uploaded_by_id = (SELECT id FROM public.bx_current_profile())
  )
  OR uploaded_by_id = (SELECT id FROM public.bx_current_profile())
)
WITH CHECK (
  public.bx_is_staff_admin()
  OR (
    public.bx_current_role() IN ('organization_lead', 'domain_lead', 'student', 'principal', 'hod')
    AND (uploaded_by_id IS NULL OR uploaded_by_id = (SELECT id FROM public.bx_current_profile()))
  )
);
