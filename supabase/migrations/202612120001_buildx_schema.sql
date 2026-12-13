-- =============================================================================
-- BuildX-admin PostgreSQL Schema (Migration 0001)
-- Normalized authoritative schema replacing SQLite & app_state_kv JSON store.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Roles & Platform Configuration (Legitimate System Config)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id TEXT PRIMARY KEY CHECK (
    id IN ('super_admin', 'admin', 'principal', 'hod', 'organization_lead', 'domain_lead', 'student')
  ),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  general JSONB NOT NULL DEFAULT '{}'::JSONB,
  notifications JSONB NOT NULL DEFAULT '{}'::JSONB,
  email JSONB NOT NULL DEFAULT '{}'::JSONB,
  appearance JSONB NOT NULL DEFAULT '{}'::JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Academic Departments & User Profiles (Linked to Supabase auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  hod_name TEXT NOT NULL DEFAULT '',
  hod_email TEXT NOT NULL DEFAULT '',
  student_count INTEGER NOT NULL DEFAULT 0 CHECK (student_count >= 0),
  project_count INTEGER NOT NULL DEFAULT 0 CHECK (project_count >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organizations (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT UNIQUE NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  department_scope TEXT NOT NULL DEFAULT 'All Departments',
  faculty_advisor TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  location TEXT NOT NULL DEFAULT 'Main Campus',
  founded_year INTEGER NOT NULL DEFAULT 2024,
  banner_url TEXT,
  banner_file_name TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Recruiting', 'Inactive')),
  approval_status TEXT NOT NULL DEFAULT 'Approved' CHECK (approval_status IN ('Draft', 'Pending Approval', 'Approved', 'Rejected')),
  created_by_id TEXT,
  created_by_name TEXT NOT NULL DEFAULT 'Super Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_domains (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  lead_member_id TEXT,
  lead_user_id TEXT,
  lead_name TEXT,
  lead_email TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  approval_status TEXT NOT NULL DEFAULT 'Approved' CHECK (approval_status IN ('Draft', 'Pending Approval', 'Approved', 'Rejected')),
  submitted_by_id TEXT,
  submitted_by_name TEXT,
  reviewed_by_id TEXT,
  reviewed_by_name TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  email_lower TEXT GENERATED ALWAYS AS (lower(email)) STORED,
  role TEXT NOT NULL REFERENCES public.roles(id),
  title TEXT,
  department_code TEXT REFERENCES public.departments(code) ON UPDATE CASCADE ON DELETE SET NULL,
  department_scopes TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
  organization_name TEXT,
  domain_id TEXT REFERENCES public.organization_domains(id) ON DELETE SET NULL,
  domain_name TEXT,
  student_id TEXT,
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  has_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_auth_uid ON public.profiles(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles(email_lower);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_org ON public.profiles(organization_id);

-- -----------------------------------------------------------------------------
-- 3. Students, Principals & Projects
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.students (
  id TEXT PRIMARY KEY,
  profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  email_lower TEXT GENERATED ALWAYS AS (lower(email)) STORED,
  student_id TEXT UNIQUE NOT NULL,
  department_code TEXT NOT NULL REFERENCES public.departments(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  academic_year INTEGER NOT NULL CHECK (academic_year IN (1, 2, 3, 4)),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Suspended')),
  joined_date DATE NOT NULL DEFAULT CURRENT_DATE,
  projects_count INTEGER NOT NULL DEFAULT 0 CHECK (projects_count >= 0),
  phone TEXT,
  gpa TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_students_dept ON public.students(department_code);
CREATE INDEX IF NOT EXISTS idx_students_status ON public.students(status);

CREATE TABLE IF NOT EXISTS public.principals (
  id TEXT PRIMARY KEY,
  profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  institution TEXT NOT NULL,
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  joined_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_email TEXT NOT NULL,
  student_id TEXT,
  department_code TEXT NOT NULL REFERENCES public.departments(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  category TEXT NOT NULL,
  submitted_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Under Review', 'Approved', 'Rejected', 'Revision Required')),
  supervisor TEXT NOT NULL DEFAULT '',
  team_members JSONB NOT NULL DEFAULT '[]'::JSONB,
  verified_by TEXT,
  verified_by_role TEXT,
  verified_at TEXT,
  verification_note TEXT,
  assigned_to TEXT,
  assigned_to_role TEXT,
  assigned_to_email TEXT,
  assigned_by TEXT,
  assigned_at TEXT,
  abstract TEXT NOT NULL DEFAULT '',
  documents JSONB NOT NULL DEFAULT '[]'::JSONB,
  comments JSONB NOT NULL DEFAULT '[]'::JSONB,
  history JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects(status);
CREATE INDEX IF NOT EXISTS idx_projects_dept ON public.projects(department_code);
CREATE INDEX IF NOT EXISTS idx_projects_student_email ON public.projects(lower(student_email));

-- -----------------------------------------------------------------------------
-- 4. Organization Members, Submissions, Invitations & Activity
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organization_members (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  hierarchy_tier TEXT NOT NULL CHECK (hierarchy_tier IN ('President', 'Vice President', 'Core Member', 'Executive', 'Member')),
  leadership_role TEXT NOT NULL DEFAULT 'Executive Member' CHECK (leadership_role IN ('Main Lead', 'Co-Lead', 'Domain Lead', 'Executive Member')),
  role_title TEXT NOT NULL,
  designation TEXT,
  domain_id TEXT REFERENCES public.organization_domains(id) ON DELETE SET NULL,
  domain_name TEXT,
  linkedin_url TEXT,
  student_id TEXT,
  department_code TEXT NOT NULL,
  academic_year INTEGER CHECK (academic_year IN (1, 2, 3, 4)),
  bio TEXT,
  joined_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Removed')),
  approval_status TEXT NOT NULL DEFAULT 'Approved' CHECK (approval_status IN ('Draft', 'Pending Approval', 'Approved', 'Rejected')),
  account_status TEXT NOT NULL DEFAULT 'Not Invited' CHECK (account_status IN ('Not Invited', 'Invited', 'Activated')),
  invitation_sent_at TEXT,
  submitted_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name TEXT,
  reviewed_by_name TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.organization_members(organization_id, leadership_role, approval_status);

CREATE TABLE IF NOT EXISTS public.organization_submissions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  submission_type TEXT NOT NULL CHECK (submission_type IN ('domain_create', 'domain_update', 'lead_assign', 'member_add', 'member_update', 'member_remove', 'org_update')),
  target_entity_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  previous_payload JSONB,
  proposed_payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Draft', 'Pending Approval', 'Approved', 'Rejected')),
  submitted_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  reviewed_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by_name TEXT,
  rejection_reason TEXT,
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_org_submissions_org ON public.organization_submissions(organization_id, status);

CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES public.organization_members(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  leadership_role TEXT NOT NULL,
  domain_id TEXT REFERENCES public.organization_domains(id) ON DELETE SET NULL,
  domain_name TEXT,
  token_hash TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Accepted', 'Revoked', 'Expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  invited_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_email ON public.organization_invitations(lower(email), status);

CREATE TABLE IF NOT EXISTS public.organization_activities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. Certificate Templates, Events, Coordinators, Registrations, Tasks & Certs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  background_asset_id TEXT,
  background_file_name TEXT,
  background_mime_type TEXT,
  background_preview_url TEXT,
  width_pt INTEGER NOT NULL DEFAULT 842,
  height_pt INTEGER NOT NULL DEFAULT 595,
  elements JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.events (
  id TEXT PRIMARY KEY,
  event_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('College-Level', 'Branch-Level', 'Association-Level')),
  status TEXT NOT NULL CHECK (status IN ('Draft', 'Published', 'Ongoing', 'Completed', 'Cancelled', 'Archived')),
  department_code TEXT REFERENCES public.departments(code) ON UPDATE CASCADE ON DELETE SET NULL,
  eligible_departments TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
  association_name TEXT,
  eligible_branches TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  eligibility_mode TEXT NOT NULL DEFAULT 'all' CHECK (eligibility_mode IN ('all', 'selected')),
  eligibility_notes TEXT,
  poster_url TEXT,
  poster_file_name TEXT,
  event_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  venue TEXT NOT NULL,
  registration_open_date TEXT NOT NULL,
  registration_close_date TEXT NOT NULL,
  max_capacity INTEGER NOT NULL DEFAULT 100 CHECK (max_capacity > 0),
  require_approval BOOLEAN NOT NULL DEFAULT FALSE,
  organizer_name TEXT NOT NULL,
  organizer_email TEXT NOT NULL,
  primary_organizer_user_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  primary_organizer_member_id TEXT REFERENCES public.organization_members(id) ON DELETE SET NULL,
  primary_organizer_type TEXT DEFAULT 'admin',
  contact_info TEXT NOT NULL,
  instructions TEXT,
  assigned_admin_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  assigned_admin_names TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  certificate_eligibility_rule TEXT NOT NULL DEFAULT 'present_only' CHECK (certificate_eligibility_rule IN ('present_only', 'registered_or_present')),
  default_certificate_template_id TEXT REFERENCES public.certificate_templates(id) ON DELETE SET NULL,
  custom_fields JSONB NOT NULL DEFAULT '[]'::JSONB,
  reminder_config JSONB NOT NULL DEFAULT '{"hours24":true,"hours2":true,"onRegistrationOpen":true}'::JSONB,
  published_at TEXT,
  cancelled_reason TEXT,
  created_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_org ON public.events(organization_id);
CREATE INDEX IF NOT EXISTS idx_events_status ON public.events(status);
CREATE INDEX IF NOT EXISTS idx_events_date ON public.events(event_date);

CREATE TABLE IF NOT EXISTS public.event_coordinators (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  member_id TEXT REFERENCES public.organization_members(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role_label TEXT NOT NULL,
  organizer_type TEXT NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_coordinators_event ON public.event_coordinators(event_id);
CREATE INDEX IF NOT EXISTS idx_event_coordinators_user ON public.event_coordinators(user_id);

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  registration_ref TEXT UNIQUE NOT NULL,
  student_id TEXT,
  profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  student_roll_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_email TEXT NOT NULL,
  student_email_lower TEXT GENERATED ALWAYS AS (lower(student_email)) STORED,
  department_code TEXT NOT NULL,
  academic_year INTEGER NOT NULL DEFAULT 1 CHECK (academic_year IN (1, 2, 3, 4)),
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Pending Approval', 'Rejected', 'Cancelled')),
  attendance_status TEXT NOT NULL DEFAULT 'Unmarked' CHECK (attendance_status IN ('Unmarked', 'Present', 'Absent')),
  attendance_marked_at TEXT,
  attendance_marked_by_name TEXT,
  qr_check_in_token TEXT UNIQUE NOT NULL,
  certificate_category TEXT,
  custom_answers JSONB NOT NULL DEFAULT '{}'::JSONB,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, student_email_lower)
);

CREATE INDEX IF NOT EXISTS idx_event_regs_event ON public.event_registrations(event_id, status);

CREATE TABLE IF NOT EXISTS public.event_tasks (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  assigned_admin_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_admin_name TEXT,
  assigned_admin_email TEXT,
  priority TEXT NOT NULL CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  start_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Assigned', 'In Progress', 'Completed', 'Overdue')),
  completion_notes TEXT,
  created_by_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_tasks_event ON public.event_tasks(event_id, status);

CREATE TABLE IF NOT EXISTS public.event_task_activities (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES public.event_tasks(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_activities (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.certificates (
  id TEXT PRIMARY KEY,
  certificate_code TEXT UNIQUE NOT NULL,
  event_id TEXT REFERENCES public.events(id) ON DELETE SET NULL,
  event_name TEXT NOT NULL,
  event_date TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES public.certificate_templates(id) ON DELETE RESTRICT,
  template_name TEXT,
  category TEXT NOT NULL,
  custom_category_label TEXT,
  registration_id TEXT REFERENCES public.event_registrations(id) ON DELETE SET NULL,
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  recipient_email_lower TEXT GENERATED ALWAYS AS (lower(recipient_email)) STORED,
  roll_number TEXT NOT NULL,
  department_code TEXT NOT NULL,
  issuing_organization TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  validity_status TEXT NOT NULL DEFAULT 'Valid' CHECK (validity_status IN ('Valid', 'Revoked')),
  revoked_at TEXT,
  revoked_by_name TEXT,
  revocation_reason TEXT,
  distribution_status TEXT NOT NULL,
  pdf_attachment_id TEXT,
  verification_url TEXT NOT NULL,
  custom_fields JSONB NOT NULL DEFAULT '{}'::JSONB,
  template_snapshot JSONB,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_certificates_event ON public.certificates(event_id);
CREATE INDEX IF NOT EXISTS idx_certificates_email ON public.certificates(recipient_email_lower);
CREATE INDEX IF NOT EXISTS idx_certificates_code ON public.certificates(certificate_code);

CREATE TABLE IF NOT EXISTS public.certificate_delivery_logs (
  id TEXT PRIMARY KEY,
  certificate_id TEXT NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  certificate_code TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. Ticket Management & Support Contact Access Audit
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tickets (
  id TEXT PRIMARY KEY,
  ticket_number TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  ticket_type TEXT NOT NULL CHECK (ticket_type IN ('Project Review', 'Student Support', 'Team Request')),
  source TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('New', 'Assigned', 'In Progress', 'Waiting for Student', 'Resolved', 'Closed', 'Reopened')),
  priority TEXT NOT NULL CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  requester_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  requester_role TEXT NOT NULL,
  student_id TEXT,
  department_code TEXT REFERENCES public.departments(code) ON UPDATE CASCADE ON DELETE SET NULL,
  contact_info TEXT,
  project_id TEXT REFERENCES public.projects(id) ON DELETE SET NULL,
  project_code TEXT,
  project_title TEXT,
  project_revision_count INTEGER NOT NULL DEFAULT 0,
  team_details JSONB,
  assigned_admin_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_admin_name TEXT,
  assigned_admin_email TEXT,
  assigned_by_id TEXT,
  assigned_by_name TEXT,
  assigned_at TEXT,
  department_scope TEXT,
  due_at TEXT,
  sla_label TEXT,
  resolution_type TEXT,
  resolution_reason TEXT,
  resolved_by_id TEXT,
  resolved_by_name TEXT,
  resolved_at TEXT,
  closed_by_id TEXT,
  closed_by_name TEXT,
  closed_at TEXT,
  reopening_reason TEXT,
  reopened_by_id TEXT,
  reopened_by_name TEXT,
  reopened_at TEXT,
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  escalated_at TEXT,
  created_by_id TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_project_review_unique
  ON public.tickets(project_id)
  WHERE project_id IS NOT NULL AND ticket_type = 'Project Review';
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON public.tickets(assigned_admin_id);
CREATE INDEX IF NOT EXISTS idx_tickets_dept ON public.tickets(department_code);

CREATE TABLE IF NOT EXISTS public.ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'internal')),
  message_type TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON public.ticket_messages(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS public.ticket_attachments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES public.ticket_messages(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  uploaded_by_id TEXT,
  uploaded_by_name TEXT NOT NULL,
  uploaded_by_role TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'internal')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ticket_activities (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  actor_id TEXT,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  reason_or_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ticket_assignment_history (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  previous_assignee_id TEXT,
  previous_assignee_name TEXT,
  new_assignee_id TEXT,
  new_assignee_name TEXT,
  assigned_by_id TEXT,
  assigned_by_name TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ticket_email_deliveries (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  recipients JSONB NOT NULL DEFAULT '[]'::JSONB,
  subject TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contact_access_logs (
  id TEXT PRIMARY KEY,
  viewer_user_id TEXT NOT NULL,
  viewer_name TEXT NOT NULL,
  viewer_role TEXT NOT NULL,
  target_student_id TEXT,
  target_student_email TEXT NOT NULL,
  ticket_id TEXT REFERENCES public.tickets(id) ON DELETE SET NULL,
  context TEXT NOT NULL,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_access_viewer ON public.contact_access_logs(viewer_user_id, accessed_at);

-- -----------------------------------------------------------------------------
-- 7. Email, Mailbox, Imports, Audit & Activity Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_campaign_logs (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  audience_summary TEXT NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Sent',
  delivery_mode TEXT,
  sample_recipients TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  attachments JSONB NOT NULL DEFAULT '[]'::JSONB,
  role_previews JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_dispatch_batches (
  id TEXT PRIMARY KEY,
  subject_template TEXT NOT NULL,
  body_template TEXT NOT NULL,
  audience_summary TEXT NOT NULL,
  total_recipients INTEGER NOT NULL,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  queued_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_dispatch_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES public.email_dispatch_batches(id) ON DELETE CASCADE,
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  rendered_subject TEXT NOT NULL,
  rendered_body TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mail_messages (
  id TEXT PRIMARY KEY,
  folder TEXT NOT NULL CHECK (folder IN ('inbox', 'sent', 'drafts', 'trash')),
  from_name TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_role TEXT NOT NULL,
  recipients JSONB NOT NULL DEFAULT '[]'::JSONB,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  starred BOOLEAN NOT NULL DEFAULT FALSE,
  category TEXT,
  project_code TEXT,
  in_reply_to_id TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mail_messages_folder ON public.mail_messages(folder);

CREATE TABLE IF NOT EXISTS public.import_mapping_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('bulk_email', 'certificates')),
  description TEXT,
  mappings JSONB NOT NULL DEFAULT '[]'::JSONB,
  custom_fields JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_by_id TEXT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bulk_mail_column_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  columns JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_by_id TEXT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.import_jobs (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  file_name TEXT NOT NULL,
  worksheet_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  valid_rows INTEGER NOT NULL,
  invalid_rows INTEGER NOT NULL,
  duplicate_rows INTEGER NOT NULL,
  created_by_id TEXT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.import_job_rows (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES public.import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('student', 'admin', 'principal_hod')),
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  project_id TEXT,
  project_code TEXT,
  project_title TEXT,
  department_code TEXT,
  previous_status TEXT,
  new_status TEXT,
  reason_or_note TEXT,
  affected_entity TEXT,
  recipients_notified INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);

CREATE TABLE IF NOT EXISTS public.activity_items (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  time_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  time_label TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  target_route TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.code_counters (
  prefix TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION public.allocate_next_code(p_prefix TEXT, p_pad INTEGER DEFAULT 6)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq INTEGER;
BEGIN
  INSERT INTO public.code_counters(prefix, last_seq)
  VALUES (p_prefix, 1)
  ON CONFLICT (prefix)
  DO UPDATE SET last_seq = public.code_counters.last_seq + 1
  RETURNING last_seq INTO v_seq;

  RETURN p_prefix || '-' || lpad(v_seq::TEXT, p_pad, '0');
END;
$$;
