import { getDb } from '@/lib/db';
import { formatNowTimestamp } from '@/lib/server-store';
import type {
  ImportColumnMappingItem,
  ImportDestinationField,
  ImportMappingPreset,
  ImportPresetScope,
  ImportValidationSummary,
  UserAccount,
} from '@/types/buildx';

function mapPresetRow(row: Record<string, unknown>): ImportMappingPreset {
  return {
    id: String(row.id),
    name: String(row.name),
    scope: row.scope as ImportPresetScope,
    description: row.description ? String(row.description) : undefined,
    mappings: JSON.parse(String(row.mappings_json)) as ImportColumnMappingItem[],
    customFields: JSON.parse(String(row.custom_fields_json)) as ImportDestinationField[],
    createdById: row.created_by_id ? String(row.created_by_id) : undefined,
    createdByName: String(row.created_by_name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listImportMappingPresets(scope?: ImportPresetScope): ImportMappingPreset[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM import_mapping_presets ORDER BY updated_at DESC, name ASC')
    .all() as Array<Record<string, unknown>>;
  const mapped = rows.map(mapPresetRow);
  if (!scope || scope === 'shared') return mapped;
  return mapped.filter((p) => p.scope === scope || p.scope === 'shared');
}

export function createImportMappingPreset(
  actor: UserAccount,
  input: {
    name: string;
    scope: ImportPresetScope;
    description?: string;
    mappings: ImportColumnMappingItem[];
    customFields?: ImportDestinationField[];
  },
): ImportMappingPreset {
  const db = getDb();
  const id = `imp-preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const stamp = formatNowTimestamp();

  db.prepare(`
    INSERT INTO import_mapping_presets (
      id, name, scope, description, mappings_json, custom_fields_json,
      created_by_id, created_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    input.scope,
    input.description?.trim() || null,
    JSON.stringify(input.mappings),
    JSON.stringify(input.customFields ?? []),
    actor.id,
    actor.name,
    stamp,
    stamp,
  );

  return {
    id,
    name: input.name.trim(),
    scope: input.scope,
    description: input.description?.trim() || undefined,
    mappings: input.mappings,
    customFields: input.customFields ?? [],
    createdById: actor.id,
    createdByName: actor.name,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function updateImportMappingPreset(
  id: string,
  input: {
    name?: string;
    scope?: ImportPresetScope;
    description?: string;
    mappings?: ImportColumnMappingItem[];
    customFields?: ImportDestinationField[];
  },
): ImportMappingPreset | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM import_mapping_presets WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;

  const current = mapPresetRow(row);
  const stamp = formatNowTimestamp();
  const nextName = input.name?.trim() || current.name;
  const nextScope = input.scope ?? current.scope;
  const nextDesc = input.description !== undefined ? input.description.trim() : current.description;
  const nextMappings = input.mappings ?? current.mappings;
  const nextCustomFields = input.customFields ?? current.customFields;

  db.prepare(`
    UPDATE import_mapping_presets
    SET name = ?, scope = ?, description = ?, mappings_json = ?, custom_fields_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextName,
    nextScope,
    nextDesc ?? null,
    JSON.stringify(nextMappings),
    JSON.stringify(nextCustomFields),
    stamp,
    id,
  );

  return {
    ...current,
    name: nextName,
    scope: nextScope,
    description: nextDesc,
    mappings: nextMappings,
    customFields: nextCustomFields,
    updatedAt: stamp,
  };
}

export function deleteImportMappingPreset(id: string): boolean {
  const db = getDb();
  const result = db.prepare('DELETE FROM import_mapping_presets WHERE id = ?').run(id);
  return result.changes > 0;
}

export function recordImportJobInDb(
  actor: UserAccount,
  input: {
    scope: ImportPresetScope;
    fileName: string;
    worksheetName: string;
    summary: ImportValidationSummary;
  },
): string {
  const db = getDb();
  const jobId = `imp-job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const stamp = formatNowTimestamp();

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      INSERT INTO import_jobs (
        id, scope, file_name, worksheet_name, total_rows, valid_rows,
        invalid_rows, duplicate_rows, created_by_id, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      jobId,
      input.scope,
      input.fileName,
      input.worksheetName,
      input.summary.totalRows,
      input.summary.validRows,
      input.summary.invalidRows,
      input.summary.duplicateRows,
      actor.id,
      actor.name,
      stamp,
    );

    const insertRow = db.prepare(`
      INSERT INTO import_job_rows (id, job_id, row_number, status, error_message, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const rec of input.summary.validRecords.slice(0, 1000)) {
      insertRow.run(
        `${jobId}-v-${rec.rowNumber}`,
        jobId,
        rec.rowNumber,
        'valid',
        null,
        JSON.stringify(rec),
      );
    }
    for (const err of input.summary.issues.slice(0, 500)) {
      insertRow.run(
        `${jobId}-e-${err.rowNumber}-${Math.random().toString(36).slice(2, 6)}`,
        jobId,
        err.rowNumber,
        err.type,
        err.message,
        JSON.stringify(err.rawRow),
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return jobId;
}
