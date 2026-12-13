-- =============================================================================
-- BuildX-admin Legitimate System Configuration Defaults (NO demo business records)
-- Safe for both production and local initializations.
-- =============================================================================

INSERT INTO public.roles (id, name, description, permissions) VALUES
  (
    'super_admin',
    'Super Admin',
    'Full institutional control over students, departments, principals, tickets, events, organizations, certificates, email, settings, and security.',
    ARRAY[
      'students:read','students:write','departments:read','departments:write','principals:read','principals:write',
      'projects:review','projects:approve','projects:publish','reports:read','audit:read','email:send','settings:write','roles:manage',
      'tickets:read_all','tickets:read_assigned','tickets:read_department','tickets:create','tickets:assign','tickets:reply',
      'tickets:internal_note','tickets:resolve','tickets:close','tickets:reopen','tickets:manage','tickets:review_project',
      'events:read','events:create','events:manage','events:publish','events:attendance','events:tasks',
      'certificates:manage','certificates:issue','certificates:revoke','imports:manage',
      'organizations:read','organizations:manage','organizations:approve','organizations:domains','organizations:email',
      'contacts:read_all','contacts:read_support_assigned'
    ]::TEXT[]
  ),
  (
    'admin',
    'Admin',
    'Operational administrator managing assigned student support tickets, project verifications, events, and communications.',
    ARRAY[
      'students:read','students:write','departments:read','projects:review','projects:approve','reports:read','audit:read','email:send',
      'tickets:read_assigned','tickets:reply','tickets:internal_note','tickets:resolve','tickets:close','tickets:review_project',
      'events:read','events:manage','events:attendance','certificates:manage','certificates:issue','imports:manage',
      'organizations:read','organizations:manage','contacts:read_support_assigned'
    ]::TEXT[]
  ),
  (
    'principal',
    'Principal',
    'Institution-level academic oversight, verified project auditing, and analytics visibility.',
    ARRAY['students:read','projects:review','projects:approve','reports:read','audit:read','tickets:read_department','tickets:review_project','events:read','organizations:read']::TEXT[]
  ),
  (
    'hod',
    'HOD',
    'Department-scoped project review, feedback, revision workflow, and ticket oversight.',
    ARRAY['students:read','projects:review','projects:approve','reports:read','tickets:read_department','tickets:reply','tickets:review_project','events:read','organizations:read']::TEXT[]
  ),
  (
    'organization_lead',
    'Organization Lead',
    'Scoped campus organization leadership managing own organization domains, executive roster proposals, and events.',
    ARRAY['organizations:read','organizations:domains','events:read','events:create','events:manage','events:attendance','certificates:issue']::TEXT[]
  ),
  (
    'domain_lead',
    'Domain Lead',
    'Domain-level coordinator scoped to own organization domains and assigned event tasks.',
    ARRAY['organizations:read','events:read']::TEXT[]
  ),
  (
    'student',
    'Student',
    'Student self-service portal access for support tickets, project submissions, event registration, and certificates.',
    ARRAY['tickets:create','events:read']::TEXT[]
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  permissions = EXCLUDED.permissions;

INSERT INTO public.platform_settings (id, general, notifications, email, appearance)
VALUES (
  'default',
  '{"platformName":"BuildX","supportEmail":"support@buildx.edu","academicYear":"2026-27","timezone":"Asia/Kolkata","institutionAddress":"SVCE Campus"}'::JSONB,
  '{"newSubmissions":true,"projectDecisions":true,"dailyDigest":false,"emailAlerts":true}'::JSONB,
  '{"senderName":"BuildX Administration","senderEmail":"noreply@buildx.edu","smtpHost":"smtp.buildx.edu","port":587}'::JSONB,
  '{"theme":"light"}'::JSONB
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.bulk_mail_column_templates (id, name, description, columns, created_by_id, created_by_name)
VALUES
  (
    'bmct-org-exec',
    'Organization Executive Appointment Format',
    'Standard schema for executive member onboarding and appointment emails.',
    '[{"key":"name","label":"Participant Name","required":true,"order":0},{"key":"email","label":"Email Address","required":true,"order":1},{"key":"roll_number","label":"Roll Number","required":false,"order":2},{"key":"organization","label":"Organization Name","required":false,"isCustom":true,"order":3},{"key":"domain","label":"Domain","required":false,"isCustom":true,"order":4},{"key":"designation","label":"Designation","required":false,"isCustom":true,"order":5}]'::JSONB,
    NULL,
    'System Default'
  ),
  (
    'bmct-event-outreach',
    'Event Participant Outreach Format',
    'Configured template for workshop, technical event, and hackathon communications.',
    '[{"key":"name","label":"Participant Name","required":true,"order":0},{"key":"email","label":"Email Address","required":true,"order":1},{"key":"roll_number","label":"Roll Number","required":false,"order":2},{"key":"department","label":"Department","required":false,"order":3},{"key":"organization","label":"Organization Name","required":false,"isCustom":true,"order":4},{"key":"event_name","label":"Event Name","required":false,"isCustom":true,"order":5}]'::JSONB,
    NULL,
    'System Default'
  )
ON CONFLICT (id) DO NOTHING;
