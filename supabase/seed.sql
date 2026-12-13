-- =============================================================================
-- BuildX-admin Controlled Development Seed Data (ONLY for local/dev testing!)
-- Never run automatically in production deployments.
-- =============================================================================

INSERT INTO public.departments (id, code, name, hod_name, hod_email, student_count, project_count, active)
VALUES
  ('dept-cse', 'CSE', 'Computer Science & Engineering', 'Dr. R. Kumar', 'hod.cse@buildx.edu', 120, 14, TRUE),
  ('dept-ece', 'ECE', 'Electronics & Communication Engineering', 'Dr. S. Rao', 'hod.ece@buildx.edu', 95, 9, TRUE),
  ('dept-eee', 'EEE', 'Electrical & Electronics Engineering', 'Dr. P. Lakshmi', 'hod.eee@buildx.edu', 80, 7, TRUE),
  ('dept-it', 'IT', 'Information Technology', 'Dr. K. Anitha', 'hod.it@buildx.edu', 85, 8, TRUE),
  ('dept-csm', 'CSM', 'CSE (Artificial Intelligence & Machine Learning)', 'Dr. V. Reddy', 'hod.csm@buildx.edu', 75, 6, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organizations (id, code, name, tagline, description, category, department_scope, faculty_advisor, contact_email, contact_phone, location, founded_year, status)
VALUES
  ('org-gdg', 'GDG', 'Google Developer Groups', 'Learn, build & ship together on campus', 'Campus chapter focused on Android, Cloud, Flutter, Web, and AI workshops.', 'Developer Community', 'All Engineering Branches', 'Dr. R. Kumar', 'gdg@buildx.edu', '+91 98450 21001', 'Innovation Hub, Block A', 2023, 'Active'),
  ('org-mlsc', 'MLSC', 'Microsoft Learn Student Club', 'Cloud, AI & modern software engineering', 'Technical club running TypeScript, Azure, and GitHub workshops.', 'Cloud & AI Community', 'CSE, IT & CSM', 'Dr. K. Anitha', 'mlsc@buildx.edu', '+91 98450 21002', 'Block B Auditorium', 2023, 'Active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_domains (id, organization_id, name, description, status, approval_status)
VALUES
  ('dom-org-gdg-1', 'org-gdg', 'AI & ML', 'Gemini API, TensorFlow, and applied machine learning labs.', 'Active', 'Approved'),
  ('dom-org-gdg-2', 'org-gdg', 'Web Development', 'Next.js and progressive web workshops.', 'Active', 'Approved'),
  ('dom-org-mlsc-1', 'org-mlsc', 'Cloud Computing', 'Microsoft Azure containers and CI/CD automation.', 'Active', 'Approved')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.email_templates (id, title, category, description, subject, body, created_by)
VALUES
  (
    'tpl-org-appoint',
    'Official Organization Appointment Letter',
    'Official Organization',
    'Appointment notice for organization Main Lead, Co-Lead, and Domain Leads.',
    'Official Appointment — {{leadership_role}} at {{organization}}',
    E'Dear {{name}},\n\nYou have been officially appointed as {{designation}} ({{leadership_role}}) for {{organization}}.\n\nRegards,\nBuildX Administration',
    'System'
  )
ON CONFLICT (id) DO NOTHING;
