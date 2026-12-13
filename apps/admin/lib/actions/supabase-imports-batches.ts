import 'server-only';

import crypto from 'node:crypto';
import { loadAttachmentPayloadsForRelay } from '@/lib/email-attachments';
import { dispatchPersonalizedEmailItems } from '@/lib/email-transport';
import {
  buildRecordPlaceholderMap,
  findMissingPlaceholdersInRecords,
  renderPersonalizedTemplate,
} from '@/lib/spreadsheet-engine';
import { loadSupabaseBuildXState } from '@/lib/queries/supabase-state';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  recordPersonalizedEmailBatchLogInSupabaseAction,
} from '@/lib/actions/supabase-state';
import type {
  BulkMailColumnConfigField,
  BulkMailColumnTemplate,
  EmailAttachmentMeta,
  EmailDispatchBatch,
  EmailDispatchItem,
  ImportColumnMappingItem,
  ImportDestinationField,
  ImportMappedRecord,
  ImportMappingPreset,
  ImportPresetScope,
  ImportValidationSummary,
  UserAccount,
} from '@/types/buildx';
import type { Database, Json } from '@/types/database';

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

export async function listImportMappingPresetsSupabase(
  scope?: ImportPresetScope,
): Promise<ImportMappingPreset[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('import_mapping_presets')
    .select('*')
    .order('updated_at', { ascending: false });

  const mapped: ImportMappingPreset[] = (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    scope: r.scope as ImportPresetScope,
    description: r.description ?? undefined,
    mappings: (r.mappings as unknown as ImportColumnMappingItem[]) ?? [],
    customFields: (r.custom_fields as unknown as ImportDestinationField[]) ?? [],
    createdById: r.created_by_id ?? undefined,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  if (!scope || scope === 'shared') return mapped;
  return mapped.filter((p) => p.scope === scope || p.scope === 'shared');
}

export async function createImportMappingPresetSupabase(
  actor: UserAccount,
  input: {
    name: string;
    scope: ImportPresetScope;
    description?: string;
    mappings: ImportColumnMappingItem[];
    customFields?: ImportDestinationField[];
  },
): Promise<ImportMappingPreset> {
  const supabase = await createSupabaseServerClient();
  const id = makeUid('imp-preset');
  const { data, error } = await supabase
    .from('import_mapping_presets')
    .insert({
      id,
      name: input.name.trim(),
      scope: input.scope,
      description: input.description?.trim() ?? null,
      mappings: input.mappings as unknown as Json,
      custom_fields: (input.customFields ?? []) as unknown as Json,
      created_by_id: actor.id,
      created_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed to save mapping preset.');

  return {
    id: data.id,
    name: data.name,
    scope: data.scope as ImportPresetScope,
    description: data.description ?? undefined,
    mappings: (data.mappings as unknown as ImportColumnMappingItem[]) ?? [],
    customFields: (data.custom_fields as unknown as ImportDestinationField[]) ?? [],
    createdById: data.created_by_id ?? undefined,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function updateImportMappingPresetSupabase(
  id: string,
  input: {
    name?: string;
    scope?: ImportPresetScope;
    description?: string;
    mappings?: ImportColumnMappingItem[];
    customFields?: ImportDestinationField[];
  },
): Promise<ImportMappingPreset | null> {
  const supabase = await createSupabaseServerClient();
  const payload: Database['public']['Tables']['import_mapping_presets']['Update'] = {
    updated_at: new Date().toISOString(),
  };
  if (input.name !== undefined) payload.name = input.name.trim();
  if (input.scope !== undefined) payload.scope = input.scope;
  if (input.description !== undefined) payload.description = input.description.trim();
  if (input.mappings !== undefined) payload.mappings = input.mappings as unknown as Json;
  if (input.customFields !== undefined) payload.custom_fields = input.customFields as unknown as Json;

  const { data } = await supabase
    .from('import_mapping_presets')
    .update(payload)
    .eq('id', id)
    .select('*')
    .maybeSingle();
  if (!data) return null;

  return {
    id: data.id,
    name: data.name,
    scope: data.scope as ImportPresetScope,
    description: data.description ?? undefined,
    mappings: (data.mappings as unknown as ImportColumnMappingItem[]) ?? [],
    customFields: (data.custom_fields as unknown as ImportDestinationField[]) ?? [],
    createdById: data.created_by_id ?? undefined,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function deleteImportMappingPresetSupabase(id: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from('import_mapping_presets').delete().eq('id', id);
  return !error;
}

export async function recordImportJobInSupabase(
  actor: UserAccount,
  input: {
    scope: ImportPresetScope;
    fileName: string;
    worksheetName: string;
    summary: ImportValidationSummary;
  },
): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const jobId = makeUid('imp-job');
  const { error } = await supabase.from('import_jobs').insert({
    id: jobId,
    scope: input.scope,
    file_name: input.fileName,
    worksheet_name: input.worksheetName,
    total_rows: input.summary.totalRows,
    valid_rows: input.summary.validRows,
    invalid_rows: input.summary.invalidRows,
    duplicate_rows: input.summary.duplicateRows,
    created_by_id: actor.id,
    created_by_name: actor.name,
  });
  if (error) throw new Error(error.message);

  if (input.summary.validRecords.length > 0) {
    await supabase.from('import_job_rows').insert(
      input.summary.validRecords.slice(0, 500).map((rec) => ({
        id: makeUid('irow'),
        job_id: jobId,
        row_number: rec.rowNumber,
        status: 'valid',
        payload: rec as unknown as Json,
      })),
    );
  }
  return jobId;
}

export async function listBulkMailColumnTemplatesSupabase(): Promise<BulkMailColumnTemplate[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('bulk_mail_column_templates')
    .select('*')
    .order('updated_at', { ascending: false });

  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description ?? undefined,
    columns: (r.columns as unknown as BulkMailColumnConfigField[]) ?? [],
    createdById: r.created_by_id ?? undefined,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function saveBulkMailColumnTemplateSupabase(
  input: {
    id?: string;
    name: string;
    description?: string;
    columns: BulkMailColumnConfigField[];
  },
  actor: UserAccount,
): Promise<BulkMailColumnTemplate> {
  const supabase = await createSupabaseServerClient();
  const id = input.id?.trim() || makeUid('bmct');
  const { data, error } = await supabase
    .from('bulk_mail_column_templates')
    .upsert({
      id,
      name: input.name.trim(),
      description: input.description?.trim() ?? null,
      columns: input.columns as unknown as Json,
      created_by_id: actor.id,
      created_by_name: actor.name,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed to save column template.');

  return {
    id: data.id,
    name: data.name,
    description: data.description ?? undefined,
    columns: (data.columns as unknown as BulkMailColumnConfigField[]) ?? [],
    createdById: data.created_by_id ?? undefined,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function deleteBulkMailColumnTemplateSupabase(id: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from('bulk_mail_column_templates').delete().eq('id', id);
  return !error;
}

export async function listEmailDispatchBatchesSupabase(
  limit = 25,
): Promise<EmailDispatchBatch[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from('email_dispatch_batches')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  return (data ?? []).map((r) => ({
    id: r.id,
    subjectTemplate: r.subject_template,
    bodyTemplate: r.body_template,
    audienceSummary: r.audience_summary,
    totalRecipients: r.total_recipients,
    sentCount: r.sent_count,
    failedCount: r.failed_count,
    queuedCount: r.queued_count,
    status: r.status as EmailDispatchBatch['status'],
    deliveryMode: r.delivery_mode as EmailDispatchBatch['deliveryMode'],
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getEmailDispatchBatchWithItemsSupabase(
  batchId: string,
): Promise<{ batch: EmailDispatchBatch; items: EmailDispatchItem[] } | null> {
  const supabase = await createSupabaseServerClient();
  const [batchRes, itemsRes] = await Promise.all([
    supabase.from('email_dispatch_batches').select('*').eq('id', batchId).maybeSingle(),
    supabase.from('email_dispatch_items').select('*').eq('batch_id', batchId),
  ]);
  if (!batchRes.data) return null;
  const r = batchRes.data;
  return {
    batch: {
      id: r.id,
      subjectTemplate: r.subject_template,
      bodyTemplate: r.body_template,
      audienceSummary: r.audience_summary,
      totalRecipients: r.total_recipients,
      sentCount: r.sent_count,
      failedCount: r.failed_count,
      queuedCount: r.queued_count,
      status: r.status as EmailDispatchBatch['status'],
      deliveryMode: r.delivery_mode as EmailDispatchBatch['deliveryMode'],
      createdByName: r.created_by_name,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    },
    items: (itemsRes.data ?? []).map((i) => ({
      id: i.id,
      batchId: i.batch_id,
      recipientName: i.recipient_name,
      recipientEmail: i.recipient_email,
      renderedSubject: i.rendered_subject,
      renderedBody: i.rendered_body,
      status: i.status as EmailDispatchItem['status'],
      errorMessage: i.error_message ?? undefined,
      retryCount: i.retry_count,
      lastAttemptAt: i.last_attempt_at,
    })),
  };
}

export async function createAndDispatchPersonalizedEmailBatchSupabase(
  input: {
    subjectTemplate: string;
    bodyTemplate: string;
    audienceSummary: string;
    records: ImportMappedRecord[];
    attachments?: EmailAttachmentMeta[];
    ignoreUnmappedWarnings?: boolean;
  },
  actor: UserAccount,
): Promise<{
  batch: EmailDispatchBatch;
  missingPlaceholders: string[];
  deliveryNote: string;
}> {
  if (!input.subjectTemplate.trim() || !input.bodyTemplate.trim()) {
    throw new Error('Subject and body templates are required.');
  }

  const missingPlaceholders = findMissingPlaceholdersInRecords(
    [input.subjectTemplate, input.bodyTemplate],
    input.records,
  );
  if (missingPlaceholders.length > 0 && !input.ignoreUnmappedWarnings) {
    throw new Error(
      `Missing placeholder values detected for: ${missingPlaceholders.join(', ')}.`,
    );
  }

  const state = await loadSupabaseBuildXState(actor);
  const relayAttachments = await loadAttachmentPayloadsForRelay(input.attachments);
  const itemsPrepared = input.records.map((rec) => {
    const vars = buildRecordPlaceholderMap(rec);
    return {
      id: makeUid('editem'),
      recipientName: rec.name || rec.email,
      recipientEmail: rec.email,
      renderedSubject: renderPersonalizedTemplate(input.subjectTemplate, vars),
      renderedBody: renderPersonalizedTemplate(input.bodyTemplate, vars),
      rec,
    };
  });

  const relayRes = await dispatchPersonalizedEmailItems(
    itemsPrepared.map((i) => ({
      recipientName: i.recipientName,
      recipientEmail: i.recipientEmail,
      subject: i.renderedSubject,
      text: i.renderedBody,
      attachments: relayAttachments,
    })),
    state.settings.email,
  );

  const sentCount = relayRes.outcomes.filter((r) => r.status === 'Sent').length;
  const queuedCount = relayRes.outcomes.filter((r) => r.status === 'Queued').length;
  const failedCount = relayRes.outcomes.filter((r) => r.status === 'Failed').length;
  const batchStatus: EmailDispatchBatch['status'] =
    failedCount > 0 && sentCount + queuedCount === 0
      ? 'Failed'
      : failedCount > 0
        ? 'Partial Failure'
        : queuedCount > 0
          ? 'Pending'
          : 'Completed';

  const supabase = await createSupabaseServerClient();
  const batchId = makeUid('ebatch');
  const { data: batchRow, error } = await supabase
    .from('email_dispatch_batches')
    .insert({
      id: batchId,
      subject_template: input.subjectTemplate.trim(),
      body_template: input.bodyTemplate.trim(),
      audience_summary: input.audienceSummary.trim(),
      total_recipients: itemsPrepared.length,
      sent_count: sentCount,
      failed_count: failedCount,
      queued_count: queuedCount,
      status: batchStatus,
      delivery_mode: relayRes.deliveryMode,
      created_by_name: actor.name,
    })
    .select('*')
    .single();
  if (error || !batchRow) throw new Error(error?.message || 'Batch log failed.');

  const itemInserts = itemsPrepared.map((it, idx) => {
    const r = relayRes.outcomes[idx];
    return {
      id: it.id,
      batch_id: batchId,
      recipient_name: it.recipientName,
      recipient_email: it.recipientEmail,
      rendered_subject: it.renderedSubject,
      rendered_body: it.renderedBody,
      status: r?.status ?? 'Queued',
      error_message: r?.error ?? null,
      retry_count: 0,
    };
  });

  await supabase.from('email_dispatch_items').insert(itemInserts);

  await recordPersonalizedEmailBatchLogInSupabaseAction({
    actorUser: actor,
    subject: input.subjectTemplate,
    audienceSummary: input.audienceSummary,
    recipients: input.records.map((r) => ({
      name: r.name,
      email: r.email,
      departmentCode: r.department,
    })),
    bodyPreview: itemsPrepared[0]?.renderedBody ?? input.bodyTemplate,
    deliveryMode: relayRes.deliveryMode,
    auditSummary: `Dispatched personalized batch (${sentCount} sent, ${queuedCount} queued, ${failedCount} failed)`,
    attachments: input.attachments,
  });

  return {
    batch: {
      id: batchRow.id,
      subjectTemplate: batchRow.subject_template,
      bodyTemplate: batchRow.body_template,
      audienceSummary: batchRow.audience_summary,
      totalRecipients: batchRow.total_recipients,
      sentCount: batchRow.sent_count,
      failedCount: batchRow.failed_count,
      queuedCount: batchRow.queued_count,
      status: batchRow.status as EmailDispatchBatch['status'],
      deliveryMode: batchRow.delivery_mode as EmailDispatchBatch['deliveryMode'],
      createdByName: batchRow.created_by_name,
      createdAt: batchRow.created_at,
      updatedAt: batchRow.updated_at,
    },
    missingPlaceholders,
    deliveryNote: relayRes.note,
  };
}

export async function retryFailedEmailBatchItemsSupabase(
  batchId: string,
  actor: UserAccount,
  options?: { includeQueued?: boolean },
): Promise<{
  batch: EmailDispatchBatch;
  retriedCount: number;
  deliveryNote: string;
} | null> {
  const existing = await getEmailDispatchBatchWithItemsSupabase(batchId);
  if (!existing) return null;

  const toRetry = existing.items.filter(
    (i) => i.status === 'Failed' || (options?.includeQueued && i.status === 'Queued'),
  );
  if (toRetry.length === 0) {
    return {
      batch: existing.batch,
      retriedCount: 0,
      deliveryNote: 'No failed or queued items required retry.',
    };
  }

  const state = await loadSupabaseBuildXState(actor);
  const relayRes = await dispatchPersonalizedEmailItems(
    toRetry.map((i) => ({
      recipientName: i.recipientName,
      recipientEmail: i.recipientEmail,
      subject: i.renderedSubject,
      text: i.renderedBody,
    })),
    state.settings.email,
  );

  const supabase = await createSupabaseServerClient();
  for (let idx = 0; idx < toRetry.length; idx++) {
    const item = toRetry[idx];
    const res = relayRes.outcomes[idx];
    await supabase
      .from('email_dispatch_items')
      .update({
        status: res?.status ?? 'Queued',
        error_message: res?.error ?? null,
        retry_count: item.retryCount + 1,
        last_attempt_at: new Date().toISOString(),
      })
      .eq('id', item.id);
  }

  const refreshed = await getEmailDispatchBatchWithItemsSupabase(batchId);
  if (!refreshed) return null;

  const sentCount = refreshed.items.filter((i) => i.status === 'Sent').length;
  const queuedCount = refreshed.items.filter((i) => i.status === 'Queued').length;
  const failedCount = refreshed.items.filter((i) => i.status === 'Failed').length;
  const status: EmailDispatchBatch['status'] =
    failedCount > 0 && sentCount + queuedCount === 0
      ? 'Failed'
      : failedCount > 0
        ? 'Partial Failure'
        : queuedCount > 0
          ? 'Pending'
          : 'Completed';

  await supabase
    .from('email_dispatch_batches')
    .update({
      sent_count: sentCount,
      failed_count: failedCount,
      queued_count: queuedCount,
      status,
      delivery_mode: relayRes.deliveryMode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', batchId);

  return {
    batch: {
      ...refreshed.batch,
      sentCount,
      failedCount,
      queuedCount,
      status,
      deliveryMode: relayRes.deliveryMode,
    },
    retriedCount: toRetry.length,
    deliveryNote: relayRes.note,
  };
}
