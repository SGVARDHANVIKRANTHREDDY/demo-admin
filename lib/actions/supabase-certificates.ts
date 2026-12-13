import 'server-only';

import crypto from 'node:crypto';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import { generateCertificatePdfBuffer, type CertificateRenderValues } from '@/lib/pdf-certificate';
import {
  canGenerateCertificatesForEvent,
  canManageCertificateTemplates,
} from '@/lib/permissions';
import {
  listCertificateDeliveriesFromSupabase,
  listCertificatesFromSupabase,
  listCertificateTemplatesFromSupabase,
} from '@/lib/queries/certificates';
import { listEventRegistrationsFromSupabase } from '@/lib/queries/events';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { getEventByIdSupabaseAction } from '@/lib/actions/supabase-events';
import { appendBuildXNotificationAndAuditInSupabaseAction } from '@/lib/actions/supabase-state';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import { SUPABASE_PRIVATE_BUCKET, uploadObjectToSupabaseStorage } from '@/lib/supabase/storage';
import { buildZipArchive } from '@/lib/zip-builder';
import type {
  CertificateCategory,
  CertificateDeliveryLog,
  CertificateDistributionStatus,
  CertificateRecord,
  CertificateTemplate,
  CertificateTemplateElement,
  EventRecord,
  EventRegistration,
  ImportMappedRecord,
  PublicCertificateVerification,
  UserAccount,
} from '@/types/buildx';
import type { Database, Json } from '@/types/database';

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

function buildCertRenderVars(cert: CertificateRecord): CertificateRenderValues {
  const effectiveCategory =
    cert.category === 'Custom Certificate' && cert.customCategoryLabel
      ? cert.customCategoryLabel
      : cert.category;

  return {
    ...(cert.customFields ?? {}),
    organization_name: cert.customFields?.organization_name ?? cert.issuingOrganization,
    issue_date: cert.customFields?.issue_date ?? cert.issueDate,
    student_name: cert.recipientName,
    roll_number: cert.rollNumber,
    email: cert.recipientEmail,
    department: cert.departmentCode,
    event_name: cert.eventName,
    event_date: cert.eventDate,
    certificate_type: effectiveCategory,
    certificate_id: cert.certificateCode,
    verification_url: cert.verificationUrl,
  };
}

export async function createCertificateTemplateInSupabaseAction(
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
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied to create certificate templates.');
  }
  const supabase = await createSupabaseServerClient();
  const id = makeUid('tpl');
  const { data, error } = await supabase
    .from('certificate_templates')
    .insert({
      id,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      background_asset_id: input.backgroundAssetId ?? null,
      background_file_name: input.backgroundFileName ?? null,
      background_mime_type: input.backgroundMimeType ?? null,
      background_preview_url: input.backgroundPreviewUrl ?? null,
      width_pt: input.widthPt ?? 842,
      height_pt: input.heightPt ?? 595,
      elements: input.elements as unknown as Json,
      created_by_id: actor.id,
      created_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed to create template.');

  return {
    id: data.id,
    name: data.name,
    description: data.description,
    backgroundAssetId: data.background_asset_id ?? undefined,
    backgroundFileName: data.background_file_name ?? undefined,
    backgroundMimeType: data.background_mime_type ?? undefined,
    backgroundPreviewUrl: data.background_preview_url ?? undefined,
    widthPt: data.width_pt,
    heightPt: data.height_pt,
    elements: (data.elements as unknown as CertificateTemplateElement[]) ?? [],
    createdById: data.created_by_id ?? undefined,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function updateCertificateTemplateInSupabaseAction(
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
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied.');
  }
  const supabase = await createSupabaseServerClient();
  const updatePayload: Database['public']['Tables']['certificate_templates']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) updatePayload.name = patch.name.trim();
  if (patch.description !== undefined) updatePayload.description = patch.description.trim();
  if (patch.backgroundAssetId !== undefined) updatePayload.background_asset_id = patch.backgroundAssetId;
  if (patch.backgroundFileName !== undefined) updatePayload.background_file_name = patch.backgroundFileName;
  if (patch.backgroundMimeType !== undefined) updatePayload.background_mime_type = patch.backgroundMimeType;
  if (patch.backgroundPreviewUrl !== undefined) updatePayload.background_preview_url = patch.backgroundPreviewUrl;
  if (patch.widthPt !== undefined) updatePayload.width_pt = patch.widthPt;
  if (patch.heightPt !== undefined) updatePayload.height_pt = patch.heightPt;
  if (patch.elements !== undefined) updatePayload.elements = patch.elements as unknown as Json;

  const { data } = await supabase
    .from('certificate_templates')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .maybeSingle();
  if (!data) return null;

  return {
    id: data.id,
    name: data.name,
    description: data.description,
    backgroundAssetId: data.background_asset_id ?? undefined,
    backgroundFileName: data.background_file_name ?? undefined,
    backgroundMimeType: data.background_mime_type ?? undefined,
    backgroundPreviewUrl: data.background_preview_url ?? undefined,
    widthPt: data.width_pt,
    heightPt: data.height_pt,
    elements: (data.elements as unknown as CertificateTemplateElement[]) ?? [],
    createdById: data.created_by_id ?? undefined,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function deleteCertificateTemplateInSupabaseAction(
  id: string,
  actor: UserAccount,
): Promise<boolean> {
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied.');
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from('certificate_templates').delete().eq('id', id);
  return !error;
}

export async function getEligibleEventParticipantsSupabaseAction(
  eventId: string,
  actor: UserAccount,
  filters?: {
    department?: string;
    certificateCategory?: string;
    onlyMissingCertificate?: boolean;
  },
): Promise<{
  event: EventRecord | null;
  participants: Array<EventRegistration & { alreadyIssuedCode?: string }>;
}> {
  const event = await getEventByIdSupabaseAction(eventId, actor);
  if (!event) throw new Error('Event not found.');
  if (!canGenerateCertificatesForEvent(actor, event)) {
    throw new Error('Permission denied.');
  }

  const [regs, existingCerts] = await Promise.all([
    listEventRegistrationsFromSupabase(eventId, actor),
    listCertificatesFromSupabase(actor, { eventId }),
  ]);
  const issuedCodeMap = new Map(
    existingCerts
      .filter((c) => c.validityStatus === 'Valid')
      .map((c) => [c.recipientEmail.toLowerCase(), c.certificateCode]),
  );

  const participants = regs
    .filter((r) => {
      if (r.status !== 'Confirmed') return false;
      if (event.certificateEligibilityRule === 'present_only' && r.attendanceStatus !== 'Present') {
        return false;
      }
      if (filters?.department && filters.department !== 'ALL' && r.departmentCode !== filters.department) {
        return false;
      }
      if (
        filters?.certificateCategory &&
        filters.certificateCategory !== 'ALL' &&
        (r.certificateCategory ?? 'Participation Certificate') !== filters.certificateCategory
      ) {
        return false;
      }
      if (filters?.onlyMissingCertificate && issuedCodeMap.has(r.studentEmail.toLowerCase())) {
        return false;
      }
      return true;
    })
    .map((r) => ({
      ...r,
      alreadyIssuedCode: issuedCodeMap.get(r.studentEmail.toLowerCase()),
    }));

  return { event, participants };
}

export async function bulkGenerateCertificatesInSupabaseAction(
  input: {
    eventId?: string;
    eventName?: string;
    eventDate?: string;
    templateId: string;
    source: 'event_registrations' | 'spreadsheet_import';
    category: CertificateCategory;
    customCategoryLabel?: string;
    registrationIds?: string[];
    importedRecords?: ImportMappedRecord[];
    regenerate?: boolean;
    sendEmailNow?: boolean;
    originBaseUrl?: string;
  },
  actor: UserAccount,
): Promise<{
  issued: CertificateRecord[];
  regenerated: CertificateRecord[];
  skippedDuplicates: Array<{ email: string; existingCode: string }>;
  deliveryNote?: string;
}> {
  const templates = await listCertificateTemplatesFromSupabase();
  const template = templates.find((t) => t.id === input.templateId);
  if (!template) throw new Error('Selected certificate template not found.');

  const event = input.eventId ? await getEventByIdSupabaseAction(input.eventId, actor) : null;
  if (input.eventId && !event) throw new Error('Selected event not found.');
  if (!canGenerateCertificatesForEvent(actor, event)) {
    throw new Error('Permission denied to generate certificates for this event.');
  }

  const state = await loadSupabaseBuildXState(actor);
  const orgName =
    event?.organizationName ||
    event?.associationName ||
    state.settings.general.platformName ||
    'BuildX Institution';
  const resolvedEventName = event?.name ?? (input.eventName?.trim() || 'BuildX Institutional Program');
  const resolvedEventDate = event?.eventDate ?? (input.eventDate?.trim() || new Date().toISOString().slice(0, 10));
  const baseOrigin = (input.originBaseUrl || '').replace(/\/$/, '');
  const issueDateStr = new Date().toISOString().slice(0, 10);

  const candidates: Array<{
    registrationId?: string;
    name: string;
    email: string;
    rollNumber: string;
    departmentCode: string;
    category: CertificateCategory;
    customFields?: Record<string, string>;
  }> = [];

  if (input.source === 'event_registrations') {
    if (!event) throw new Error('Event is required.');
    const eligible = await getEligibleEventParticipantsSupabaseAction(event.id, actor);
    const idFilter = input.registrationIds?.length ? new Set(input.registrationIds) : null;
    for (const reg of eligible.participants) {
      if (idFilter && !idFilter.has(reg.id)) continue;
      candidates.push({
        registrationId: reg.id,
        name: reg.studentName,
        email: reg.studentEmail,
        rollNumber: reg.studentRollNumber,
        departmentCode: reg.departmentCode,
        category: reg.certificateCategory ?? input.category,
      });
    }
  } else {
    for (const row of input.importedRecords ?? []) {
      if (!row.email) continue;
      candidates.push({
        name: row.name,
        email: row.email,
        rollNumber: row.rollNumber || 'EXT-PARTICIPANT',
        departmentCode: row.department || 'GEN',
        category: (row.certificateCategory as CertificateCategory) || input.category,
        customFields: row.customFields,
      });
    }
  }

  const supabase = await createSupabaseServerClient();
  const existing = await listCertificatesFromSupabase(actor, event ? { eventId: event.id } : undefined);
  const issued: CertificateRecord[] = [];
  const regenerated: CertificateRecord[] = [];
  const skippedDuplicates: Array<{ email: string; existingCode: string }> = [];

  for (const cand of candidates) {
    const dup = existing.find(
      (c) =>
        c.recipientEmail.toLowerCase() === cand.email.toLowerCase() &&
        c.eventName.toLowerCase() === resolvedEventName.toLowerCase() &&
        c.validityStatus === 'Valid',
    );
    if (dup && !input.regenerate) {
      skippedDuplicates.push({ email: cand.email, existingCode: dup.certificateCode });
      continue;
    }

    const { data: certCode } = await supabase.rpc('allocate_next_code', {
      p_prefix: 'BX-CERT',
      p_pad: 6,
    });
    const code = certCode || `BX-CERT-${Date.now().toString().slice(-6)}`;
    const certId = makeUid('cert');
    const verificationUrl = `${baseOrigin}/verify/${code}`;

    const certRecord: CertificateRecord = {
      id: certId,
      certificateCode: code,
      eventId: event?.id,
      eventName: resolvedEventName,
      eventDate: resolvedEventDate,
      templateId: template.id,
      templateName: template.name,
      category: cand.category,
      customCategoryLabel: input.customCategoryLabel,
      registrationId: cand.registrationId,
      recipientName: cand.name,
      recipientEmail: cand.email.toLowerCase(),
      rollNumber: cand.rollNumber,
      departmentCode: cand.departmentCode,
      issuingOrganization: orgName,
      issueDate: issueDateStr,
      validityStatus: 'Valid',
      distributionStatus: 'Generated',
      verificationUrl,
      customFields: cand.customFields ?? {},
      createdByName: actor.name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const pdfBuffer = await generateCertificatePdfBuffer(
      template,
      buildCertRenderVars(certRecord),
    );
    const pdfAsset = await uploadObjectToSupabaseStorage({
      id: `cpdf-${certId}`,
      bucket: SUPABASE_PRIVATE_BUCKET,
      assetKind: 'cert_pdf',
      fileName: `${code}.pdf`,
      mimeType: 'application/pdf',
      buffer: pdfBuffer,
      visibility: 'private',
      entityId: certId,
      uploadedById: actor.id,
    });
    certRecord.pdfAttachmentId = pdfAsset.id;

    const { error } = await supabase.from('certificates').insert({
      id: certRecord.id,
      certificate_code: certRecord.certificateCode,
      event_id: certRecord.eventId ?? null,
      event_name: certRecord.eventName,
      event_date: certRecord.eventDate,
      template_id: certRecord.templateId,
      template_name: certRecord.templateName ?? null,
      category: certRecord.category,
      custom_category_label: certRecord.customCategoryLabel ?? null,
      registration_id: certRecord.registrationId ?? null,
      recipient_name: certRecord.recipientName,
      recipient_email: certRecord.recipientEmail,
      roll_number: certRecord.rollNumber,
      department_code: certRecord.departmentCode,
      issuing_organization: certRecord.issuingOrganization,
      issue_date: certRecord.issueDate,
      validity_status: 'Valid',
      distribution_status: 'Generated',
      pdf_attachment_id: pdfAsset.id,
      verification_url: verificationUrl,
      custom_fields: (cand.customFields ?? {}) as unknown as Json,
      template_snapshot: template as unknown as Json,
      created_by_name: actor.name,
    });
    if (error) throw new Error(error.message);

    if (dup) regenerated.push(certRecord);
    else issued.push(certRecord);
  }

  let deliveryNote: string | undefined;
  const generatedAll = [...issued, ...regenerated];
  if (input.sendEmailNow && generatedAll.length > 0) {
    const sendRes = await sendCertificatesByIdsInSupabaseAction(
      generatedAll.map((c) => c.id),
      actor,
    );
    deliveryNote = sendRes.deliveryNote;
  }

  return { issued, regenerated, skippedDuplicates, deliveryNote };
}

export async function renderCertificatePdfByIdSupabaseAction(
  certId: string,
): Promise<{ cert: CertificateRecord; buffer: Buffer } | null> {
  const admin = createSupabaseAdminClient();
  const { data: certRow } = await admin.from('certificates').select('*').eq('id', certId).maybeSingle();
  if (!certRow) return null;

  const { data: tplRow } = await admin
    .from('certificate_templates')
    .select('*')
    .eq('id', certRow.template_id)
    .maybeSingle();

  const cert: CertificateRecord = {
    id: certRow.id,
    certificateCode: certRow.certificate_code,
    eventId: certRow.event_id ?? undefined,
    eventName: certRow.event_name,
    eventDate: certRow.event_date,
    templateId: certRow.template_id,
    templateName: certRow.template_name ?? undefined,
    category: certRow.category as CertificateCategory,
    customCategoryLabel: certRow.custom_category_label ?? undefined,
    registrationId: certRow.registration_id ?? undefined,
    recipientName: certRow.recipient_name,
    recipientEmail: certRow.recipient_email,
    rollNumber: certRow.roll_number,
    departmentCode: certRow.department_code,
    issuingOrganization: certRow.issuing_organization,
    issueDate: certRow.issue_date,
    validityStatus: certRow.validity_status as CertificateRecord['validityStatus'],
    distributionStatus: certRow.distribution_status as CertificateDistributionStatus,
    pdfAttachmentId: certRow.pdf_attachment_id ?? undefined,
    verificationUrl: certRow.verification_url,
    customFields: (certRow.custom_fields as Record<string, string>) ?? {},
    createdByName: certRow.created_by_name,
    createdAt: certRow.created_at,
    updatedAt: certRow.updated_at,
  };

  const template: CertificateTemplate = tplRow
    ? {
        id: tplRow.id,
        name: tplRow.name,
        description: tplRow.description,
        backgroundAssetId: tplRow.background_asset_id ?? undefined,
        backgroundFileName: tplRow.background_file_name ?? undefined,
        backgroundMimeType: tplRow.background_mime_type ?? undefined,
        widthPt: tplRow.width_pt,
        heightPt: tplRow.height_pt,
        elements: (tplRow.elements as unknown as CertificateTemplateElement[]) ?? [],
        createdByName: tplRow.created_by_name,
        createdAt: tplRow.created_at,
        updatedAt: tplRow.updated_at,
      }
    : ((certRow.template_snapshot as unknown as CertificateTemplate) ?? {
        id: cert.templateId,
        name: cert.templateName ?? 'Template',
        description: '',
        widthPt: 842,
        heightPt: 595,
        elements: [],
        createdByName: cert.createdByName,
        createdAt: cert.createdAt,
        updatedAt: cert.updatedAt,
      });

  const buffer = await generateCertificatePdfBuffer(template, buildCertRenderVars(cert));
  return { cert, buffer };
}

export async function buildCertificatesZipBufferSupabaseAction(
  certIds: string[],
  actor: UserAccount,
): Promise<{ zipBuffer: Buffer; fileCount: number }> {
  const visible = await listCertificatesFromSupabase(actor);
  const allowedSet = new Set(visible.map((c) => c.id));
  const entries: Array<{ fileName: string; data: Buffer }> = [];

  for (const id of certIds) {
    if (!allowedSet.has(id)) continue;
    const rendered = await renderCertificatePdfByIdSupabaseAction(id);
    if (!rendered) continue;
    entries.push({
      fileName: `${rendered.cert.certificateCode}-${rendered.cert.recipientName.replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf`,
      data: rendered.buffer,
    });
  }

  if (entries.length === 0) {
    throw new Error('No accessible certificates matched the ZIP download request.');
  }

  return {
    zipBuffer: buildZipArchive(entries),
    fileCount: entries.length,
  };
}

export async function sendCertificatesByIdsInSupabaseAction(
  certIds: string[],
  actor: UserAccount,
): Promise<{ updatedCount: number; deliveryNote: string }> {
  const supabase = await createSupabaseServerClient();
  const state = await loadSupabaseBuildXState(actor);
  const certs = await listCertificatesFromSupabase(actor);
  const targets = certs.filter((c) => certIds.includes(c.id));

  let updatedCount = 0;
  let deliveryNote = 'Queued for delivery';

  for (const cert of targets) {
    if (cert.validityStatus === 'Revoked') {
      throw new Error(`Cannot distribute revoked certificate ${cert.certificateCode}.`);
    }
    const rendered = await renderCertificatePdfByIdSupabaseAction(cert.id);
    const attachments = rendered
      ? [{ filename: `${cert.certificateCode}.pdf`, content: rendered.buffer, contentType: 'application/pdf' }]
      : undefined;

    const res = await dispatchPersonalizedEmailItems(
      [
        {
          recipientName: cert.recipientName,
          recipientEmail: cert.recipientEmail,
          subject: `[Certificate Issued] ${cert.eventName} (${cert.certificateCode})`,
          text: `Hello ${cert.recipientName},\n\nPlease find attached your personalized "${cert.category}" certificate for "${cert.eventName}".\n\nVerification Link: ${cert.verificationUrl}`,
          attachments,
        },
      ],
      state.settings.email,
    );

    deliveryNote = res.note;
    updatedCount += 1;
    const nextStatus: CertificateDistributionStatus = res.outcomes[0]?.status ?? 'Failed';

    await Promise.all([
      supabase.from('certificate_delivery_logs').insert({
        id: makeUid('cdel'),
        certificate_id: cert.id,
        certificate_code: cert.certificateCode,
        recipient_email: cert.recipientEmail,
        delivery_mode: res.deliveryMode,
        status: nextStatus,
        message: res.outcomes[0]?.error ?? res.note,
      }),
      supabase
        .from('certificates')
        .update({
          distribution_status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', cert.id),
    ]);
  }

  await appendBuildXNotificationAndAuditInSupabaseAction({
    actorUser: actor,
    activityAction: 'distributed certificates',
    activityTarget: `${updatedCount} PDF certificate(s)`,
    audit: {
      action: 'Email Sent',
      summary: `Distributed ${updatedCount} personalized PDF certificate(s). ${deliveryNote}`,
      recipientsNotified: updatedCount,
    },
  });

  return { updatedCount, deliveryNote };
}

export async function revokeCertificateByIdInSupabaseAction(
  certId: string,
  reason: string,
  actor: UserAccount,
): Promise<CertificateRecord> {
  if (!reason.trim()) throw new Error('A revocation reason is required.');
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin.from('certificates').select('*').eq('id', certId).maybeSingle();
  if (!existing) throw new Error('Certificate not found.');
  const evt = existing.event_id ? await getEventByIdSupabaseAction(existing.event_id, actor) : null;
  if (!canGenerateCertificatesForEvent(actor, evt)) {
    throw new Error('Permission denied to revoke this certificate.');
  }

  const { data, error } = await admin
    .from('certificates')
    .update({
      validity_status: 'Revoked',
      revoked_at: new Date().toISOString().slice(0, 10),
      revoked_by_name: actor.name,
      revocation_reason: reason.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', certId)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'Revocation failed.');

  return {
    id: data.id,
    certificateCode: data.certificate_code,
    eventId: data.event_id ?? undefined,
    eventName: data.event_name,
    eventDate: data.event_date,
    templateId: data.template_id,
    category: data.category as CertificateCategory,
    recipientName: data.recipient_name,
    recipientEmail: data.recipient_email,
    rollNumber: data.roll_number,
    departmentCode: data.department_code,
    issuingOrganization: data.issuing_organization,
    issueDate: data.issue_date,
    validityStatus: 'Revoked',
    revokedAt: data.revoked_at ?? undefined,
    revokedByName: data.revoked_by_name ?? undefined,
    revocationReason: data.revocation_reason ?? undefined,
    distributionStatus: data.distribution_status as CertificateDistributionStatus,
    verificationUrl: data.verification_url,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function getPublicCertificateVerificationSupabaseAction(
  code: string,
): Promise<PublicCertificateVerification | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from('certificates')
    .select('*')
    .ilike('certificate_code', code.trim())
    .maybeSingle();
  if (!data) return null;

  return {
    certificateCode: data.certificate_code,
    recipientName: data.recipient_name,
    eventName: data.event_name,
    eventDate: data.event_date,
    category: data.category as CertificateCategory,
    customCategoryLabel: data.custom_category_label ?? undefined,
    issuingOrganization: data.issuing_organization,
    issueDate: data.issue_date,
    validityStatus: data.validity_status as 'Valid' | 'Revoked',
    revokedAt: data.revoked_at ?? undefined,
    revocationReason: data.revocation_reason ?? undefined,
  };
}

export async function listCertificateDeliveriesSupabaseAction(
  certId: string,
): Promise<CertificateDeliveryLog[]> {
  return listCertificateDeliveriesFromSupabase(certId);
}
