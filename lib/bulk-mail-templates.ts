import crypto from 'node:crypto';
import { getDb, seedOrganizationV2Upgrade } from '@/lib/db';
import { INITIAL_BUILDX_STATE } from '@/lib/seedData';
import { formatNowTimestamp } from '@/lib/server-store';
import type {
  BulkMailColumnConfigField,
  BulkMailColumnTemplate,
  UserAccount,
} from '@/types/buildx';

function ensureBulkMailColumnTemplatesSeeded(): void {
  const db = getDb();
  const cnt = db
    .prepare('SELECT COUNT(*) AS cnt FROM bulk_mail_column_templates')
    .get() as { cnt: number };
  if (cnt.cnt === 0) {
    seedOrganizationV2Upgrade(db, INITIAL_BUILDX_STATE);
  }
}

export function listBulkMailColumnTemplates(): BulkMailColumnTemplate[] {
  ensureBulkMailColumnTemplatesSeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM bulk_mail_column_templates ORDER BY updated_at DESC, name ASC')
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    let cols: BulkMailColumnConfigField[] = [];
    try {
      cols = JSON.parse(String(r.columns_json ?? '[]')) as BulkMailColumnConfigField[];
    } catch {
      cols = [];
    }
    return {
      id: String(r.id),
      name: String(r.name),
      description: r.description ? String(r.description) : undefined,
      columns: cols.sort((a, b) => a.order - b.order),
      createdById: r.created_by_id ? String(r.created_by_id) : undefined,
      createdByName: String(r.created_by_name ?? 'Super Admin'),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });
}

export function saveBulkMailColumnTemplate(
  input: {
    id?: string;
    name: string;
    description?: string;
    columns: BulkMailColumnConfigField[];
  },
  actor: UserAccount,
): BulkMailColumnTemplate {
  ensureBulkMailColumnTemplatesSeeded();
  if (!input.name?.trim()) {
    throw new Error('Column template name is required.');
  }
  const cleanCols = (input.columns ?? [])
    .filter((c) => c.key?.trim() && c.label?.trim())
    .map((c, idx) => ({
      key: c.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      label: c.label.trim(),
      required: Boolean(c.required),
      isCustom: Boolean(c.isCustom),
      order: idx,
    }));

  if (!cleanCols.some((c) => c.key === 'email')) {
    throw new Error('A recipient Email column is required in every bulk mail template.');
  }

  const db = getDb();
  const stamp = formatNowTimestamp();

  if (input.id?.trim()) {
    const existing = db
      .prepare('SELECT id FROM bulk_mail_column_templates WHERE id = ?')
      .get(input.id.trim()) as { id: string } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE bulk_mail_column_templates
         SET name = ?, description = ?, columns_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        input.name.trim(),
        input.description?.trim() || null,
        JSON.stringify(cleanCols),
        stamp,
        existing.id,
      );
      return listBulkMailColumnTemplates().find((t) => t.id === existing.id)!;
    }
  }

  const id = `bmct-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  db.prepare(
    `INSERT INTO bulk_mail_column_templates (
      id, name, description, columns_json, created_by_id, created_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    input.description?.trim() || null,
    JSON.stringify(cleanCols),
    actor.id,
    actor.name,
    stamp,
    stamp,
  );
  return listBulkMailColumnTemplates().find((t) => t.id === id)!;
}

export function deleteBulkMailColumnTemplate(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM bulk_mail_column_templates WHERE id = ?').run(id);
  return Number(res.changes ?? 0) > 0;
}
