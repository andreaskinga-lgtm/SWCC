import type Database from 'better-sqlite3';
import { assessmentMigration } from './assessment-migration.js';
import { goalsMigration } from './goals-migration.js';
import { reviewManualZoomMigration, reviewMigration, reviewSizingMigration, reviewZoomMigration } from './review-migration.js';
import { activitiesMigration } from './activities-migration.js';
import { evidenceMigration } from './evidence-migration.js';
import { completionMigration } from './completion-migration.js';
import { evidenceNamesMigration } from './evidence-names-migration.js';

export const SCHEMA_VERSION = 12;
const migrations = [
  `
  CREATE TABLE year_packages (
    id TEXT PRIMARY KEY,
    year INTEGER NOT NULL UNIQUE CHECK(year BETWEEN 1 AND 9999),
    source_set_id TEXT NOT NULL,
    assessment_date TEXT NOT NULL,
    plan_date TEXT NOT NULL,
    strengths TEXT NOT NULL DEFAULT '',
    peer_feedback TEXT NOT NULL DEFAULT '',
    learning_needs TEXT NOT NULL DEFAULT '',
    content_revision INTEGER NOT NULL DEFAULT 0 CHECK(content_revision >= 0),
    assessment_revision INTEGER NOT NULL DEFAULT 0 CHECK(assessment_revision >= 0),
    plan_revision INTEGER NOT NULL DEFAULT 0 CHECK(plan_revision >= 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE app_metadata (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    selected_package_id TEXT REFERENCES year_packages(id) ON DELETE SET NULL,
    data_revision INTEGER NOT NULL DEFAULT 0 CHECK(data_revision >= 0),
    acknowledged_at TEXT,
    last_backup_at TEXT,
    last_backup_revision INTEGER
  );
  INSERT INTO app_metadata(id) VALUES(1);
  CREATE TABLE reference_counters (
    package_id TEXT NOT NULL REFERENCES year_packages(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('G', 'A', 'E')),
    next_number INTEGER NOT NULL DEFAULT 1 CHECK(next_number > 0),
    PRIMARY KEY(package_id, kind)
  );
  `,
  assessmentMigration,
  goalsMigration,
  reviewMigration,
  activitiesMigration,
  evidenceMigration,
  completionMigration,
  evidenceNamesMigration,
  reviewZoomMigration(50),
  reviewZoomMigration(25),
  reviewSizingMigration,
  reviewManualZoomMigration,
];

export function migrate(db: Database.Database, targetVersion = SCHEMA_VERSION) {
  if (!Number.isInteger(targetVersion) || targetVersion < 1 || targetVersion > SCHEMA_VERSION)
    throw new Error(`Unsupported migration target schema ${targetVersion}.`);
  let version = db.pragma('user_version', { simple: true }) as number;
  if (version > targetVersion) throw new Error(`Dataset schema ${version} is newer than supported schema ${targetVersion}. Install a compatible SWCC build. Existing records were not replaced.`);
  if (version === targetVersion) return;
  db.transaction(() => {
    // Ticket 06's parallel build used version 2 for review, before assessment/goals merged.
    if (version === 2) {
      const hasTable = (name: string) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
      const reviewColumn = (db.pragma('table_info(year_packages)') as { name: string }[]).some(column => column.name === 'review_revision');
      if (hasTable('review_states') || hasTable('review_visits') || reviewColumn) {
        if (!hasTable('review_states') || !hasTable('review_visits') || !reviewColumn
          || hasTable('annual_standards') || hasTable('learning_goals')) {
          throw new Error('Dataset schema 2 has an unrecognized migration layout. Preserve the dataset and recover with a compatible SWCC build.');
        }
        if (targetVersion < 4) throw new Error('Parallel review datasets require integrated schema 4 or later.');
        db.exec(assessmentMigration);
        db.exec(goalsMigration);
        version = 4;
        db.pragma(`user_version = ${version}`);
      }
    }
    for (let index = version; index < targetVersion; index++) {
      const migration = migrations[index];
      if (typeof migration === 'string') db.exec(migration);
      else migration(db);
      db.pragma(`user_version = ${index + 1}`);
    }
  })();
}
