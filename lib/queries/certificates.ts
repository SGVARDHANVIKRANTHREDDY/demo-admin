import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  CertificateCategory,
  CertificateDeliveryLog,
  CertificateDistributionStatus,
  CertificateRecord,
  CertificateTemplate,
  CertificateTemplateElement,
  UserAccount,
} from '@/types/buildx';

export async function listCertificateTemplatesFromSupabase(): Promise<CertificateTemplate[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('certificate_templates')
    .select('*')
    .order('updated_at', { ascending: false });

  return (data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    backgroundAssetId: t.background_asset_id ?? undefined,
    backgroundFileName: t.background_file_name ?? undefined,
    backgroundMimeType: t.background_mime_type ?? undefined,
    backgroundPreviewUrl: t.background_preview_url ?? undefined,
    widthPt: t.width_pt,
    heightPt: t.height_pt,
    elements: Array.isArray(t.elements)
      ? (t.elements as unknown as CertificateTemplateElement[])
      : [],
    createdById: t.created_by_id ?? undefined,
    createdByName: t.created_by_name,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  }));
}

export async function listCertificatesFromSupabase(
  user: UserAccount,
  filters?: { eventId?: string; status?: string },
): Promise<CertificateRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from('certificates')
    .select('*')
    .order('created_at', { ascending: false });

  if (filters?.eventId) {
    query = query.eq('event_id', filters.eventId);
  }
  if (filters?.status) {
    query = query.eq('validity_status', filters.status);
  }
  if (user.role === 'student') {
    query = query.eq('recipient_email_lower', user.email.trim().toLowerCase());
  }

  const { data } = await query;
  return (data ?? []).map((c) => ({
    id: c.id,
    certificateCode: c.certificate_code,
    eventId: c.event_id ?? undefined,
    eventName: c.event_name,
    eventDate: c.event_date,
    templateId: c.template_id,
    templateName: c.template_name ?? undefined,
    category: c.category as CertificateCategory,
    customCategoryLabel: c.custom_category_label ?? undefined,
    registrationId: c.registration_id ?? undefined,
    recipientName: c.recipient_name,
    recipientEmail: c.recipient_email,
    rollNumber: c.roll_number,
    departmentCode: c.department_code,
    issuingOrganization: c.issuing_organization,
    issueDate: c.issue_date,
    validityStatus: c.validity_status as CertificateRecord['validityStatus'],
    revokedAt: c.revoked_at ?? undefined,
    revokedByName: c.revoked_by_name ?? undefined,
    revocationReason: c.revocation_reason ?? undefined,
    distributionStatus: c.distribution_status as CertificateDistributionStatus,
    pdfAttachmentId: c.pdf_attachment_id ?? undefined,
    verificationUrl: c.verification_url,
    customFields: (c.custom_fields as Record<string, string>) ?? {},
    createdByName: c.created_by_name,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  }));
}

export async function listCertificateDeliveriesFromSupabase(
  certificateId: string,
): Promise<CertificateDeliveryLog[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('certificate_delivery_logs')
    .select('*')
    .eq('certificate_id', certificateId)
    .order('created_at', { ascending: false });

  return (data ?? []).map((d) => ({
    id: d.id,
    certificateId: d.certificate_id,
    certificateCode: d.certificate_code,
    recipientEmail: d.recipient_email,
    deliveryMode: d.delivery_mode as CertificateDeliveryLog['deliveryMode'],
    status: d.status as CertificateDeliveryLog['status'],
    message: d.message,
    attemptCount: d.attempt_count,
    createdAt: d.created_at,
    lastAttemptAt: d.last_attempt_at,
  }));
}
