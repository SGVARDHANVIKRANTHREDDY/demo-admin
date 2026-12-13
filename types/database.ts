export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type TableEntry<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      roles: TableEntry<
        {
          id: string;
          name: string;
          description: string;
          permissions: string[];
          updated_at: string;
        },
        {
          id: string;
          name: string;
          description: string;
          permissions?: string[];
          updated_at?: string;
        }
      >;
      platform_settings: TableEntry<
        {
          id: string;
          general: Json;
          notifications: Json;
          email: Json;
          appearance: Json;
          updated_at: string;
        },
        {
          id?: string;
          general?: Json;
          notifications?: Json;
          email?: Json;
          appearance?: Json;
          updated_at?: string;
        }
      >;
      departments: TableEntry<
        {
          id: string;
          code: string;
          name: string;
          hod_name: string;
          hod_email: string;
          student_count: number;
          project_count: number;
          active: boolean;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          code: string;
          name: string;
          hod_name?: string;
          hod_email?: string;
          student_count?: number;
          project_count?: number;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        }
      >;
      organizations: TableEntry<
        {
          id: string;
          code: string;
          name: string;
          tagline: string;
          description: string;
          category: string;
          department_scope: string;
          faculty_advisor: string;
          contact_email: string;
          contact_phone: string | null;
          location: string;
          founded_year: number;
          banner_url: string | null;
          banner_file_name: string | null;
          status: string;
          approval_status: string;
          created_by_id: string | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          code: string;
          name: string;
          tagline?: string;
          description?: string;
          category: string;
          department_scope?: string;
          faculty_advisor?: string;
          contact_email: string;
          contact_phone?: string | null;
          location?: string;
          founded_year?: number;
          banner_url?: string | null;
          banner_file_name?: string | null;
          status?: string;
          approval_status?: string;
          created_by_id?: string | null;
          created_by_name?: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      organization_domains: TableEntry<
        {
          id: string;
          organization_id: string;
          name: string;
          description: string;
          lead_member_id: string | null;
          lead_user_id: string | null;
          lead_name: string | null;
          lead_email: string | null;
          status: string;
          approval_status: string;
          submitted_by_id: string | null;
          submitted_by_name: string | null;
          reviewed_by_id: string | null;
          reviewed_by_name: string | null;
          rejection_reason: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          organization_id: string;
          name: string;
          description?: string;
          lead_member_id?: string | null;
          lead_user_id?: string | null;
          lead_name?: string | null;
          lead_email?: string | null;
          status?: string;
          approval_status?: string;
          submitted_by_id?: string | null;
          submitted_by_name?: string | null;
          reviewed_by_id?: string | null;
          reviewed_by_name?: string | null;
          rejection_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      profiles: TableEntry<
        {
          id: string;
          auth_user_id: string | null;
          name: string;
          email: string;
          email_lower: string;
          role: string;
          title: string | null;
          department_code: string | null;
          department_scopes: string[];
          organization_id: string | null;
          organization_name: string | null;
          domain_id: string | null;
          domain_name: string | null;
          student_id: string | null;
          phone: string | null;
          active: boolean;
          has_password: boolean;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          auth_user_id?: string | null;
          name: string;
          email: string;
          role: string;
          title?: string | null;
          department_code?: string | null;
          department_scopes?: string[];
          organization_id?: string | null;
          organization_name?: string | null;
          domain_id?: string | null;
          domain_name?: string | null;
          student_id?: string | null;
          phone?: string | null;
          active?: boolean;
          has_password?: boolean;
          created_at?: string;
          updated_at?: string;
        }
      >;
      students: TableEntry<
        {
          id: string;
          profile_id: string | null;
          name: string;
          email: string;
          email_lower: string;
          student_id: string;
          department_code: string;
          academic_year: number;
          status: string;
          joined_date: string;
          projects_count: number;
          phone: string | null;
          gpa: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          profile_id?: string | null;
          name: string;
          email: string;
          student_id: string;
          department_code: string;
          academic_year: number;
          status?: string;
          joined_date?: string;
          projects_count?: number;
          phone?: string | null;
          gpa?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      principals: TableEntry<
        {
          id: string;
          profile_id: string | null;
          name: string;
          email: string;
          institution: string;
          phone: string | null;
          active: boolean;
          joined_date: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          profile_id?: string | null;
          name: string;
          email: string;
          institution: string;
          phone?: string | null;
          active?: boolean;
          joined_date?: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      projects: TableEntry<
        {
          id: string;
          code: string;
          title: string;
          student_name: string;
          student_email: string;
          student_id: string | null;
          department_code: string;
          category: string;
          submitted_date: string;
          status: string;
          supervisor: string;
          team_members: Json;
          verified_by: string | null;
          verified_by_role: string | null;
          verified_at: string | null;
          verification_note: string | null;
          assigned_to: string | null;
          assigned_to_role: string | null;
          assigned_to_email: string | null;
          assigned_by: string | null;
          assigned_at: string | null;
          abstract: string;
          documents: Json;
          comments: Json;
          history: Json;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          code: string;
          title: string;
          student_name: string;
          student_email: string;
          student_id?: string | null;
          department_code: string;
          category: string;
          submitted_date: string;
          status: string;
          supervisor?: string;
          team_members?: Json;
          verified_by?: string | null;
          verified_by_role?: string | null;
          verified_at?: string | null;
          verification_note?: string | null;
          assigned_to?: string | null;
          assigned_to_role?: string | null;
          assigned_to_email?: string | null;
          assigned_by?: string | null;
          assigned_at?: string | null;
          abstract?: string;
          documents?: Json;
          comments?: Json;
          history?: Json;
          created_at?: string;
          updated_at?: string;
        }
      >;
      organization_members: TableEntry<
        {
          id: string;
          organization_id: string;
          profile_id: string | null;
          name: string;
          email: string;
          phone: string | null;
          hierarchy_tier: string;
          leadership_role: string;
          role_title: string;
          designation: string | null;
          domain_id: string | null;
          domain_name: string | null;
          linkedin_url: string | null;
          student_id: string | null;
          department_code: string;
          academic_year: number | null;
          bio: string | null;
          joined_date: string;
          status: string;
          approval_status: string;
          account_status: string;
          invitation_sent_at: string | null;
          submitted_by_id: string | null;
          submitted_by_name: string | null;
          reviewed_by_name: string | null;
          rejection_reason: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          organization_id: string;
          profile_id?: string | null;
          name: string;
          email: string;
          phone?: string | null;
          hierarchy_tier: string;
          leadership_role?: string;
          role_title: string;
          designation?: string | null;
          domain_id?: string | null;
          domain_name?: string | null;
          linkedin_url?: string | null;
          student_id?: string | null;
          department_code: string;
          academic_year?: number | null;
          bio?: string | null;
          joined_date: string;
          status?: string;
          approval_status?: string;
          account_status?: string;
          invitation_sent_at?: string | null;
          submitted_by_id?: string | null;
          submitted_by_name?: string | null;
          reviewed_by_name?: string | null;
          rejection_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      organization_submissions: TableEntry<
        {
          id: string;
          organization_id: string;
          submission_type: string;
          target_entity_id: string | null;
          title: string;
          summary: string;
          previous_payload: Json | null;
          proposed_payload: Json;
          status: string;
          submitted_by_id: string | null;
          submitted_by_name: string;
          submitted_at: string;
          reviewed_by_id: string | null;
          reviewed_by_name: string | null;
          rejection_reason: string | null;
          reviewed_at: string | null;
        },
        {
          id: string;
          organization_id: string;
          submission_type: string;
          target_entity_id?: string | null;
          title: string;
          summary: string;
          previous_payload?: Json | null;
          proposed_payload: Json;
          status?: string;
          submitted_by_id?: string | null;
          submitted_by_name: string;
          submitted_at: string;
          reviewed_by_id?: string | null;
          reviewed_by_name?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
        }
      >;
      organization_invitations: TableEntry<
        {
          id: string;
          organization_id: string;
          member_id: string | null;
          profile_id: string | null;
          name: string;
          email: string;
          leadership_role: string;
          domain_id: string | null;
          domain_name: string | null;
          token_hash: string;
          status: string;
          expires_at: string;
          invited_by_name: string;
          created_at: string;
          accepted_at: string | null;
        },
        {
          id: string;
          organization_id: string;
          member_id?: string | null;
          profile_id?: string | null;
          name: string;
          email: string;
          leadership_role: string;
          domain_id?: string | null;
          domain_name?: string | null;
          token_hash: string;
          status?: string;
          expires_at: string;
          invited_by_name: string;
          created_at?: string;
          accepted_at?: string | null;
        }
      >;
      organization_activities: TableEntry<
        {
          id: string;
          organization_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          summary: string;
          created_at: string;
        },
        {
          id: string;
          organization_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          summary: string;
          created_at?: string;
        }
      >;
      certificate_templates: TableEntry<
        {
          id: string;
          name: string;
          description: string;
          background_asset_id: string | null;
          background_file_name: string | null;
          background_mime_type: string | null;
          background_preview_url: string | null;
          width_pt: number;
          height_pt: number;
          elements: Json;
          created_by_id: string | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          name: string;
          description?: string;
          background_asset_id?: string | null;
          background_file_name?: string | null;
          background_mime_type?: string | null;
          background_preview_url?: string | null;
          width_pt?: number;
          height_pt?: number;
          elements?: Json;
          created_by_id?: string | null;
          created_by_name: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      events: TableEntry<
        {
          id: string;
          event_code: string;
          name: string;
          description: string;
          category: string;
          event_type: string;
          status: string;
          department_code: string | null;
          eligible_departments: string[];
          organization_id: string | null;
          association_name: string | null;
          eligible_branches: string[];
          eligibility_mode: string;
          eligibility_notes: string | null;
          poster_url: string | null;
          poster_file_name: string | null;
          event_date: string;
          start_time: string;
          end_time: string;
          venue: string;
          registration_open_date: string;
          registration_close_date: string;
          max_capacity: number;
          require_approval: boolean;
          organizer_name: string;
          organizer_email: string;
          primary_organizer_user_id: string | null;
          primary_organizer_member_id: string | null;
          primary_organizer_type: string | null;
          contact_info: string;
          instructions: string | null;
          assigned_admin_ids: string[];
          assigned_admin_names: string[];
          certificate_eligibility_rule: string;
          default_certificate_template_id: string | null;
          custom_fields: Json;
          reminder_config: Json;
          published_at: string | null;
          cancelled_reason: string | null;
          created_by_id: string | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          event_code: string;
          name: string;
          description?: string;
          category: string;
          event_type: string;
          status: string;
          department_code?: string | null;
          eligible_departments?: string[];
          organization_id?: string | null;
          association_name?: string | null;
          eligible_branches?: string[];
          eligibility_mode?: string;
          eligibility_notes?: string | null;
          poster_url?: string | null;
          poster_file_name?: string | null;
          event_date: string;
          start_time: string;
          end_time: string;
          venue: string;
          registration_open_date: string;
          registration_close_date: string;
          max_capacity?: number;
          require_approval?: boolean;
          organizer_name: string;
          organizer_email: string;
          primary_organizer_user_id?: string | null;
          primary_organizer_member_id?: string | null;
          primary_organizer_type?: string | null;
          contact_info: string;
          instructions?: string | null;
          assigned_admin_ids?: string[];
          assigned_admin_names?: string[];
          certificate_eligibility_rule?: string;
          default_certificate_template_id?: string | null;
          custom_fields?: Json;
          reminder_config?: Json;
          published_at?: string | null;
          cancelled_reason?: string | null;
          created_by_id?: string | null;
          created_by_name: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      event_coordinators: TableEntry<
        {
          id: string;
          event_id: string;
          user_id: string | null;
          member_id: string | null;
          name: string;
          email: string;
          role_label: string;
          organizer_type: string;
          permissions: string[];
          created_at: string;
        },
        {
          id: string;
          event_id: string;
          user_id?: string | null;
          member_id?: string | null;
          name: string;
          email: string;
          role_label: string;
          organizer_type: string;
          permissions?: string[];
          created_at?: string;
        }
      >;
      event_registrations: TableEntry<
        {
          id: string;
          event_id: string;
          registration_ref: string;
          student_id: string | null;
          profile_id: string | null;
          student_roll_number: string;
          student_name: string;
          student_email: string;
          student_email_lower: string;
          department_code: string;
          academic_year: number;
          phone: string | null;
          status: string;
          attendance_status: string;
          attendance_marked_at: string | null;
          attendance_marked_by_name: string | null;
          qr_check_in_token: string;
          certificate_category: string | null;
          custom_answers: Json;
          registered_at: string;
          updated_at: string;
        },
        {
          id: string;
          event_id: string;
          registration_ref: string;
          student_id?: string | null;
          profile_id?: string | null;
          student_roll_number: string;
          student_name: string;
          student_email: string;
          department_code: string;
          academic_year?: number;
          phone?: string | null;
          status?: string;
          attendance_status?: string;
          attendance_marked_at?: string | null;
          attendance_marked_by_name?: string | null;
          qr_check_in_token: string;
          certificate_category?: string | null;
          custom_answers?: Json;
          registered_at?: string;
          updated_at?: string;
        }
      >;
      event_tasks: TableEntry<
        {
          id: string;
          event_id: string;
          title: string;
          description: string;
          assigned_admin_id: string | null;
          assigned_admin_name: string | null;
          assigned_admin_email: string | null;
          priority: string;
          start_date: string;
          due_date: string;
          status: string;
          completion_notes: string | null;
          created_by_id: string | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          event_id: string;
          title: string;
          description?: string;
          assigned_admin_id?: string | null;
          assigned_admin_name?: string | null;
          assigned_admin_email?: string | null;
          priority: string;
          start_date: string;
          due_date: string;
          status: string;
          completion_notes?: string | null;
          created_by_id?: string | null;
          created_by_name: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      event_task_activities: TableEntry<
        {
          id: string;
          task_id: string;
          event_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          previous_value: string | null;
          new_value: string | null;
          note: string | null;
          created_at: string;
        },
        {
          id: string;
          task_id: string;
          event_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          previous_value?: string | null;
          new_value?: string | null;
          note?: string | null;
          created_at?: string;
        }
      >;
      event_activities: TableEntry<
        {
          id: string;
          event_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          summary: string;
          created_at: string;
        },
        {
          id: string;
          event_id: string;
          actor_name: string;
          actor_role: string;
          action: string;
          summary: string;
          created_at?: string;
        }
      >;
      certificates: TableEntry<
        {
          id: string;
          certificate_code: string;
          event_id: string | null;
          event_name: string;
          event_date: string;
          template_id: string;
          template_name: string | null;
          category: string;
          custom_category_label: string | null;
          registration_id: string | null;
          recipient_name: string;
          recipient_email: string;
          recipient_email_lower: string;
          roll_number: string;
          department_code: string;
          issuing_organization: string;
          issue_date: string;
          validity_status: string;
          revoked_at: string | null;
          revoked_by_name: string | null;
          revocation_reason: string | null;
          distribution_status: string;
          pdf_attachment_id: string | null;
          verification_url: string;
          custom_fields: Json;
          template_snapshot: Json | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          certificate_code: string;
          event_id?: string | null;
          event_name: string;
          event_date: string;
          template_id: string;
          template_name?: string | null;
          category: string;
          custom_category_label?: string | null;
          registration_id?: string | null;
          recipient_name: string;
          recipient_email: string;
          roll_number: string;
          department_code: string;
          issuing_organization: string;
          issue_date: string;
          validity_status?: string;
          revoked_at?: string | null;
          revoked_by_name?: string | null;
          revocation_reason?: string | null;
          distribution_status: string;
          pdf_attachment_id?: string | null;
          verification_url: string;
          custom_fields?: Json;
          template_snapshot?: Json | null;
          created_by_name: string;
          created_at?: string;
          updated_at?: string;
        }
      >;
      certificate_delivery_logs: TableEntry<{
        id: string;
        certificate_id: string;
        certificate_code: string;
        recipient_email: string;
        delivery_mode: string;
        status: string;
        message: string;
        attempt_count: number;
        created_at: string;
        last_attempt_at: string;
      }>;
      tickets: TableEntry<
        {
          id: string;
          ticket_number: string;
          title: string;
          description: string;
          category: string;
          ticket_type: string;
          source: string;
          status: string;
          priority: string;
          requester_id: string | null;
          requester_name: string;
          requester_email: string;
          requester_role: string;
          student_id: string | null;
          department_code: string | null;
          contact_info: string | null;
          project_id: string | null;
          project_code: string | null;
          project_title: string | null;
          project_revision_count: number;
          team_details: Json | null;
          assigned_admin_id: string | null;
          assigned_admin_name: string | null;
          assigned_admin_email: string | null;
          assigned_by_id: string | null;
          assigned_by_name: string | null;
          assigned_at: string | null;
          department_scope: string | null;
          due_at: string | null;
          sla_label: string | null;
          resolution_type: string | null;
          resolution_reason: string | null;
          resolved_by_id: string | null;
          resolved_by_name: string | null;
          resolved_at: string | null;
          closed_by_id: string | null;
          closed_by_name: string | null;
          closed_at: string | null;
          reopening_reason: string | null;
          reopened_by_id: string | null;
          reopened_by_name: string | null;
          reopened_at: string | null;
          escalated: boolean;
          escalated_at: string | null;
          created_by_id: string | null;
          created_by_name: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          ticket_number: string;
          title: string;
          description: string;
          category: string;
          ticket_type: string;
          source: string;
          status: string;
          priority: string;
          requester_id?: string | null;
          requester_name: string;
          requester_email: string;
          requester_role: string;
          student_id?: string | null;
          department_code?: string | null;
          contact_info?: string | null;
          project_id?: string | null;
          project_code?: string | null;
          project_title?: string | null;
          project_revision_count?: number;
          team_details?: Json | null;
          assigned_admin_id?: string | null;
          assigned_admin_name?: string | null;
          assigned_admin_email?: string | null;
          assigned_by_id?: string | null;
          assigned_by_name?: string | null;
          assigned_at?: string | null;
          department_scope?: string | null;
          due_at?: string | null;
          sla_label?: string | null;
          resolution_type?: string | null;
          resolution_reason?: string | null;
          resolved_by_id?: string | null;
          resolved_by_name?: string | null;
          resolved_at?: string | null;
          closed_by_id?: string | null;
          closed_by_name?: string | null;
          closed_at?: string | null;
          reopening_reason?: string | null;
          reopened_by_id?: string | null;
          reopened_by_name?: string | null;
          reopened_at?: string | null;
          escalated?: boolean;
          escalated_at?: string | null;
          created_by_id?: string | null;
          created_by_name?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      ticket_messages: TableEntry<{
        id: string;
        ticket_id: string;
        author_id: string | null;
        author_name: string;
        author_role: string;
        visibility: string;
        message_type: string;
        body: string;
        created_at: string;
      }>;
      ticket_attachments: TableEntry<{
        id: string;
        ticket_id: string;
        message_id: string | null;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        uploaded_by_id: string | null;
        uploaded_by_name: string;
        uploaded_by_role: string;
        visibility: string;
        created_at: string;
      }>;
      ticket_activities: TableEntry<{
        id: string;
        ticket_id: string;
        actor_id: string | null;
        actor_name: string;
        actor_role: string;
        action: string;
        previous_value: string | null;
        new_value: string | null;
        reason_or_note: string | null;
        created_at: string;
      }>;
      ticket_assignment_history: TableEntry<{
        id: string;
        ticket_id: string;
        previous_assignee_id: string | null;
        previous_assignee_name: string | null;
        new_assignee_id: string | null;
        new_assignee_name: string | null;
        assigned_by_id: string | null;
        assigned_by_name: string;
        note: string | null;
        created_at: string;
      }>;
      ticket_email_deliveries: TableEntry<{
        id: string;
        ticket_id: string;
        event_type: string;
        recipients: Json;
        subject: string;
        delivery_mode: string;
        status: string;
        error_message: string | null;
        retry_count: number;
        created_at: string;
        last_attempt_at: string;
      }>;
      contact_access_logs: TableEntry<{
        id: string;
        viewer_user_id: string;
        viewer_name: string;
        viewer_role: string;
        target_student_id: string | null;
        target_student_email: string;
        ticket_id: string | null;
        context: string;
        accessed_at: string;
      }>;
      email_templates: TableEntry<{
        id: string;
        title: string;
        category: string;
        description: string;
        subject: string;
        body: string;
        created_by: string;
        created_at: string;
        updated_at: string;
      }>;
      email_campaign_logs: TableEntry<{
        id: string;
        subject: string;
        audience_summary: string;
        recipient_count: number;
        sent_at: string;
        sender_email: string;
        status: string;
        delivery_mode: string | null;
        sample_recipients: string[];
        attachments: Json;
        role_previews: Json | null;
        created_at: string;
      }>;
      email_dispatch_batches: TableEntry<{
        id: string;
        subject_template: string;
        body_template: string;
        audience_summary: string;
        total_recipients: number;
        sent_count: number;
        failed_count: number;
        queued_count: number;
        status: string;
        delivery_mode: string;
        created_by_name: string;
        created_at: string;
        updated_at: string;
      }>;
      email_dispatch_items: TableEntry<{
        id: string;
        batch_id: string;
        recipient_name: string;
        recipient_email: string;
        rendered_subject: string;
        rendered_body: string;
        status: string;
        error_message: string | null;
        retry_count: number;
        last_attempt_at: string;
      }>;
      mail_messages: TableEntry<{
        id: string;
        folder: string;
        original_folder: string | null;
        from_name: string;
        from_email: string;
        from_role: string;
        recipients: Json;
        subject: string;
        snippet: string;
        body: string;
        sent_at: string;
        read: boolean;
        starred: boolean;
        category: string | null;
        project_code: string | null;
        in_reply_to_id: string | null;
        recipient_count: number | null;
        delivery_mode: string | null;
        attachments: Json;
        created_at: string;
      }>;
      import_mapping_presets: TableEntry<{
        id: string;
        name: string;
        scope: string;
        description: string | null;
        mappings: Json;
        custom_fields: Json;
        created_by_id: string | null;
        created_by_name: string;
        created_at: string;
        updated_at: string;
      }>;
      bulk_mail_column_templates: TableEntry<{
        id: string;
        name: string;
        description: string | null;
        columns: Json;
        created_by_id: string | null;
        created_by_name: string;
        created_at: string;
        updated_at: string;
      }>;
      import_jobs: TableEntry<{
        id: string;
        scope: string;
        file_name: string;
        worksheet_name: string;
        total_rows: number;
        valid_rows: number;
        invalid_rows: number;
        duplicate_rows: number;
        created_by_id: string | null;
        created_by_name: string;
        created_at: string;
      }>;
      import_job_rows: TableEntry<{
        id: string;
        job_id: string;
        row_number: number;
        status: string;
        error_message: string | null;
        payload: Json;
      }>;
      audit_logs: TableEntry<{
        id: string;
        timestamp: string;
        scope: string;
        actor: string;
        actor_role: string;
        action: string;
        summary: string;
        project_id: string | null;
        project_code: string | null;
        project_title: string | null;
        department_code: string | null;
        previous_status: string | null;
        new_status: string | null;
        reason_or_note: string | null;
        affected_entity: string | null;
        recipients_notified: number | null;
        created_at: string;
      }>;
      activity_items: TableEntry<{
        id: string;
        actor: string;
        action: string;
        target: string;
        time_label: string;
        created_at: string;
      }>;
      notifications: TableEntry<{
        id: string;
        title: string;
        description: string;
        time_label: string;
        read: boolean;
        target_route: string;
        created_at: string;
      }>;
      code_counters: TableEntry<{
        prefix: string;
        last_seq: number;
      }>;
      stored_files: TableEntry<
        {
          id: string;
          bucket: string;
          object_path: string;
          asset_kind: string;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          sha256: string;
          visibility: string;
          entity_id: string | null;
          uploaded_by_id: string | null;
          created_at: string;
        },
        {
          id: string;
          bucket: string;
          object_path: string;
          asset_kind: string;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          sha256: string;
          visibility?: string;
          entity_id?: string | null;
          uploaded_by_id?: string | null;
          created_at?: string;
        }
      >;
    };
    Views: {
      students_safe: {
        Row: {
          id: string;
          profile_id: string | null;
          name: string;
          email: string;
          student_id: string;
          department_code: string;
          academic_year: number;
          status: string;
          joined_date: string;
          projects_count: number;
          phone: string | null;
          gpa: string | null;
          created_at: string;
          updated_at: string;
        };
        Relationships: [];
      };
      principals_safe: {
        Row: {
          id: string;
          profile_id: string | null;
          name: string;
          email: string;
          institution: string;
          phone: string | null;
          active: boolean;
          joined_date: string;
          created_at: string;
          updated_at: string;
        };
        Relationships: [];
      };
      organizations_safe: {
        Row: {
          id: string;
          code: string;
          name: string;
          tagline: string;
          description: string;
          category: string;
          department_scope: string;
          faculty_advisor: string;
          contact_email: string;
          contact_phone: string | null;
          location: string;
          founded_year: number;
          banner_url: string | null;
          banner_file_name: string | null;
          status: string;
          approval_status: string;
          created_by_id: string | null;
          created_by_name: string;
          created_at: string;
          updated_at: string;
        };
        Relationships: [];
      };
      organization_members_safe: {
        Row: {
          id: string;
          organization_id: string;
          profile_id: string | null;
          name: string;
          email: string;
          phone: string | null;
          hierarchy_tier: string;
          leadership_role: string;
          role_title: string;
          designation: string | null;
          domain_id: string | null;
          domain_name: string | null;
          linkedin_url: string | null;
          student_id: string | null;
          department_code: string;
          academic_year: number | null;
          bio: string | null;
          joined_date: string;
          status: string;
          approval_status: string;
          account_status: string;
          invitation_sent_at: string | null;
          submitted_by_id: string | null;
          submitted_by_name: string | null;
          reviewed_by_name: string | null;
          rejection_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Relationships: [];
      };
      event_registrations_safe: {
        Row: {
          id: string;
          event_id: string;
          registration_ref: string;
          student_id: string | null;
          profile_id: string | null;
          student_roll_number: string;
          student_name: string;
          student_email: string;
          department_code: string;
          academic_year: number;
          phone: string | null;
          status: string;
          attendance_status: string;
          attendance_marked_at: string | null;
          attendance_marked_by_name: string | null;
          qr_check_in_token: string;
          certificate_category: string | null;
          custom_answers: Json;
          registered_at: string;
          updated_at: string;
        };
        Relationships: [];
      };
    };
    Functions: {
      allocate_next_code: {
        Args: { p_prefix: string; p_pad?: number };
        Returns: string;
      };
      get_authorized_ticket_contact: {
        Args: { p_ticket_id: string };
        Returns: string | null;
      };
      bx_current_role: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      bx_is_super_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      bx_is_staff_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
