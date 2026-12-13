-- =============================================================================
-- BuildX-admin Row Level Security (RLS), Privacy & Authorization Policies
-- =============================================================================

-- Security-definer helper functions to avoid recursive RLS lookups
CREATE OR REPLACE FUNCTION public.bx_current_profile()
RETURNS public.profiles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.*
  FROM public.profiles p
  WHERE p.auth_user_id = auth.uid()
    AND p.active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.bx_current_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.bx_current_profile();
$$;

CREATE OR REPLACE FUNCTION public.bx_is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.bx_current_role() = 'super_admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.bx_is_staff_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.bx_current_role() IN ('super_admin', 'admin'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.bx_current_org_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organization_id FROM public.bx_current_profile();
$$;

CREATE OR REPLACE FUNCTION public.bx_has_event_permission(p_event_id TEXT, p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.bx_is_super_admin() THEN TRUE
    ELSE EXISTS (
      SELECT 1
      FROM public.bx_current_profile() me
      JOIN public.events e ON e.id = p_event_id
      LEFT JOIN public.event_coordinators ec
        ON ec.event_id = e.id
        AND (ec.user_id = me.id OR lower(ec.email) = me.email_lower)
      WHERE e.created_by_id = me.id
         OR e.primary_organizer_user_id = me.id
         OR lower(e.organizer_email) = me.email_lower
         OR (me.role = 'admin' AND me.id = ANY(e.assigned_admin_ids))
         OR (ec.id IS NOT NULL AND p_perm = ANY(ec.permissions))
    )
  END;
$$;

-- Authorized Support Ticket Contact RPC (enforces ticket scope & writes audit log)
CREATE OR REPLACE FUNCTION public.get_authorized_ticket_contact(p_ticket_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.profiles;
  v_t public.tickets;
BEGIN
  SELECT * INTO v_me FROM public.bx_current_profile();
  IF v_me.id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_t FROM public.tickets WHERE id = p_ticket_id LIMIT 1;
  IF v_t.id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_me.role = 'super_admin' THEN
    RETURN v_t.contact_info;
  END IF;

  IF v_me.role = 'student' AND (v_t.requester_id = v_me.id OR lower(v_t.requester_email) = v_me.email_lower) THEN
    RETURN v_t.contact_info;
  END IF;

  IF v_me.role = 'admin'
     AND v_t.ticket_type = 'Student Support'
     AND (v_t.assigned_admin_id = v_me.id OR v_t.created_by_id = v_me.id) THEN
    IF v_t.contact_info IS NOT NULL THEN
      INSERT INTO public.contact_access_logs (
        id, viewer_user_id, viewer_name, viewer_role,
        target_student_id, target_student_email, ticket_id, context
      ) VALUES (
        'cal-' || encode(gen_random_bytes(8), 'hex'),
        v_me.id, v_me.name, 'Admin',
        v_t.student_id, v_t.requester_email, v_t.id, 'rls_support_ticket_rpc'
      );
    END IF;
    RETURN v_t.contact_info;
  END IF;

  RETURN NULL;
END;
$$;

-- Enable RLS across all tables
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.principals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_coordinators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_task_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_assignment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_email_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_campaign_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_dispatch_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_dispatch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_mapping_presets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulk_mail_column_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_job_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_counters ENABLE ROW LEVEL SECURITY;

-- Roles & Settings & Departments
DROP POLICY IF EXISTS roles_read_auth ON public.roles;
CREATE POLICY roles_read_auth ON public.roles FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS roles_manage_super ON public.roles;
CREATE POLICY roles_manage_super ON public.roles FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS settings_read_auth ON public.platform_settings;
CREATE POLICY settings_read_auth ON public.platform_settings FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS settings_manage_super ON public.platform_settings;
CREATE POLICY settings_manage_super ON public.platform_settings FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS departments_read_auth ON public.departments;
CREATE POLICY departments_read_auth ON public.departments FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS departments_write_staff ON public.departments;
CREATE POLICY departments_write_staff ON public.departments FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());

-- Profiles
DROP POLICY IF EXISTS profiles_read_scoped ON public.profiles;
CREATE POLICY profiles_read_scoped ON public.profiles FOR SELECT TO authenticated
USING (
  auth_user_id = auth.uid()
  OR public.bx_is_staff_admin()
  OR public.bx_current_role() IN ('principal', 'hod')
  OR (public.bx_current_role() IN ('organization_lead', 'domain_lead') AND organization_id = public.bx_current_org_id())
);
DROP POLICY IF EXISTS profiles_manage_super ON public.profiles;
CREATE POLICY profiles_manage_super ON public.profiles FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

-- Students (Students see own record; staff see department/all)
DROP POLICY IF EXISTS students_read_scoped ON public.students;
CREATE POLICY students_read_scoped ON public.students FOR SELECT TO authenticated
USING (
  public.bx_is_staff_admin()
  OR public.bx_current_role() = 'principal'
  OR (public.bx_current_role() = 'hod' AND department_code = (SELECT department_code FROM public.bx_current_profile()))
  OR lower(email) = (SELECT email_lower FROM public.bx_current_profile())
);
DROP POLICY IF EXISTS students_write_staff ON public.students;
CREATE POLICY students_write_staff ON public.students FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());

-- Principals
DROP POLICY IF EXISTS principals_read_staff ON public.principals;
CREATE POLICY principals_read_staff ON public.principals FOR SELECT TO authenticated USING (public.bx_is_staff_admin() OR public.bx_current_role() = 'principal');
DROP POLICY IF EXISTS principals_manage_super ON public.principals;
CREATE POLICY principals_manage_super ON public.principals FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

-- Projects
DROP POLICY IF EXISTS projects_read_scoped ON public.projects;
CREATE POLICY projects_read_scoped ON public.projects FOR SELECT TO authenticated
USING (
  public.bx_is_staff_admin()
  OR public.bx_current_role() = 'principal'
  OR (public.bx_current_role() = 'hod' AND department_code = (SELECT department_code FROM public.bx_current_profile()))
  OR lower(student_email) = (SELECT email_lower FROM public.bx_current_profile())
);
DROP POLICY IF EXISTS projects_write_staff ON public.projects;
CREATE POLICY projects_write_staff ON public.projects FOR ALL TO authenticated
USING (public.bx_is_staff_admin() OR public.bx_current_role() IN ('principal', 'hod'))
WITH CHECK (public.bx_is_staff_admin() OR public.bx_current_role() IN ('principal', 'hod'));

-- Organizations & Scoped Domains/Members/Submissions (Org Leads strictly isolated to own organization)
DROP POLICY IF EXISTS orgs_read_scoped ON public.organizations;
CREATE POLICY orgs_read_scoped ON public.organizations FOR SELECT TO authenticated
USING (
  public.bx_current_role() NOT IN ('organization_lead', 'domain_lead')
  OR id = public.bx_current_org_id()
);
DROP POLICY IF EXISTS orgs_manage_super ON public.organizations;
CREATE POLICY orgs_manage_super ON public.organizations FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS org_domains_read_scoped ON public.organization_domains;
CREATE POLICY org_domains_read_scoped ON public.organization_domains FOR SELECT TO authenticated
USING (
  public.bx_current_role() NOT IN ('organization_lead', 'domain_lead')
  OR organization_id = public.bx_current_org_id()
);
DROP POLICY IF EXISTS org_domains_manage_super ON public.organization_domains;
CREATE POLICY org_domains_manage_super ON public.organization_domains FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS org_members_read_scoped ON public.organization_members;
CREATE POLICY org_members_read_scoped ON public.organization_members FOR SELECT TO authenticated
USING (
  public.bx_current_role() NOT IN ('organization_lead', 'domain_lead')
  OR organization_id = public.bx_current_org_id()
);
DROP POLICY IF EXISTS org_members_manage_super ON public.organization_members;
CREATE POLICY org_members_manage_super ON public.organization_members FOR ALL TO authenticated USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS org_submissions_read_scoped ON public.organization_submissions;
CREATE POLICY org_submissions_read_scoped ON public.organization_submissions FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR (public.bx_current_role() IN ('organization_lead', 'domain_lead') AND organization_id = public.bx_current_org_id())
);
DROP POLICY IF EXISTS org_submissions_insert_lead ON public.organization_submissions;
CREATE POLICY org_submissions_insert_lead ON public.organization_submissions FOR INSERT TO authenticated
WITH CHECK (
  public.bx_is_super_admin()
  OR (
    public.bx_current_role() = 'organization_lead'
    AND organization_id = public.bx_current_org_id()
    AND status IN ('Draft', 'Pending Approval')
  )
);
DROP POLICY IF EXISTS org_submissions_review_super ON public.organization_submissions;
CREATE POLICY org_submissions_review_super ON public.organization_submissions FOR UPDATE TO authenticated
USING (public.bx_is_super_admin() AND submitted_by_id IS DISTINCT FROM (SELECT id FROM public.bx_current_profile()))
WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS org_invitations_super ON public.organization_invitations;
CREATE POLICY org_invitations_super ON public.organization_invitations FOR ALL TO authenticated
USING (public.bx_is_super_admin()) WITH CHECK (public.bx_is_super_admin());

DROP POLICY IF EXISTS org_activities_read_scoped ON public.organization_activities;
CREATE POLICY org_activities_read_scoped ON public.organization_activities FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR public.bx_is_staff_admin()
  OR (public.bx_current_role() IN ('organization_lead', 'domain_lead') AND organization_id = public.bx_current_org_id())
);
DROP POLICY IF EXISTS org_activities_insert_auth ON public.organization_activities;
CREATE POLICY org_activities_insert_auth ON public.organization_activities FOR INSERT TO authenticated WITH CHECK (public.bx_is_super_admin() OR (public.bx_current_role() = 'organization_lead' AND organization_id = public.bx_current_org_id()));

-- Events, Coordinators & Registrations
DROP POLICY IF EXISTS events_read_scoped ON public.events;
CREATE POLICY events_read_scoped ON public.events FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR status IN ('Published', 'Ongoing', 'Completed')
  OR public.bx_has_event_permission(id, 'view_reports')
  OR (public.bx_current_role() IN ('organization_lead', 'domain_lead') AND organization_id = public.bx_current_org_id())
);
DROP POLICY IF EXISTS events_write_scoped ON public.events;
CREATE POLICY events_write_scoped ON public.events FOR ALL TO authenticated
USING (public.bx_is_super_admin() OR public.bx_has_event_permission(id, 'edit_event'))
WITH CHECK (public.bx_is_super_admin() OR (public.bx_current_role() = 'organization_lead' AND organization_id = public.bx_current_org_id()));

DROP POLICY IF EXISTS event_coords_read ON public.event_coordinators;
CREATE POLICY event_coords_read ON public.event_coordinators FOR SELECT TO authenticated USING (public.bx_is_staff_admin() OR public.bx_has_event_permission(event_id, 'view_reports'));
DROP POLICY IF EXISTS event_coords_write ON public.event_coordinators;
CREATE POLICY event_coords_write ON public.event_coordinators FOR ALL TO authenticated USING (public.bx_is_super_admin() OR public.bx_has_event_permission(event_id, 'edit_event')) WITH CHECK (public.bx_is_super_admin() OR public.bx_has_event_permission(event_id, 'edit_event'));

DROP POLICY IF EXISTS event_regs_read_scoped ON public.event_registrations;
CREATE POLICY event_regs_read_scoped ON public.event_registrations FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR public.bx_has_event_permission(event_id, 'manage_registrations')
  OR student_email_lower = (SELECT email_lower FROM public.bx_current_profile())
);
DROP POLICY IF EXISTS event_regs_write_scoped ON public.event_registrations;
CREATE POLICY event_regs_write_scoped ON public.event_registrations FOR ALL TO authenticated
USING (public.bx_is_super_admin() OR public.bx_has_event_permission(event_id, 'manage_registrations') OR student_email_lower = (SELECT email_lower FROM public.bx_current_profile()))
WITH CHECK (public.bx_is_super_admin() OR public.bx_has_event_permission(event_id, 'manage_registrations') OR student_email_lower = (SELECT email_lower FROM public.bx_current_profile()));

DROP POLICY IF EXISTS event_tasks_scoped ON public.event_tasks;
CREATE POLICY event_tasks_scoped ON public.event_tasks FOR ALL TO authenticated
USING (public.bx_is_super_admin() OR assigned_admin_id = (SELECT id FROM public.bx_current_profile()) OR public.bx_has_event_permission(event_id, 'edit_event'))
WITH CHECK (public.bx_is_super_admin() OR public.bx_has_event_permission(event_id, 'edit_event'));

DROP POLICY IF EXISTS event_task_acts_scoped ON public.event_task_activities;
CREATE POLICY event_task_acts_scoped ON public.event_task_activities FOR ALL TO authenticated USING (public.bx_is_staff_admin() OR public.bx_has_event_permission(event_id, 'view_reports')) WITH CHECK (public.bx_is_staff_admin() OR public.bx_has_event_permission(event_id, 'edit_event'));
DROP POLICY IF EXISTS event_acts_scoped ON public.event_activities;
CREATE POLICY event_acts_scoped ON public.event_activities FOR ALL TO authenticated USING (public.bx_is_staff_admin() OR public.bx_has_event_permission(event_id, 'view_reports')) WITH CHECK (public.bx_is_staff_admin() OR public.bx_has_event_permission(event_id, 'edit_event'));

-- Certificates
DROP POLICY IF EXISTS cert_tpls_read_staff ON public.certificate_templates;
CREATE POLICY cert_tpls_read_staff ON public.certificate_templates FOR SELECT TO authenticated USING (public.bx_current_role() <> 'student');
DROP POLICY IF EXISTS cert_tpls_write_staff ON public.certificate_templates;
CREATE POLICY cert_tpls_write_staff ON public.certificate_templates FOR ALL TO authenticated USING (public.bx_is_staff_admin() OR public.bx_current_role() = 'organization_lead') WITH CHECK (public.bx_is_staff_admin() OR public.bx_current_role() = 'organization_lead');

DROP POLICY IF EXISTS certs_read_scoped ON public.certificates;
CREATE POLICY certs_read_scoped ON public.certificates FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR (event_id IS NOT NULL AND public.bx_has_event_permission(event_id, 'generate_certificates'))
  OR recipient_email_lower = (SELECT email_lower FROM public.bx_current_profile())
);
DROP POLICY IF EXISTS certs_write_scoped ON public.certificates;
CREATE POLICY certs_write_scoped ON public.certificates FOR ALL TO authenticated
USING (public.bx_is_super_admin() OR (event_id IS NOT NULL AND public.bx_has_event_permission(event_id, 'generate_certificates')))
WITH CHECK (public.bx_is_super_admin() OR (event_id IS NOT NULL AND public.bx_has_event_permission(event_id, 'generate_certificates')));

DROP POLICY IF EXISTS cert_delivery_staff ON public.certificate_delivery_logs;
CREATE POLICY cert_delivery_staff ON public.certificate_delivery_logs FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());

-- Tickets (Students see ONLY own tickets & NEVER visibility = 'internal' messages/attachments; Admins scoped to assigned/open dept)
DROP POLICY IF EXISTS tickets_read_scoped ON public.tickets;
CREATE POLICY tickets_read_scoped ON public.tickets FOR SELECT TO authenticated
USING (
  public.bx_is_super_admin()
  OR (public.bx_current_role() = 'admin' AND (assigned_admin_id = (SELECT id FROM public.bx_current_profile()) OR status = 'Closed'))
  OR (public.bx_current_role() IN ('principal', 'hod') AND ticket_type = 'Project Review')
  OR (requester_id = (SELECT id FROM public.bx_current_profile()) OR lower(requester_email) = (SELECT email_lower FROM public.bx_current_profile()))
);
DROP POLICY IF EXISTS tickets_write_scoped ON public.tickets;
CREATE POLICY tickets_write_scoped ON public.tickets FOR ALL TO authenticated
USING (
  public.bx_is_super_admin()
  OR (public.bx_current_role() = 'admin' AND assigned_admin_id = (SELECT id FROM public.bx_current_profile()) AND status <> 'Closed')
  OR requester_id = (SELECT id FROM public.bx_current_profile())
)
WITH CHECK (TRUE);

DROP POLICY IF EXISTS ticket_msgs_read_scoped ON public.ticket_messages;
CREATE POLICY ticket_msgs_read_scoped ON public.ticket_messages FOR SELECT TO authenticated
USING (
  (public.bx_is_staff_admin() OR visibility = 'public')
  AND EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id)
);
DROP POLICY IF EXISTS ticket_msgs_insert_scoped ON public.ticket_messages;
CREATE POLICY ticket_msgs_insert_scoped ON public.ticket_messages FOR INSERT TO authenticated
WITH CHECK (
  (visibility = 'public' OR public.bx_is_staff_admin())
  AND EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id)
);

DROP POLICY IF EXISTS ticket_att_read_scoped ON public.ticket_attachments;
CREATE POLICY ticket_att_read_scoped ON public.ticket_attachments FOR SELECT TO authenticated
USING ((public.bx_is_staff_admin() OR visibility = 'public') AND EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id));
DROP POLICY IF EXISTS ticket_att_insert_scoped ON public.ticket_attachments;
CREATE POLICY ticket_att_insert_scoped ON public.ticket_attachments FOR INSERT TO authenticated
WITH CHECK ((visibility = 'public' OR public.bx_is_staff_admin()) AND EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id));

DROP POLICY IF EXISTS ticket_act_read ON public.ticket_activities;
CREATE POLICY ticket_act_read ON public.ticket_activities FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id));
DROP POLICY IF EXISTS ticket_act_write ON public.ticket_activities;
CREATE POLICY ticket_act_write ON public.ticket_activities FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id));
DROP POLICY IF EXISTS ticket_assign_staff ON public.ticket_assignment_history;
CREATE POLICY ticket_assign_staff ON public.ticket_assignment_history FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_super_admin());
DROP POLICY IF EXISTS ticket_email_staff ON public.ticket_email_deliveries;
CREATE POLICY ticket_email_staff ON public.ticket_email_deliveries FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());

-- Contact Access Logs (Super Admin reads all; Admin reads own; inserted via RPC/server)
DROP POLICY IF EXISTS contact_logs_read ON public.contact_access_logs;
CREATE POLICY contact_logs_read ON public.contact_access_logs FOR SELECT TO authenticated
USING (public.bx_is_super_admin() OR viewer_user_id = (SELECT id FROM public.bx_current_profile()));
DROP POLICY IF EXISTS contact_logs_insert ON public.contact_access_logs;
CREATE POLICY contact_logs_insert ON public.contact_access_logs FOR INSERT TO authenticated
WITH CHECK (viewer_user_id = (SELECT id FROM public.bx_current_profile()) OR public.bx_is_super_admin());

-- Email, Imports, Audit, Notifications
DROP POLICY IF EXISTS email_tpls_staff ON public.email_templates;
CREATE POLICY email_tpls_staff ON public.email_templates FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS email_logs_staff ON public.email_campaign_logs;
CREATE POLICY email_logs_staff ON public.email_campaign_logs FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS email_batches_staff ON public.email_dispatch_batches;
CREATE POLICY email_batches_staff ON public.email_dispatch_batches FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS email_items_staff ON public.email_dispatch_items;
CREATE POLICY email_items_staff ON public.email_dispatch_items FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS mail_msgs_staff ON public.mail_messages;
CREATE POLICY mail_msgs_staff ON public.mail_messages FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS import_presets_staff ON public.import_mapping_presets;
CREATE POLICY import_presets_staff ON public.import_mapping_presets FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS bulk_col_tpls_staff ON public.bulk_mail_column_templates;
CREATE POLICY bulk_col_tpls_staff ON public.bulk_mail_column_templates FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS import_jobs_staff ON public.import_jobs;
CREATE POLICY import_jobs_staff ON public.import_jobs FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS import_rows_staff ON public.import_job_rows;
CREATE POLICY import_rows_staff ON public.import_job_rows FOR ALL TO authenticated USING (public.bx_is_staff_admin()) WITH CHECK (public.bx_is_staff_admin());
DROP POLICY IF EXISTS audit_logs_read ON public.audit_logs;
CREATE POLICY audit_logs_read ON public.audit_logs FOR SELECT TO authenticated USING (public.bx_is_staff_admin() OR public.bx_current_role() IN ('principal', 'hod'));
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (TRUE);
DROP POLICY IF EXISTS activity_items_read ON public.activity_items;
CREATE POLICY activity_items_read ON public.activity_items FOR SELECT TO authenticated USING (public.bx_current_role() <> 'student');
DROP POLICY IF EXISTS activity_items_insert ON public.activity_items;
CREATE POLICY activity_items_insert ON public.activity_items FOR INSERT TO authenticated WITH CHECK (TRUE);
DROP POLICY IF EXISTS notifications_read ON public.notifications;
CREATE POLICY notifications_read ON public.notifications FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
DROP POLICY IF EXISTS counters_read ON public.code_counters;
CREATE POLICY counters_read ON public.code_counters FOR SELECT TO authenticated USING (public.bx_current_role() <> 'student');

-- Privacy-enforcing read views (redact personal contact numbers unless Super Admin)
CREATE OR REPLACE VIEW public.students_safe AS
SELECT
  id, profile_id, name, email, student_id, department_code, academic_year, status, joined_date, projects_count, gpa,
  CASE WHEN public.bx_is_super_admin() THEN phone ELSE NULL END AS phone,
  created_at, updated_at
FROM public.students;

CREATE OR REPLACE VIEW public.principals_safe AS
SELECT
  id, profile_id, name, email, institution, active, joined_date,
  CASE WHEN public.bx_is_super_admin() THEN phone ELSE NULL END AS phone,
  created_at, updated_at
FROM public.principals;

CREATE OR REPLACE VIEW public.organizations_safe AS
SELECT
  id, code, name, tagline, description, category, department_scope, faculty_advisor, contact_email, location, founded_year,
  banner_url, banner_file_name, status, approval_status, created_by_id, created_by_name, created_at, updated_at,
  CASE WHEN public.bx_is_super_admin() THEN contact_phone ELSE NULL END AS contact_phone
FROM public.organizations;

CREATE OR REPLACE VIEW public.organization_members_safe AS
SELECT
  id, organization_id, profile_id, name, email, hierarchy_tier, leadership_role, role_title, designation,
  domain_id, domain_name, linkedin_url, student_id, department_code, academic_year, bio, joined_date,
  status, approval_status, account_status, invitation_sent_at, submitted_by_id, submitted_by_name, reviewed_by_name, rejection_reason,
  CASE WHEN public.bx_is_super_admin() THEN phone ELSE NULL END AS phone,
  created_at, updated_at
FROM public.organization_members;

CREATE OR REPLACE VIEW public.event_registrations_safe AS
SELECT
  id, event_id, registration_ref, student_id, profile_id, student_roll_number, student_name, student_email,
  department_code, academic_year, status, attendance_status, attendance_marked_at, attendance_marked_by_name,
  qr_check_in_token, certificate_category, custom_answers, registered_at, updated_at,
  CASE WHEN public.bx_is_super_admin() THEN phone ELSE NULL END AS phone
FROM public.event_registrations;
