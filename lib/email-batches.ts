import crypto from 'node:crypto';
import { getDb } from '@/lib/db';
import { loadAttachmentPayloadsForRelay } from '@/lib/email-attachments';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import {
  appendBuildXNotificationAndAudit,
  formatNowTimestamp,
  readBuildXRawState,
  recordPersonalizedEmailBatchLogInStore,
} from '@/lib/server-store';
import {
  buildRecordPlaceholderMap,
  findMissingPlaceholdersInRecords,
  renderPersonalizedTemplate,
} from '@/lib/spreadsheet-engine';
import type {
  EmailAttachmentMeta,
  EmailDispatchBatch,
  EmailDispatchItem,
  ImportMappedRecord,
  UserAccount,
} from '@/types/buildx';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const CHUNK_SIZE = 25;

interface BatchRow {
  id: string;
  subject_template: string;
  body_template: string;
  audience_summary: string;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  queued_count: number;
  status: EmailDispatchBatch['status'];
  delivery_mode: 'smtp' | 'server_queue';
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface ItemRow {
  id: string;
  batch_id: string;
  recipient_name: string;
  recipient_email: string;
  rendered_subject: string;
  rendered_body: string;
  status: EmailDispatchItem['status'];
  error_message: string | null;
  retry_count: number;
  last_attempt_at: string | null;
}

function mapBatchRow(r: BatchRow): EmailDispatchBatch {
  return {
    id: r.id,
    subjectTemplate: r.subject_template,
    bodyTemplate: r.body_template,
    audienceSummary: r.audience_summary,
    totalRecipients: r.total_recipients,
    sentCount: r.sent_count,
    failedCount: r.failed_count,
    queuedCount: r.queued_count,
    status: r.status,
    deliveryMode: r.delivery_mode,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapItemRow(r: ItemRow): EmailDispatchItem {
  return {
    id: r.id,
    batchId: r.batch_id,
    recipientName: r.recipient_name,
    recipientEmail: r.recipient_email,
    renderedSubject: r.rendered_subject,
    renderedBody: r.rendered_body,
    status: r.status,
    errorMessage: r.error_message ?? undefined,
    retryCount: r.retry_count,
    lastAttemptAt: r.last_attempt_at ?? undefined,
  };
}

export function listEmailDispatchBatches(limit: number = 25): EmailDispatchBatch[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, subject_template, body_template, audience_summary, total_recipients,
              sent_count, failed_count, queued_count, status, delivery_mode,
              created_by_name, created_at, updated_at
       FROM email_dispatch_batches
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(limit) as unknown as BatchRow[];
  return rows.map(mapBatchRow);
}

export function getEmailDispatchBatchWithItems(batchId: string): {
  batch: EmailDispatchBatch;
  items: EmailDispatchItem[];
} | null {
  const db = getDb();
  const batchRow = db
    .prepare(
      `SELECT id, subject_template, body_template, audience_summary, total_recipients,
              sent_count, failed_count, queued_count, status, delivery_mode,
              created_by_name, created_at, updated_at
       FROM email_dispatch_batches
       WHERE id = ?`,
    )
    .get(batchId) as unknown as BatchRow | undefined;

  if (!batchRow) return null;

  const itemRows = db
    .prepare(
      `SELECT id, batch_id, recipient_name, recipient_email, rendered_subject, rendered_body,
              status, error_message, retry_count, last_attempt_at
       FROM email_dispatch_items
       WHERE batch_id = ?
       ORDER BY rowid ASC`,
    )
    .all(batchId) as unknown as ItemRow[];

  return {
    batch: mapBatchRow(batchRow),
    items: itemRows.map(mapItemRow),
  };
}

function resolveBatchStatus(sent: number, failed: number, queued: number): EmailDispatchBatch['status'] {
  if (failed > 0 && sent === 0 && queued === 0) return 'Failed';
  if (failed > 0) return 'Partial Failure';
  return 'Completed';
}

function recomputeAndPersistBatchTotals(batchId: string, deliveryMode: 'smtp' | 'server_queue'): EmailDispatchBatch {
  const db = getDb();
  const stamp = formatNowTimestamp();
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'Sent' THEN 1 ELSE 0 END) AS sent_cnt,
         SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) AS failed_cnt,
         SUM(CASE WHEN status = 'Queued' THEN 1 ELSE 0 END) AS queued_cnt
       FROM email_dispatch_items
       WHERE batch_id = ?`,
    )
    .get(batchId) as {
      total: number;
      sent_cnt: number | null;
      failed_cnt: number | null;
      queued_cnt: number | null;
    };

  const sent = Number(counts.sent_cnt ?? 0);
  const failed = Number(counts.failed_cnt ?? 0);
  const queued = Number(counts.queued_cnt ?? 0);
  const nextStatus = resolveBatchStatus(sent, failed, queued);

  db.prepare(
    `UPDATE email_dispatch_batches
     SET sent_count = ?, failed_count = ?, queued_count = ?, status = ?, delivery_mode = ?, updated_at = ?
     WHERE id = ?`,
  ).run(sent, failed, queued, nextStatus, deliveryMode, stamp, batchId);

  const updated = db
    .prepare(
      `SELECT id, subject_template, body_template, audience_summary, total_recipients,
              sent_count, failed_count, queued_count, status, delivery_mode,
              created_by_name, created_at, updated_at
       FROM email_dispatch_batches WHERE id = ?`,
    )
    .get(batchId) as unknown as BatchRow;
  return mapBatchRow(updated);
}

export async function createAndDispatchPersonalizedEmailBatch(
  input: {
    subjectTemplate: string;
    bodyTemplate: string;
    audienceSummary: string;
    records: ImportMappedRecord[];
    attachments?: EmailAttachmentMeta[];
    ignoreUnmappedWarnings?: boolean;
  },
  actorUser: UserAccount,
): Promise<{
  batch: EmailDispatchBatch;
  missingPlaceholders: string[];
  deliveryNote: string;
}> {
  const subjectTemplate = input.subjectTemplate.trim();
  const bodyTemplate = input.bodyTemplate.trim();
  if (!subjectTemplate || !bodyTemplate) {
    throw new Error('Subject and email body are required.');
  }
  if (!Array.isArray(input.records) || input.records.length === 0) {
    throw new Error('At least one valid mapped recipient is required.');
  }

  // Deduplicate by lowercase email and verify valid syntax
  const seen = new Set<string>();
  const uniqueRecords: ImportMappedRecord[] = [];
  for (const record of input.records) {
    const email = record.email.trim();
    const key = email.toLowerCase();
    if (!EMAIL_REGEX.test(email)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueRecords.push({
      ...record,
      email,
      name: record.name?.trim() || email.split('@')[0] || 'Recipient',
    });
  }

  if (uniqueRecords.length === 0) {
    throw new Error('No valid unique recipient email addresses found in the mapped dataset.');
  }

  const missingPlaceholders = findMissingPlaceholdersInRecords(
    [subjectTemplate, bodyTemplate],
    uniqueRecords,
  );
  if (missingPlaceholders.length > 0 && !input.ignoreUnmappedWarnings) {
    throw new Error(
      `Placeholder(s) missing mapped data for one or more recipients: ${missingPlaceholders.map((p) => `{{${p}}}`).join(', ')}`,
    );
  }

  const rawState = await readBuildXRawState();
  const emailConfig = rawState.settings.email;
  const platformName = rawState.settings.general.platformName;
  const attachments = input.attachments ?? [];
  const relayPayloads = await loadAttachmentPayloadsForRelay(attachments);

  const batchId = `batch-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const stamp = formatNowTimestamp();
  const db = getDb();

  const preparedItems = uniqueRecords.map((rec) => {
    const values = buildRecordPlaceholderMap(rec);
    const renderedSubject = renderPersonalizedTemplate(subjectTemplate, values);
    const bodyText = renderPersonalizedTemplate(bodyTemplate, values);
    const formattedBody = `${bodyText}\n\n--\n${emailConfig.senderName} (${platformName})\nContact: ${emailConfig.senderEmail}`;
    return {
      id: `bitem-${crypto.randomBytes(6).toString('hex')}`,
      record: rec,
      renderedSubject,
      renderedBody: formattedBody,
    };
  });

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO email_dispatch_batches (
         id, subject_template, body_template, audience_summary, total_recipients,
         sent_count, failed_count, queued_count, status, delivery_mode,
         created_by_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 'Processing', 'server_queue', ?, ?, ?)`,
    ).run(
      batchId,
      subjectTemplate,
      bodyTemplate,
      input.audienceSummary.trim() || `Mapped Excel/CSV (${uniqueRecords.length} recipients)`,
      preparedItems.length,
      actorUser.name,
      stamp,
      stamp,
    );

    const insertItem = db.prepare(
      `INSERT INTO email_dispatch_items (
         id, batch_id, recipient_name, recipient_email, rendered_subject, rendered_body,
         status, error_message, retry_count, last_attempt_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'Pending', NULL, 0, NULL)`,
    );

    for (const item of preparedItems) {
      insertItem.run(
        item.id,
        batchId,
        item.record.name,
        item.record.email,
        item.renderedSubject,
        item.renderedBody,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  let latestDeliveryMode: 'smtp' | 'server_queue' = 'server_queue';
  const notes: string[] = [];

  for (let i = 0; i < preparedItems.length; i += CHUNK_SIZE) {
    const chunk = preparedItems.slice(i, i + CHUNK_SIZE);
    const dispatchRes = await dispatchPersonalizedEmailItems(
      chunk.map((item) => ({
        recipientEmail: item.record.email,
        recipientName: item.record.name,
        subject: item.renderedSubject,
        text: item.renderedBody,
        attachments: relayPayloads,
      })),
      emailConfig,
    );
    latestDeliveryMode = dispatchRes.deliveryMode;
    notes.push(dispatchRes.note);
    const attemptStamp = formatNowTimestamp();

    const updateStmt = db.prepare(
      `UPDATE email_dispatch_items
       SET status = ?, error_message = ?, last_attempt_at = ?
       WHERE id = ?`,
    );

    for (let idx = 0; idx < chunk.length; idx++) {
      const outcome = dispatchRes.outcomes[idx];
      updateStmt.run(
        outcome?.status ?? 'Failed',
        outcome?.error ?? null,
        attemptStamp,
        chunk[idx].id,
      );
    }
  }

  const finalBatch = recomputeAndPersistBatchTotals(batchId, latestDeliveryMode);
  const firstPreview = preparedItems[0];

  await recordPersonalizedEmailBatchLogInStore({
    actorUser,
    subject: subjectTemplate,
    bodyPreview: firstPreview?.renderedBody ?? bodyTemplate,
    audienceSummary: finalBatch.audienceSummary,
    recipients: uniqueRecords.map((r) => ({
      name: r.name,
      email: r.email,
      departmentCode: r.department || undefined,
    })),
    deliveryMode: finalBatch.deliveryMode,
    auditSummary: `Dispatched personalized bulk email batch "${subjectTemplate}" (${finalBatch.sentCount} sent, ${finalBatch.queuedCount} queued, ${finalBatch.failedCount} failed)`,
    attachments,
    rolePreviews: firstPreview
      ? [
          {
            role: 'Custom',
            recipientEmail: firstPreview.record.email,
            formattedEmail: `Subject: ${firstPreview.renderedSubject}\n\n${firstPreview.renderedBody}`,
          },
        ]
      : undefined,
  });

  const summaryNote =
    latestDeliveryMode === 'smtp'
      ? `Processed ${finalBatch.totalRecipients} personalized emails: ${finalBatch.sentCount} sent, ${finalBatch.failedCount} failed.`
      : `Queued ${finalBatch.queuedCount} personalized email(s) in server dispatch queue (${emailConfig.smtpHost}:${emailConfig.port}).`;

  return {
    batch: finalBatch,
    missingPlaceholders,
    deliveryNote: notes.length === 1 ? notes[0] : summaryNote,
  };
}

export async function retryFailedEmailBatchItems(
  batchId: string,
  actorUser: UserAccount,
  options?: { includeQueued?: boolean },
): Promise<{ batch: EmailDispatchBatch; retriedCount: number; deliveryNote: string } | null> {
  const existing = getEmailDispatchBatchWithItems(batchId);
  if (!existing) return null;

  const targetStatuses = options?.includeQueued ? new Set(['Failed', 'Queued']) : new Set(['Failed']);
  const candidates = existing.items.filter((item) => targetStatuses.has(item.status));
  if (candidates.length === 0) {
    return {
      batch: existing.batch,
      retriedCount: 0,
      deliveryNote: 'No failed or pending items to retry in this batch.',
    };
  }

  const rawState = await readBuildXRawState();
  const emailConfig = rawState.settings.email;
  const db = getDb();
  let latestMode: 'smtp' | 'server_queue' = existing.batch.deliveryMode;

  for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
    const chunk = candidates.slice(i, i + CHUNK_SIZE);
    const dispatchRes = await dispatchPersonalizedEmailItems(
      chunk.map((item) => ({
        recipientEmail: item.recipientEmail,
        recipientName: item.recipientName,
        subject: item.renderedSubject,
        text: item.renderedBody,
      })),
      emailConfig,
    );
    latestMode = dispatchRes.deliveryMode;
    const stamp = formatNowTimestamp();
    const stmt = db.prepare(
      `UPDATE email_dispatch_items
       SET status = ?, error_message = ?, retry_count = retry_count + 1, last_attempt_at = ?
       WHERE id = ?`,
    );
    for (let idx = 0; idx < chunk.length; idx++) {
      const outcome = dispatchRes.outcomes[idx];
      stmt.run(outcome?.status ?? 'Failed', outcome?.error ?? null, stamp, chunk[idx].id);
    }
  }

  const updatedBatch = recomputeAndPersistBatchTotals(batchId, latestMode);

  await appendBuildXNotificationAndAudit({
    actorUser,
    activityAction: 'retried bulk email batch',
    activityTarget: updatedBatch.subjectTemplate,
    audit: {
      action: 'Email Sent',
      summary: `Retried ${candidates.length} recipient(s) in email batch "${updatedBatch.subjectTemplate}" (sent: ${updatedBatch.sentCount}, queued: ${updatedBatch.queuedCount}, failed: ${updatedBatch.failedCount})`,
      affectedEntity: updatedBatch.id,
      recipientsNotified: candidates.length,
    },
  });

  return {
    batch: updatedBatch,
    retriedCount: candidates.length,
    deliveryNote: `Retried ${candidates.length} item(s). Current batch totals — Sent: ${updatedBatch.sentCount}, Queued: ${updatedBatch.queuedCount}, Failed: ${updatedBatch.failedCount}.`,
  };
}
