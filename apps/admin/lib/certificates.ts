import 'server-only';

import {
  buildCertificatesZipBufferSupabaseAction,
  bulkGenerateCertificatesInSupabaseAction,
  createCertificateTemplateInSupabaseAction,
  deleteCertificateTemplateInSupabaseAction,
  getEligibleEventParticipantsSupabaseAction,
  getPublicCertificateVerificationSupabaseAction,
  listCertificateDeliveriesSupabaseAction,
  renderCertificatePdfByIdSupabaseAction,
  revokeCertificateByIdInSupabaseAction,
  sendCertificatesByIdsInSupabaseAction,
  updateCertificateTemplateInSupabaseAction,
} from '@/lib/actions/supabase-certificates';
import {
  listCertificatesFromSupabase,
  listCertificateTemplatesFromSupabase,
} from '@/lib/queries/certificates';
import { createSupabaseAdminClient } from '@/lib/supabase/server';
import type {
  CertificateCategory,
  CertificateDeliveryLog,
  CertificateDistributionStatus,
  CertificateRecord,
  CertificateTemplate,
  CertificateTemplateElement,
  EventRecord,
  ImportMappedRecord,
  PublicCertificateVerification,
  UserAccount,
} from '@/types/buildx';

export interface BulkGenerateCertificatesInput {
  eventId?: string;
  eventName?: string;
  eventDate?: string;
  templateId: string;
  category: CertificateCategory;
  customCategoryLabel?: string;
  source: 'event_registrations' | 'spreadsheet_import';
  registrationIds?: string[];
  importedRecords?: ImportMappedRecord[];
  regenerate?: boolean;
  sendEmailNow?: boolean;
  originBaseUrl?: string;
}

export async function listCertificateTemplates(): Promise<CertificateTemplate[]> {
  return listCertificateTemplatesFromSupabase();
}

export async function getCertificateTemplateById(
  id: string,
): Promise<CertificateTemplate | null> {
  const all = await listCertificateTemplatesFromSupabase();
  return all.find((t) => t.id === id) ?? null;
}

export async function createCertificateTemplate(
  input: {
    name: string;
    description: string;
    backgroundAssetId?: string;
    backgroundFileName?: string;
    backgroundMimeType?: string;
    backgroundPreviewUrl?: string;
    widthPt?: number;
    heightPt?: number;
    elements: CertificateTemplateElement[];
  },
  actor: UserAccount,
): Promise<CertificateTemplate> {
  return createCertificateTemplateInSupabaseAction(input, actor);
}

export async function updateCertificateTemplate(
  id: string,
  patch: Partial<{
    name: string;
    description: string;
    backgroundAssetId: string | null;
    backgroundFileName: string | null;
    backgroundMimeType: string | null;
    backgroundPreviewUrl: string | null;
    widthPt: number;
    heightPt: number;
    elements: CertificateTemplateElement[];
  }>,
  actor: UserAccount,
): Promise<CertificateTemplate | null> {
  return updateCertificateTemplateInSupabaseAction(id, patch, actor);
}

export async function deleteCertificateTemplate(
  id: string,
  actor: UserAccount,
): Promise<boolean> {
  return deleteCertificateTemplateInSupabaseAction(id, actor);
}

export async function getEligibleEventParticipants(
  eventId: string,
  actor: UserAccount,
  filters?: {
    department?: string;
    certificateCategory?: string;
    onlyMissingCertificate?: boolean;
  },
) {
  return getEligibleEventParticipantsSupabaseAction(eventId, actor, filters);
}

export async function listCertificatesForUser(
  user: UserAccount,
  eventId?: string,
): Promise<CertificateRecord[]> {
  return listCertificatesFromSupabase(user, eventId ? { eventId } : undefined);
}

export async function getCertificateById(id: string): Promise<CertificateRecord | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from('certificates').select('*').eq('id', id).maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    certificateCode: data.certificate_code,
    eventId: data.event_id ?? undefined,
    eventName: data.event_name,
    eventDate: data.event_date,
    templateId: data.template_id,
    templateName: data.template_name ?? undefined,
    category: data.category as CertificateCategory,
    customCategoryLabel: data.custom_category_label ?? undefined,
    registrationId: data.registration_id ?? undefined,
    recipientName: data.recipient_name,
    recipientEmail: data.recipient_email,
    rollNumber: data.roll_number,
    departmentCode: data.department_code,
    issuingOrganization: data.issuing_organization,
    issueDate: data.issue_date,
    validityStatus: data.validity_status as CertificateRecord['validityStatus'],
    revokedAt: data.revoked_at ?? undefined,
    revokedByName: data.revoked_by_name ?? undefined,
    revocationReason: data.revocation_reason ?? undefined,
    distributionStatus: data.distribution_status as CertificateDistributionStatus,
    pdfAttachmentId: data.pdf_attachment_id ?? undefined,
    verificationUrl: data.verification_url,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function listDeliveryLogsForCertificate(
  certificateId: string,
): Promise<CertificateDeliveryLog[]> {
  return listCertificateDeliveriesSupabaseAction(certificateId);
}

export async function getPublicCertificateVerification(
  code: string,
): Promise<PublicCertificateVerification | null> {
  return getPublicCertificateVerificationSupabaseAction(code);
}

export async function bulkGenerateCertificates(
  input: BulkGenerateCertificatesInput,
  actor: UserAccount,
) {
  return bulkGenerateCertificatesInSupabaseAction(input, actor);
}

export async function renderCertificatePdfById(certificateId: string) {
  return renderCertificatePdfByIdSupabaseAction(certificateId);
}

export async function buildCertificatesZipBuffer(
  certificateIds: string[],
  actor: UserAccount,
): Promise<{ zipBuffer: Buffer; fileCount: number }> {
  return buildCertificatesZipBufferSupabaseAction(certificateIds, actor);
}

export async function sendCertificatesByIds(
  certificateIds: string[],
  actor: UserAccount,
): Promise<{ updatedCount: number; deliveryNote: string }> {
  return sendCertificatesByIdsInSupabaseAction(certificateIds, actor);
}

export async function revokeCertificateById(
  certificateId: string,
  reason: string,
  actor: UserAccount,
): Promise<CertificateRecord> {
  return revokeCertificateByIdInSupabaseAction(certificateId, reason, actor);
}
