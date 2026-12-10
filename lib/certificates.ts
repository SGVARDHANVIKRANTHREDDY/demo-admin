import crypto from 'node:crypto';
import {
  allocateNextCertificateCode,
  getDb,
  seedInitialEventsAndCertificates,
} from '@/lib/db';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import { getEventById, listEventRegistrations } from '@/lib/events';
import { generateCertificatePdfBuffer } from '@/lib/pdf-certificate';
import {
  canGenerateCertificatesForEvent,
  canManageCertificateTemplates,
} from '@/lib/permissions';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import {
  appendBuildXNotificationAndAudit,
  formatNowTimestamp,
  readBuildXRawState,
} from '@/lib/server-store';
import { buildZipArchive } from '@/lib/zip-builder';
import type {
  CertificateCategory,
  CertificateDeliveryLog,
  CertificateDistributionStatus,
  CertificateRecord,
  CertificateTemplate,
  CertificateTemplateElement,
  EventRegistration,
  ImportMappedRecord,
  PublicCertificateVerification,
  UserAccount,
} from '@/types/buildx';

interface TemplateRow {
  id: string;
  name: string;
  description: string;
  background_asset_id: string | null;
  background_file_name: string | null;
  background_mime_type: string | null;
  background_preview_url: string | null;
  width_pt: number;
  height_pt: number;
  elements_json: string;
  created_by_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface CertificateRow {
  id: string;
  certificate_code: string;
  event_id: string | null;
  event_name: string;
  event_date: string;
  template_id: string;
  template_name: string | null;
  category: CertificateCategory;
  custom_category_label: string | null;
  registration_id: string | null;
  recipient_name: string;
  recipient_email: string;
  roll_number: string;
  department_code: string;
  issuing_organization: string;
  issue_date: string;
  validity_status: 'Valid' | 'Revoked';
  revoked_at: string | null;
  revoked_by_name: string | null;
  revocation_reason: string | null;
  distribution_status: CertificateDistributionStatus;
  pdf_attachment_id: string | null;
  verification_url: string;
  custom_fields_json: string | null;
  template_snapshot_json?: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface DeliveryLogRow {
  id: string;
  certificate_id: string;
  certificate_code: string;
  recipient_email: string;
  delivery_mode: 'smtp' | 'server_queue';
  status: CertificateDistributionStatus;
  message: string;
  attempt_count: number;
  created_at: string;
  last_attempt_at: string;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapTemplateRow(r: TemplateRow): CertificateTemplate {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    backgroundAssetId: r.background_asset_id ?? undefined,
    backgroundFileName: r.background_file_name ?? undefined,
    backgroundMimeType: r.background_mime_type ?? undefined,
    backgroundPreviewUrl: r.background_preview_url ?? undefined,
    widthPt: r.width_pt || 842,
    heightPt: r.height_pt || 595,
    elements: parseJsonSafe<CertificateTemplateElement[]>(r.elements_json, []),
    createdById: r.created_by_id ?? undefined,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapCertificateRow(r: CertificateRow): CertificateRecord {
  return {
    id: r.id,
    certificateCode: r.certificate_code,
    eventId: r.event_id ?? undefined,
    eventName: r.event_name,
    eventDate: r.event_date,
    templateId: r.template_id,
    templateName: r.template_name ?? undefined,
    category: r.category,
    customCategoryLabel: r.custom_category_label ?? undefined,
    registrationId: r.registration_id ?? undefined,
    recipientName: r.recipient_name,
    recipientEmail: r.recipient_email,
    rollNumber: r.roll_number,
    departmentCode: r.department_code,
    issuingOrganization: r.issuing_organization,
    issueDate: r.issue_date,
    validityStatus: r.validity_status,
    revokedAt: r.revoked_at ?? undefined,
    revokedByName: r.revoked_by_name ?? undefined,
    revocationReason: r.revocation_reason ?? undefined,
    distributionStatus: r.distribution_status,
    pdfAttachmentId: r.pdf_attachment_id ?? undefined,
    verificationUrl: r.verification_url,
    customFields: parseJsonSafe<Record<string, string>>(r.custom_fields_json, {}),
    templateSnapshotJson: r.template_snapshot_json ?? undefined,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listCertificateTemplates(): CertificateTemplate[] {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const rows = db
    .prepare('SELECT * FROM certificate_templates ORDER BY updated_at DESC, created_at DESC')
    .all() as unknown as TemplateRow[];
  return rows.map(mapTemplateRow);
}

export function getCertificateTemplateById(id: string): CertificateTemplate | null {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const row = db
    .prepare('SELECT * FROM certificate_templates WHERE id = ?')
    .get(id) as unknown as TemplateRow | undefined;
  return row ? mapTemplateRow(row) : null;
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
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied to create certificate templates.');
  }
  if (!input.name.trim()) throw new Error('Template name is required.');
  if (!Array.isArray(input.elements) || input.elements.length === 0) {
    throw new Error('Add at least one text, placeholder, or QR element to the template.');
  }

  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const id = `ctpl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const stamp = formatNowTimestamp();

  db.prepare(
    `INSERT INTO certificate_templates (
       id, name, description, background_asset_id, background_file_name,
       background_mime_type, background_preview_url, width_pt, height_pt,
       elements_json, created_by_id, created_by_name, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    input.description.trim() || 'Reusable certificate template',
    input.backgroundAssetId ?? null,
    input.backgroundFileName ?? null,
    input.backgroundMimeType ?? null,
    input.backgroundPreviewUrl ?? null,
    input.widthPt ?? 842,
    input.heightPt ?? 595,
    JSON.stringify(input.elements),
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    audit: {
      action: 'Settings Updated',
      summary: `Created certificate template "${input.name.trim()}" (${input.elements.length} layout elements)`,
      affectedEntity: id,
    },
  });

  return getCertificateTemplateById(id)!;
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
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied to edit certificate templates.');
  }
  const existing = getCertificateTemplateById(id);
  if (!existing) return null;

  const db = getDb();
  const stamp = formatNowTimestamp();

  db.prepare(
    `UPDATE certificate_templates
     SET name = ?, description = ?, background_asset_id = ?, background_file_name = ?,
         background_mime_type = ?, background_preview_url = ?, width_pt = ?, height_pt = ?,
         elements_json = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    patch.name?.trim() || existing.name,
    patch.description !== undefined ? patch.description.trim() : existing.description,
    patch.backgroundAssetId !== undefined ? patch.backgroundAssetId : existing.backgroundAssetId ?? null,
    patch.backgroundFileName !== undefined ? patch.backgroundFileName : existing.backgroundFileName ?? null,
    patch.backgroundMimeType !== undefined ? patch.backgroundMimeType : existing.backgroundMimeType ?? null,
    patch.backgroundPreviewUrl !== undefined ? patch.backgroundPreviewUrl : existing.backgroundPreviewUrl ?? null,
    patch.widthPt ?? existing.widthPt,
    patch.heightPt ?? existing.heightPt,
    JSON.stringify(patch.elements ?? existing.elements),
    stamp,
    id,
  );

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    audit: {
      action: 'Settings Updated',
      summary: `Updated certificate template "${patch.name?.trim() || existing.name}"`,
      affectedEntity: id,
    },
  });

  return getCertificateTemplateById(id);
}

export function deleteCertificateTemplate(id: string, actor: UserAccount): boolean {
  if (!canManageCertificateTemplates(actor)) {
    throw new Error('Permission denied to delete certificate templates.');
  }
  const db = getDb();
  const res = db.prepare('DELETE FROM certificate_templates WHERE id = ?').run(id);
  return res.changes > 0;
}

export function getEligibleEventParticipants(
  eventId: string,
  user: UserAccount,
  filters?: { department?: string; certificateCategory?: string; onlyMissingCertificate?: boolean },
): {
  event: ReturnType<typeof getEventById>;
  participants: Array<EventRegistration & { alreadyIssuedCode?: string }>;
} {
  const event = getEventById(eventId);
  if (!event) throw new Error('Event not found.');
  if (!canGenerateCertificatesForEvent(user, event)) {
    throw new Error('You are not authorized to fetch certificate participants for this event.');
  }

  const db = getDb();
  const regs = listEventRegistrations(eventId, user);
  const existingCertRows = db
    .prepare(
      `SELECT recipient_email_lower, certificate_code FROM certificates WHERE event_id = ? AND validity_status = 'Valid'`,
    )
    .all(eventId) as Array<{ recipient_email_lower: string; certificate_code: string }>;
  const existingMap = new Map(
    existingCertRows.map((c) => [c.recipient_email_lower, c.certificate_code]),
  );

  const eligible = regs
    .filter((r) => {
      if (r.status !== 'Confirmed') return false;
      if (event.certificateEligibilityRule === 'present_only' && r.attendanceStatus !== 'Present') {
        return false;
      }
      if (filters?.department && filters.department !== 'ALL') {
        if (r.departmentCode.toUpperCase() !== filters.department.toUpperCase()) return false;
      }
      if (filters?.certificateCategory && filters.certificateCategory !== 'ALL') {
        const effCat = r.certificateCategory ?? 'Participation Certificate';
        if (effCat !== filters.certificateCategory) return false;
      }
      if (filters?.onlyMissingCertificate && existingMap.has(r.studentEmail.toLowerCase())) {
        return false;
      }
      return true;
    })
    .map((r) => ({
      ...r,
      alreadyIssuedCode: existingMap.get(r.studentEmail.toLowerCase()),
    }));

  return { event, participants: eligible };
}

export function listCertificatesForUser(
  user: UserAccount,
  eventId?: string,
): CertificateRecord[] {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);

  if (user.role === 'student') {
    const emailLower = user.email.trim().toLowerCase();
    const rows = eventId
      ? (db
          .prepare(
            `SELECT * FROM certificates WHERE recipient_email_lower = ? AND event_id = ? ORDER BY created_at DESC`,
          )
          .all(emailLower, eventId) as unknown as CertificateRow[])
      : (db
          .prepare(
            `SELECT * FROM certificates WHERE recipient_email_lower = ? ORDER BY created_at DESC`,
          )
          .all(emailLower) as unknown as CertificateRow[]);
    return rows.map(mapCertificateRow);
  }

  const rows = eventId
    ? (db
        .prepare('SELECT * FROM certificates WHERE event_id = ? ORDER BY created_at DESC')
        .all(eventId) as unknown as CertificateRow[])
    : (db
        .prepare('SELECT * FROM certificates ORDER BY created_at DESC')
        .all() as unknown as CertificateRow[]);

  return rows.map(mapCertificateRow).filter((cert) => {
    if (user.role === 'super_admin') return true;
    if (user.role === 'admin') {
      if (!cert.eventId) return true;
      const evt = getEventById(cert.eventId);
      return canGenerateCertificatesForEvent(user, evt);
    }
    if (user.role === 'hod' && user.departmentCode) {
      return cert.departmentCode.toUpperCase() === user.departmentCode.toUpperCase();
    }
    return user.role === 'principal';
  });
}

export function getCertificateById(id: string): CertificateRecord | null {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const row = db
    .prepare('SELECT * FROM certificates WHERE id = ?')
    .get(id) as unknown as CertificateRow | undefined;
  return row ? mapCertificateRow(row) : null;
}

export function listDeliveryLogsForCertificate(certificateId: string): CertificateDeliveryLog[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM certificate_delivery_logs WHERE certificate_id = ? ORDER BY created_at DESC`,
    )
    .all(certificateId) as unknown as DeliveryLogRow[];
  return rows.map((r) => ({
    id: r.id,
    certificateId: r.certificate_id,
    certificateCode: r.certificate_code,
    recipientEmail: r.recipient_email,
    deliveryMode: r.delivery_mode,
    status: r.status,
    message: r.message,
    attemptCount: r.attempt_count,
    createdAt: r.created_at,
    lastAttemptAt: r.last_attempt_at,
  }));
}

export function getPublicCertificateVerification(code: string): PublicCertificateVerification | null {
  const db = getDb();
  seedInitialEventsAndCertificates(db, INITIAL_BUILDX_STATE);
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return null;
  const row = db
    .prepare(
      `SELECT certificate_code, recipient_name, event_name, event_date, category, custom_category_label,
              issuing_organization, issue_date, validity_status, revoked_at, revocation_reason
       FROM certificates
       WHERE UPPER(certificate_code) = ?`,
    )
    .get(cleanCode) as
    | {
        certificate_code: string;
        recipient_name: string;
        event_name: string;
        event_date: string;
        category: CertificateCategory;
        custom_category_label: string | null;
        issuing_organization: string;
        issue_date: string;
        validity_status: 'Valid' | 'Revoked';
        revoked_at: string | null;
        revocation_reason: string | null;
      }
    | undefined;

  if (!row) return null;
  // Never expose personal email, phone, or roll number on public verification route
  return {
    certificateCode: row.certificate_code,
    recipientName: row.recipient_name,
    eventName: row.event_name,
    eventDate: row.event_date,
    category: row.category,
    customCategoryLabel: row.custom_category_label ?? undefined,
    issuingOrganization: row.issuing_organization,
    issueDate: row.issue_date,
    validityStatus: row.validity_status,
    revokedAt: row.revoked_at ?? undefined,
    revocationReason: row.revocation_reason ?? undefined,
  };
}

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

export async function bulkGenerateCertificates(
  input: BulkGenerateCertificatesInput,
  actor: UserAccount,
): Promise<{
  issued: CertificateRecord[];
  regenerated: CertificateRecord[];
  skippedDuplicates: Array<{ email: string; existingCode: string }>;
  deliveryNote?: string;
}> {
  const template = getCertificateTemplateById(input.templateId);
  if (!template) throw new Error('Selected certificate template not found.');

  const event = input.eventId ? getEventById(input.eventId) : null;
  if (input.eventId && !event) throw new Error('Selected event not found.');
  if (!canGenerateCertificatesForEvent(actor, event)) {
    throw new Error('Permission denied to generate certificates for this event.');
  }

  const rawState = await readBuildXRawState();
  const orgName =
    event?.organizationName ||
    event?.associationName ||
    rawState.settings.general.platformName ||
    'BuildX Institution';
  const resolvedEventName = event?.name ?? (input.eventName?.trim() || 'BuildX Institutional Program');
  const resolvedEventDate = event?.eventDate ?? (input.eventDate?.trim() || new Date().toISOString().slice(0, 10));
  const baseOrigin = (input.originBaseUrl || '').replace(/\/$/, '');
  const issueDateStr = formatNowTimestamp().slice(0, 10);
  const templateSnapshot = JSON.stringify({
    id: template.id,
    name: template.name,
    backgroundAssetId: template.backgroundAssetId,
    backgroundFileName: template.backgroundFileName,
    backgroundMimeType: template.backgroundMimeType,
    widthPt: template.widthPt,
    heightPt: template.heightPt,
    elements: template.elements,
  });

  interface CandidateParticipant {
    registrationId?: string;
    name: string;
    email: string;
    rollNumber: string;
    departmentCode: string;
    category: CertificateCategory;
    customFields?: Record<string, string>;
  }

  const candidates: CandidateParticipant[] = [];
  if (input.source === 'event_registrations') {
    if (!event) throw new Error('Event is required when fetching registered participants.');
    const eligible = getEligibleEventParticipants(event.id, actor);
    const idFilter =
      input.registrationIds && input.registrationIds.length > 0
        ? new Set(input.registrationIds)
        : null;
    for (const reg of eligible.participants) {
      if (idFilter && !idFilter.has(reg.id)) continue;
      candidates.push({
        registrationId: reg.id,
        name: reg.studentName,
        email: reg.studentEmail,
        rollNumber: reg.studentRollNumber,
        departmentCode: reg.departmentCode,
        category: reg.certificateCategory ?? input.category,
        customFields: {
          ...(reg.customAnswers ?? {}),
          organization_name: orgName,
          organizer_name: event.organizerName,
          venue: event.venue,
          event_category: event.category,
          academic_year: String(reg.academicYear),
          registration_id: reg.registrationRef,
          attendance_status: reg.attendanceStatus,
          issue_date: issueDateStr,
        },
      });
    }
  } else {
    for (const rec of input.importedRecords ?? []) {
      if (!rec.email?.trim() || !rec.name?.trim()) continue;
      const mappedCat = rec.certificateCategory as CertificateCategory | undefined;
      candidates.push({
        name: rec.name.trim(),
        email: rec.email.trim(),
        rollNumber: rec.rollNumber?.trim() || 'N/A',
        departmentCode: rec.department?.trim().toUpperCase() || 'GENERAL',
        category: mappedCat || input.category,
        customFields: {
          ...(rec.customFields ?? {}),
          organization_name: orgName,
          organizer_name: event?.organizerName ?? actor.name,
          venue: event?.venue ?? '',
          event_category: event?.category ?? '',
          issue_date: issueDateStr,
        },
      });
    }
  }

  if (candidates.length === 0) {
    throw new Error('No eligible or valid participants available for certificate generation.');
  }

  const db = getDb();
  const stamp = formatNowTimestamp();
  const issueDate = stamp.slice(0, 10);
  const issued: CertificateRecord[] = [];
  const regenerated: CertificateRecord[] = [];
  const skippedDuplicates: Array<{ email: string; existingCode: string }> = [];

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of candidates) {
      const emailLower = item.email.toLowerCase();
      const existingRow = (
        event
          ? db
              .prepare(
                `SELECT * FROM certificates
                 WHERE event_id = ? AND recipient_email_lower = ? AND category = ?`,
              )
              .get(event.id, emailLower, item.category)
          : db
              .prepare(
                `SELECT * FROM certificates
                 WHERE event_id IS NULL AND event_name = ? AND recipient_email_lower = ? AND category = ?`,
              )
              .get(resolvedEventName, emailLower, item.category)
      ) as unknown as CertificateRow | undefined;

      if (existingRow && !input.regenerate) {
        skippedDuplicates.push({
          email: item.email,
          existingCode: existingRow.certificate_code,
        });
        continue;
      }

      if (existingRow && input.regenerate) {
        const verificationUrl = `${baseOrigin}/verify/${encodeURIComponent(existingRow.certificate_code)}`;
        db.prepare(
          `UPDATE certificates
           SET template_id = ?, template_name = ?, custom_category_label = ?,
               recipient_name = ?, roll_number = ?, department_code = ?,
               issuing_organization = ?, issue_date = ?, validity_status = 'Valid',
               revoked_at = NULL, revoked_by_name = NULL, revocation_reason = NULL,
               distribution_status = 'Generated', verification_url = ?,
               custom_fields_json = ?, template_snapshot_json = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          template.id,
          template.name,
          item.category === 'Custom Certificate' ? input.customCategoryLabel?.trim() || null : null,
          item.name,
          item.rollNumber,
          item.departmentCode,
          orgName,
          issueDate,
          verificationUrl,
          JSON.stringify(item.customFields ?? {}),
          templateSnapshot,
          stamp,
          existingRow.id,
        );
        const reloaded = db
          .prepare('SELECT * FROM certificates WHERE id = ?')
          .get(existingRow.id) as unknown as CertificateRow;
        regenerated.push(mapCertificateRow(reloaded));
      } else {
        const certId = `cert-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const code = allocateNextCertificateCode(db);
        const verificationUrl = `${baseOrigin}/verify/${encodeURIComponent(code)}`;

        db.prepare(
          `INSERT INTO certificates (
             id, certificate_code, event_id, event_name, event_date, template_id, template_name,
             category, custom_category_label, registration_id, recipient_name, recipient_email,
             recipient_email_lower, roll_number, department_code, issuing_organization, issue_date,
             validity_status, distribution_status, verification_url, custom_fields_json, template_snapshot_json,
             created_by_name, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Valid', 'Generated', ?, ?, ?, ?, ?, ?)`,
        ).run(
          certId,
          code,
          event?.id ?? null,
          resolvedEventName,
          resolvedEventDate,
          template.id,
          template.name,
          item.category,
          item.category === 'Custom Certificate' ? input.customCategoryLabel?.trim() || null : null,
          item.registrationId ?? null,
          item.name,
          item.email,
          emailLower,
          item.rollNumber,
          item.departmentCode,
          orgName,
          issueDate,
          verificationUrl,
          JSON.stringify(item.customFields ?? {}),
          templateSnapshot,
          actor.name,
          stamp,
          stamp,
        );

        const created = db
          .prepare('SELECT * FROM certificates WHERE id = ?')
          .get(certId) as unknown as CertificateRow;
        issued.push(mapCertificateRow(created));
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const allTouched = [...issued, ...regenerated];
  let deliveryNote: string | undefined;
  if (input.sendEmailNow && allTouched.length > 0) {
    const sendRes = await sendCertificatesByIds(
      allTouched.map((c) => c.id),
      actor,
    );
    deliveryNote = sendRes.deliveryNote;
  }

  if (allTouched.length > 0) {
    await appendBuildXNotificationAndAudit({
      actorUser: actor,
      activityAction: 'issued certificates for',
      activityTarget: `${resolvedEventName} (${allTouched.length} issued)`,
      audit: {
        action: 'Certificate Issued',
        summary: `Generated ${issued.length} new and ${regenerated.length} regenerated certificate(s) for "${resolvedEventName}" (${input.category})`,
        affectedEntity: event?.eventCode ?? resolvedEventName,
        recipientsNotified: allTouched.length,
      },
      notifications: [
        {
          id: `notif-cert-ready-${event?.id ?? 'custom'}-${Date.now()}`,
          title: `Certificates Available: ${resolvedEventName}`,
          description: `${allTouched.length} ${input.category} certificate(s) have been issued and are ready for download & verification.`,
          targetRoute: event ? `/events/${event.id}` : '/events/certificates',
        },
      ],
    });
  }

  return {
    issued,
    regenerated,
    skippedDuplicates,
    deliveryNote,
  };
}

export async function renderCertificatePdfById(
  certificateId: string,
): Promise<{ cert: CertificateRecord; buffer: Buffer } | null> {
  const cert = getCertificateById(certificateId);
  if (!cert) return null;
  let snapshotTemplate: CertificateTemplate | null = null;
  if (cert.templateSnapshotJson) {
    try {
      snapshotTemplate = JSON.parse(cert.templateSnapshotJson) as CertificateTemplate;
    } catch {
      snapshotTemplate = null;
    }
  }
  const template =
    snapshotTemplate ??
    getCertificateTemplateById(cert.templateId) ??
    listCertificateTemplates()[0];
  if (!template) throw new Error('Certificate template unavailable.');

  const effectiveCategory =
    cert.category === 'Custom Certificate' && cert.customCategoryLabel
      ? cert.customCategoryLabel
      : cert.category;

  const buffer = await generateCertificatePdfBuffer(template, {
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
  });

  return { cert, buffer };
}

export async function buildCertificatesZipBuffer(
  certificateIds: string[],
  actor: UserAccount,
): Promise<{ zipBuffer: Buffer; fileCount: number }> {
  const allowed = new Set(listCertificatesForUser(actor).map((c) => c.id));
  const entries: Array<{ fileName: string; data: Buffer }> = [];

  for (const id of certificateIds) {
    if (!allowed.has(id)) continue;
    const rendered = await renderCertificatePdfById(id);
    if (!rendered) continue;
    const safeName = rendered.cert.recipientName.replace(/[^a-zA-Z0-9._-]+/g, '_');
    entries.push({
      fileName: `${rendered.cert.certificateCode}-${safeName}.pdf`,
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

export async function sendCertificatesByIds(
  certificateIds: string[],
  actor: UserAccount,
): Promise<{ updatedCount: number; deliveryNote: string }> {
  const certs = certificateIds
    .map((id) => getCertificateById(id))
    .filter((c): c is CertificateRecord => Boolean(c));

  if (certs.length === 0) {
    throw new Error('No matching certificates found.');
  }

  for (const cert of certs) {
    const evt = cert.eventId ? getEventById(cert.eventId) : null;
    if (!canGenerateCertificatesForEvent(actor, evt)) {
      throw new Error(`Permission denied to distribute certificate ${cert.certificateCode}.`);
    }
    if (cert.validityStatus === 'Revoked') {
      throw new Error(`Cannot distribute revoked certificate ${cert.certificateCode}.`);
    }
  }

  const rawState = await readBuildXRawState();
  const emailConfig = rawState.settings.email;
  const db = getDb();
  const stamp = formatNowTimestamp();

  const dispatchPayloads: Array<{
    cert: CertificateRecord;
    pdfBuffer: Buffer;
  }> = [];

  db.prepare(
    `UPDATE certificates SET distribution_status = 'Sending', updated_at = ? WHERE id = ?`,
  );

  for (const cert of certs) {
    const rendered = await renderCertificatePdfById(cert.id);
    if (rendered) {
      db.prepare(
        `UPDATE certificates SET distribution_status = 'Sending', updated_at = ? WHERE id = ?`,
      ).run(stamp, cert.id);
      dispatchPayloads.push({ cert, pdfBuffer: rendered.buffer });
    }
  }

  const relayRes = await dispatchPersonalizedEmailItems(
    dispatchPayloads.map(({ cert, pdfBuffer }) => ({
      recipientEmail: cert.recipientEmail,
      recipientName: cert.recipientName,
      subject: `[Certificate Issued] ${cert.eventName} (${cert.certificateCode})`,
      text: `Hello ${cert.recipientName},\n\nCongratulations! Please find attached your personalized "${cert.category}" certificate for "${cert.eventName}" (${cert.eventDate}).\n\nCertificate ID: ${cert.certificateCode}\nRoll Number: ${cert.rollNumber}\nDepartment: ${cert.departmentCode}\nVerification Link: ${cert.verificationUrl}\n\nRegards,\n${cert.issuingOrganization}`,
      attachments: [
        {
          filename: `${cert.certificateCode}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    })),
    emailConfig,
  );

  const attemptStamp = formatNowTimestamp();
  const insertLog = db.prepare(
    `INSERT INTO certificate_delivery_logs (
       id, certificate_id, certificate_code, recipient_email, delivery_mode, status,
       message, attempt_count, created_at, last_attempt_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  const updateCertStatus = db.prepare(
    `UPDATE certificates SET distribution_status = ?, updated_at = ? WHERE id = ?`,
  );

  for (let i = 0; i < dispatchPayloads.length; i++) {
    const { cert } = dispatchPayloads[i];
    const outcome = relayRes.outcomes[i];
    const nextStatus: CertificateDistributionStatus = outcome?.status ?? 'Failed';
    const msg =
      outcome?.error ??
      (nextStatus === 'Sent'
        ? `Submitted personalized PDF attachment via SMTP relay (${emailConfig.smtpHost}:${emailConfig.port}).`
        : 'Queued for distribution in BuildX server queue (configure live SMTP credentials to transmit externally).');

    updateCertStatus.run(nextStatus, attemptStamp, cert.id);
    insertLog.run(
      `cdel-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      cert.id,
      cert.certificateCode,
      cert.recipientEmail,
      relayRes.deliveryMode,
      nextStatus,
      msg,
      attemptStamp,
      attemptStamp,
    );
  }

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'distributed certificates',
    activityTarget: `${dispatchPayloads.length} PDF certificate(s)`,
    audit: {
      action: 'Email Sent',
      summary: `Distributed ${dispatchPayloads.length} personalized PDF certificate(s). ${relayRes.note}`,
      affectedEntity: dispatchPayloads.map((p) => p.cert.certificateCode).slice(0, 3).join(', '),
      recipientsNotified: dispatchPayloads.length,
    },
  });

  return {
    updatedCount: dispatchPayloads.length,
    deliveryNote: relayRes.note,
  };
}

export async function revokeCertificateById(
  certificateId: string,
  reason: string,
  actor: UserAccount,
): Promise<CertificateRecord> {
  const existing = getCertificateById(certificateId);
  if (!existing) throw new Error('Certificate not found.');
  const evt = existing.eventId ? getEventById(existing.eventId) : null;
  if (!canGenerateCertificatesForEvent(actor, evt)) {
    throw new Error('Permission denied to revoke this certificate.');
  }
  if (!reason.trim()) throw new Error('A revocation reason is required.');

  const db = getDb();
  const stamp = formatNowTimestamp();
  db.prepare(
    `UPDATE certificates
     SET validity_status = 'Revoked', revoked_at = ?, revoked_by_name = ?, revocation_reason = ?, updated_at = ?
     WHERE id = ?`,
  ).run(stamp, actor.name, reason.trim(), stamp, certificateId);

  await appendBuildXNotificationAndAudit({
    actorUser: actor,
    activityAction: 'revoked certificate',
    activityTarget: existing.certificateCode,
    audit: {
      action: 'Certificate Revoked',
      summary: `Revoked certificate ${existing.certificateCode} issued to ${existing.recipientName}`,
      affectedEntity: existing.certificateCode,
      previousStatus: existing.validityStatus,
      newStatus: 'Revoked',
      reasonOrNote: reason.trim(),
    },
  });

  return getCertificateById(certificateId)!;
}
