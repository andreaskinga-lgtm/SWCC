import type Database from 'better-sqlite3';
import { assignEvidenceName } from './evidence-names.js';

export function evidenceNamesMigration(db: Database.Database) {
  try {
    const rows = db.prepare(`SELECT id, package_id AS packageId, original_filename AS name, type
      FROM evidence_attachments ORDER BY package_id, reference_number, id`).all() as
      { id: string; packageId: string; name: string; type: string }[];
    const reserved = new Map<string, Set<string>>();
    for (const row of rows) {
      const names = reserved.get(row.packageId) ?? new Set<string>();
      names.add(assignEvidenceName(row.name, row.type, new Set()).toLowerCase());
      reserved.set(row.packageId, names);
    }
    const assigned = new Map<string, Set<string>>();
    const changed = new Set<string>();
    const update = db.prepare('UPDATE evidence_attachments SET original_filename = ? WHERE id = ?');
    for (const row of rows) {
      const names = assigned.get(row.packageId) ?? new Set<string>();
      const normalized = assignEvidenceName(row.name, row.type, new Set());
      // Keep later, already-occupied suffixes available to their original owners.
      const name = names.has(normalized.toLowerCase())
        ? assignEvidenceName(normalized, row.type, reserved.get(row.packageId)!) : normalized;
      names.add(name.toLowerCase());
      reserved.get(row.packageId)!.add(name.toLowerCase());
      assigned.set(row.packageId, names);
      if (name !== row.name) {
        update.run(name, row.id);
        changed.add(row.packageId);
      }
    }
    for (const packageId of changed) {
      db.prepare(`UPDATE year_packages SET content_revision = content_revision + 1,
        plan_revision = plan_revision + 1 WHERE id = ?`).run(packageId);
    }
    if (changed.size) db.prepare('UPDATE app_metadata SET data_revision = data_revision + ? WHERE id = 1').run(changed.size);
  } catch (error) {
    throw new Error(`Evidence filenames could not be assigned. All existing evidence records and files are preserved. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
