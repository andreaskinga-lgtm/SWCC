import { afterEach, expect, test } from 'vitest';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openApplication } from '../src/main/data/application.js';
import type { Result } from '../src/shared/application.js';
import Database from 'better-sqlite3';
import { DraftSession } from '../src/renderer/draft-session.js';

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
const roots: string[] = [];
const apps: ReturnType<typeof openApplication>[] = [];
afterEach(() => {
  apps.splice(0).forEach(app => app.close());
  roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true }));
});
function storage() {
  const root = resolve('.work', `activities-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  return root;
}
function open(root = storage()) {
  const app = openApplication(root, { today: () => '2026-10-31' });
  apps.push(app);
  return app.operations;
}

test('one activity supports two goals with one evidence and reflection record after restart', async () => {
  const root = storage();
  const operations = open(root);
  let pkg = value(await operations.createYear(2024));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Reflective supervision' }));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Trauma-informed practice' }));
  const goalIds = pkg.goals.map(goal => goal.id);
  const assessmentRevision = pkg.assessmentRevision;
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision,
    title: 'Shared consultation', goalIds,
    evidenceDescription: 'Consultation notes at https://example.org/notes', applicationToPractice: 'Changed my consultation approach.',
  }));
  expect(pkg.activities).toHaveLength(1);
  expect(pkg.activities[0]).toMatchObject({
    ref: 'A1', goalIds,
    evidenceDescription: 'Consultation notes at https://example.org/notes', applicationToPractice: 'Changed my consultation approach.',
  });
  for (const removed of ['description', 'status', 'completionDate', 'evidenceLinks']) {
    expect(pkg.activities[0]).not.toHaveProperty(removed);
  }

  expect(pkg.assessmentRevision).toBe(assessmentRevision);
  const other = value(await operations.createYear(2025));
  expect(await operations.updateActivity({
    packageId: other.id, expectedRevision: other.contentRevision, activityId: pkg.activities[0].id, title: 'Wrong year',
  })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  expect(await operations.createActivity({
    packageId: other.id, expectedRevision: other.contentRevision, title: 'Wrong links', goalIds,
  })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  expect(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: pkg.activities[0].id, goalIds: [goalIds[0], goalIds[0]],
  })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  value(await operations.openYear(pkg.id));
  apps.pop()!.close();
  const reopened = value(await open(root).getState()).selectedPackage!;
  expect(reopened.activities).toEqual(pkg.activities);
});

test('upgrading legacy activities retains reflection, notes, attachments and goal links without migrating separate links', async () => {
  const root = storage();
  const source = resolve(root, 'notes.txt');
  writeFileSync(source, 'Original attachment');
  const app = openApplication(root, {}, undefined, { chooseFile: async () => source });
  apps.push(app);
  const operations = app.operations;
  let pkg = value(await operations.createYear(2024));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Learning goal' }));
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Reading', goalIds: [pkg.goals[0].id],
    applicationToPractice: 'Retained practice reflection', evidenceDescription: 'Retained notes https://example.org/retained',
  }));
  const activityId = pkg.activities[0].id;
  const imported = value(await operations.importEvidence({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId,
  }));
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  pkg = imported.package;
  apps.pop()!.close();
  const fixture = new Database(resolve(root, 'dataset/database.sqlite'));
  try {
    fixture.prepare(`UPDATE learning_activities SET description = ?, status = 'Completed', completion_date = ?,
      evidence_links = ? WHERE id = ?`).run('Discarded description', '2023-12-30', '["https://example.org/discarded"]', activityId);
  } finally { fixture.close(); }
  const reopened = open(root);
  expect(value(await reopened.getState()).selectedPackage?.activities).toEqual(pkg.activities);
  expect(value(await reopened.getEvidence(pkg.id))).toEqual([imported.attachment]);
  const managedDirectory = resolve(root, 'dataset/evidence/2024');
  expect(readFileSync(resolve(managedDirectory, readdirSync(managedDirectory)[0]), 'utf8')).toBe('Original attachment');
  expect(value(await reopened.getPlanReadiness(pkg.id))).toEqual({ ready: true, missing: [] });
  pkg = value(await reopened.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId, applicationToPractice: 'Updated retained reflection',
  }));
  expect(pkg.activities[0]).toMatchObject({
    applicationToPractice: 'Updated retained reflection', evidenceDescription: 'Retained notes https://example.org/retained',
    goalIds: [pkg.goals[0].id],
  });
});

test('failed activity saves retain editable reflection and notes until retry succeeds', async () => {
  const root = storage();
  const app = openApplication(root, { today: () => '2026-10-31' });
  apps.push(app);
  let pkg = value(await app.operations.createYear(2024));
  pkg = value(await app.operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Original activity',
  }));
  const activityId = pkg.activities[0].id;
  const fixture = new Database(resolve(root, 'dataset/database.sqlite'));
  fixture.exec(`CREATE TRIGGER simulate_activity_write_failure BEFORE UPDATE ON learning_activities BEGIN SELECT RAISE(FAIL, 'disk full'); END`);
  const session = new DraftSession(app.operations);
  session.open(pkg);

  try {
    session.editActivity(activityId, { title: 'Retained activity title' });
    await expect(session.flush()).rejects.toThrow('disk full');
    expect(session.getSnapshot()).toMatchObject({
      status: 'Not saved',
      error: expect.stringContaining('disk full'),
      record: { activities: [{ title: 'Retained activity title' }] },
    });

    session.editActivity(activityId, { applicationToPractice: 'Retained reflection', evidenceDescription: 'https://example.org/notes' });
    await expect(session.flush()).rejects.toThrow('disk full');
    expect(session.getSnapshot()).toMatchObject({
      status: 'Not saved',
      error: expect.stringContaining('disk full'),
      record: { activities: [{ title: 'Retained activity title', applicationToPractice: 'Retained reflection', evidenceDescription: 'https://example.org/notes' }] },
    });
    expect(value(await app.operations.getState()).selectedPackage?.activities[0])
      .toMatchObject({ title: 'Original activity', applicationToPractice: '', evidenceDescription: '' });

    fixture.exec('DROP TRIGGER simulate_activity_write_failure');
    await session.retry();
    expect(session.getSnapshot()).toMatchObject({
      status: 'Saved',
      error: null,
      record: { activities: [{ title: 'Retained activity title', applicationToPractice: 'Retained reflection', evidenceDescription: 'https://example.org/notes' }] },
    });
    expect(value(await app.operations.getState()).selectedPackage?.activities[0])
      .toMatchObject({ title: 'Retained activity title', applicationToPractice: 'Retained reflection', evidenceDescription: 'https://example.org/notes' });
  } finally {
    fixture.close();
  }
});

test('creating a goal during activity entry atomically links the shared goal without reusing references', async () => {
  const operations = open();
  let pkg = value(await operations.createYear(2024));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Retired goal' }));
  pkg = value(await operations.deleteGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, goalId: pkg.goals[0].id, confirmed: true }));
  pkg = value(await operations.createActivity({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Consultation' }));
  const before = pkg;
  pkg = value(await operations.createGoal({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Inline goal', activityId: pkg.activities[0].id,
  }));
  expect(pkg.goals).toHaveLength(1);
  expect(pkg.goals[0]).toMatchObject({ ref: 'G2', title: 'Inline goal' });
  expect(pkg.activities[0].goalIds).toEqual([pkg.goals[0].id]);
  expect(pkg.assessmentRevision).toBe(before.assessmentRevision + 1);
  expect(pkg.planRevision).toBe(before.planRevision + 1);
  expect(value(await operations.openYear(pkg.id)).goals).toEqual(pkg.goals);
  pkg = value(await operations.deleteGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, goalId: pkg.goals[0].id, confirmed: true }));
  expect(pkg.activities[0]).toMatchObject({ title: 'Consultation', goalIds: [] });
});

test('Step 3 requires all linked content, but supplementary activities do not block readiness', async () => {
  const operations = open();
  let pkg = value(await operations.createYear(2024));
  expect(value(await operations.getPlanReadiness(pkg.id)).missing).toContain('Add at least one learning goal.');
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Supervision' }));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Practice' }));
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Shared consultation', goalIds: pkg.goals.map(goal => goal.id),
  }));
  expect(value(await operations.getPlanReadiness(pkg.id)).missing).toEqual([
    'A1 needs evidence notes or a readable evidence file.', 'A1 needs an application-to-practice reflection.',
  ]);
  const sharedId = pkg.activities[0].id;
  pkg = value(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: sharedId,
    evidenceDescription: 'Consultation notes', applicationToPractice: 'I changed my approach.',
  }));
  expect(value(await operations.getPlanReadiness(pkg.id))).toEqual({ ready: true, missing: [] });
  pkg = value(await operations.createActivity({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Supplementary reading' }));
  expect(value(await operations.getPlanReadiness(pkg.id)).ready).toBe(true);
  const supplementaryId = pkg.activities[1].id;
  pkg = value(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: supplementaryId, goalIds: [pkg.goals[0].id],
  }));
  expect(value(await operations.getPlanReadiness(pkg.id)).missing).toEqual([
    'A2 needs evidence notes or a readable evidence file.', 'A2 needs an application-to-practice reflection.',
  ]);
  pkg = value(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: supplementaryId, goalIds: [], title: 'Still editable',
  }));
  expect(value(await operations.getPlanReadiness(pkg.id)).ready).toBe(true);
  pkg = value(await operations.saveDraft({ packageId: pkg.id, expectedRevision: pkg.contentRevision, draft: {
    assessmentDate: pkg.assessmentDate, planDate: '', strengths: '', peerFeedback: '', learningNeeds: '', annualStandards: [],
  } }));
  expect(value(await operations.getPlanReadiness(pkg.id)).missing).toEqual(['Enter a valid plan date.']);
});

test('activity edits change only Step 3 revisions; no-op relationships and invalid creation preserve saved work', async () => {
  const operations = open();
  let pkg = value(await operations.createYear(2024));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'First goal' }));
  pkg = value(await operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Second goal' }));
  for (const invalid of [
    { title: ' ' }, { title: 'Removed description', description: 'No longer supported' },
    { title: 'Removed state', status: 'Completed' }, { title: 'Removed date', completionDate: '2024-06-15' },
    { title: 'Removed links', evidenceLinks: ['https://example.org/notes'] },
  ]) {
    expect(await operations.createActivity({
      packageId: pkg.id, expectedRevision: pkg.contentRevision, ...invalid,
    } as Parameters<typeof operations.createActivity>[0])).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  }
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'One activity', goalIds: pkg.goals.map(goal => goal.id),
  }));
  expect(pkg.activities[0].ref).toBe('A1');
  const assessmentRevision = pkg.assessmentRevision;
  const reviewRevision = pkg.reviewRevision;
  const activityId = pkg.activities[0].id;
  const edits = [
    { title: 'Renamed activity' }, { evidenceDescription: 'Evidence notes' },
    { applicationToPractice: 'Application reflection' },
    { goalIds: [pkg.goals[0].id] },
  ] as const;
  for (const patch of edits) {
    const before = pkg;
    pkg = value(await operations.updateActivity({
      packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId, ...patch,
    } as Parameters<typeof operations.updateActivity>[0]));
    expect(pkg).toMatchObject({
      contentRevision: before.contentRevision + 1, planRevision: before.planRevision + 1, assessmentRevision, reviewRevision,
    });
  }
  pkg = value(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId, goalIds: pkg.goals.map(goal => goal.id),
  }));
  const revision = pkg.contentRevision;
  pkg = value(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId, goalIds: pkg.goals.map(goal => goal.id).reverse(),
  }));
  expect(pkg.contentRevision).toBe(revision);
  expect(await operations.updateActivity({
    packageId: pkg.id, expectedRevision: revision - 1, activityId, title: 'Stale edit',
  })).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  expect(value(await operations.openYear(pkg.id)).activities[0].title).toBe('Renamed activity');
});
