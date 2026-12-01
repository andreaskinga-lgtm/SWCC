import { afterEach, expect, test } from 'vitest';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { openApplication } from '../src/main/data/application.js';
import type { ApplicationOperations, Draft, Result, YearPackage } from '../src/shared/application.js';
import { REVIEW_SECTIONS } from '../src/shared/review.js';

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
  const root = resolve('.work', `completion-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  return root;
}
function open(root = storage(), file?: string) {
  const app = openApplication(root, { now: () => new Date('2026-10-31T19:00:00Z'), today: () => '2026-10-31' },
    { openExternal: async () => {}, readDocument: () => new Uint8Array() },
    { chooseFile: async () => file ?? null, openPath: async () => '' });
  apps.push(app);
  return app.operations;
}
function draft(pkg: YearPackage, patch: Partial<Draft> = {}): Draft {
  return {
    assessmentDate: pkg.assessmentDate, planDate: pkg.planDate, strengths: pkg.strengths,
    peerFeedback: pkg.peerFeedback, learningNeeds: pkg.learningNeeds, annualStandards: pkg.annualStandards,
    ...patch,
  };
}
async function save(ops: ApplicationOperations, pkg: YearPackage, patch: Partial<Draft>) {
  return value(await ops.saveDraft({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, draft: draft(pkg, patch),
  }));
}
async function readyYear(ops: ApplicationOperations, year = 2024) {
  let pkg = value(await ops.createYear(year));
  pkg = await save(ops, pkg, {
    strengths: 'Listening', learningNeeds: 'Reflective practice', annualStandards: ['principle-ii'],
  });
  pkg = value(await ops.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Reflective practice' }));
  pkg = value(await ops.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Peer consultation', goalIds: [pkg.goals[0].id],
    status: 'Completed', completionDate: '2024-06-01', evidenceDescription: 'Consultation notes',
    applicationToPractice: 'Ask reflective questions.',
  }));
  value(await ops.recordReviewVisits({
    packageId: pkg.id, pages: [...new Set([...REVIEW_SECTIONS.flatMap(section => [...section.pages]), 48])],
  }));
  value(await ops.launchReviewResources(pkg.id));
  return pkg;
}

test('all sections and annual status complete automatically without confirmations or external submission, including after restart', async () => {
  const root = storage();
  const ops = open(root);
  const pkg = await readyYear(ops);
  expect(pkg.declarationDate).toBeNull();
  expect(pkg.stepCompletions.assessment.completedAt).toBeNull();
  expect(value(await ops.getWorkflow(pkg.id))).toMatchObject({
    status: 'Complete',
    steps: { review: { status: 'Completed' }, assessment: { status: 'Completed' }, plan: { status: 'Completed' } },
  });
  expect(value(await ops.getState()).years[0].status).toBe('Complete');
  apps.pop()!.close();
  expect(value(await open(root).getWorkflow(pkg.id)).status).toBe('Complete');
});

test.each([
  ['strengths', { strengths: '' }, 'Add your strengths.'],
  ['learning needs', { learningNeeds: '' }, 'Describe your learning needs and interests.'],
  ['assessment date', { assessmentDate: '' }, 'Enter a valid assessment date.'],
  ['annual standards', { annualStandards: [] }, 'Choose at least one annual standard.'],
] satisfies [string, Partial<Draft>, string][])('removing required %s reopens assessment and restoring it completes again', async (_name, patch, missing) => {
  const ops = open();
  const pkg = await readyYear(ops);
  const other = await readyYear(ops, 2025);
  const changed = await save(ops, pkg, patch);
  expect(value(await ops.getWorkflow(pkg.id))).toMatchObject({
    status: 'In Progress', steps: { assessment: { ready: false, missing: [missing] }, plan: { status: 'Completed' }, review: { status: 'Completed' } },
  });
  expect(value(await ops.getState()).years.find(year => year.id === pkg.id)?.status).toBe('In Progress');
  expect(value(await ops.getWorkflow(other.id)).status).toBe('Complete');
  await save(ops, changed, draft(pkg));
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
});

test('optional feedback, goal descriptions, supplementary work and valid required edits do not reopen completion', async () => {
  const ops = open();
  let pkg = await readyYear(ops);
  pkg = await save(ops, pkg, { peerFeedback: 'Optional consultation', strengths: 'Updated strengths' });
  pkg = value(await ops.updateGoal({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, goalId: pkg.goals[0].id, description: 'Optional context',
  }));
  pkg = value(await ops.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Supplementary reading',
  }));
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  pkg = await save(ops, pkg, { peerFeedback: '' });
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
});

test('review still requires every mapped page and resource launch, and resets reverse completion', async () => {
  const ops = open();
  const pkg = await readyYear(ops);
  await ops.resetReviewSection({ packageId: pkg.id, sectionId: 'principle-ii' });
  expect(value(await ops.getWorkflow(pkg.id)).steps.review.ready).toBe(false);
  await ops.recordReviewVisits({ packageId: pkg.id, pages: [...REVIEW_SECTIONS.find(section => section.id === 'principle-ii')!.pages] });
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  await ops.resetReviewResources(pkg.id);
  expect(value(await ops.getWorkflow(pkg.id)).steps.review).toMatchObject({
    ready: false, missing: ['Launch Other required resources in the default browser.'],
  });
  await ops.launchReviewResources(pkg.id);
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
});

test('learning plan completion consumes shared readiness and reverses when supporting work or goals are removed', async () => {
  const ops = open();
  let pkg = await readyYear(ops);
  pkg = await save(ops, pkg, { planDate: '' });
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan).toMatchObject(value(await ops.getPlanReadiness(pkg.id)));
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan.ready).toBe(false);
  pkg = await save(ops, pkg, { planDate: '2024-06-01' });
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  pkg = value(await ops.deleteActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: pkg.activities[0].id, confirmed: true,
  }));
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan).toMatchObject(value(await ops.getPlanReadiness(pkg.id)));
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan.ready).toBe(false);
  value(await ops.deleteGoal({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, goalId: pkg.goals[0].id, confirmed: true,
  }));
  expect(value(await ops.getWorkflow(pkg.id)).steps.assessment.ready).toBe(false);
});

test('readable evidence supports completion; corrupt or missing evidence reopens the plan unless notes still supply evidence', async () => {
  const root = storage();
  const source = resolve(root, 'evidence.txt');
  writeFileSync(source, 'Retained evidence');
  const ops = open(root, source);
  let pkg = await readyYear(ops);
  pkg = value(await ops.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: pkg.activities[0].id, evidenceDescription: '',
  }));
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan.ready).toBe(false);
  const imported = value(await ops.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
  }));
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  pkg = imported.package;
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  const directory = resolve(root, 'dataset/evidence/2024');
  const managed = resolve(directory, readdirSync(directory)[0]);
  writeFileSync(managed, 'Corrupted evidence');
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan.ready).toBe(false);
  expect(value(await ops.getState()).years[0].status).toBe('In Progress');
  rmSync(managed);
  expect(value(await ops.getWorkflow(pkg.id)).steps.plan.ready).toBe(false);
  value(await ops.updateActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, activityId: pkg.activities[0].id, evidenceDescription: 'Independent notes',
  }));
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  expect(value(await ops.getState()).years[0].status).toBe('Complete');
});

test('legacy confirmations cannot complete missing content or prevent automatic completion after valid edits', async () => {
  const root = storage();
  const ops = open(root);
  let pkg = await readyYear(ops);
  const fixture = new Database(resolve(root, 'dataset/database.sqlite'));
  try {
    fixture.prepare(`INSERT INTO step_completions(package_id, step, completed_revision, completed_at)
      VALUES (?, 'assessment', ?, '2020-01-01T00:00:00Z')`).run(pkg.id, pkg.assessmentRevision);
    fixture.prepare("UPDATE year_packages SET strengths = '' WHERE id = ?").run(pkg.id);
    expect(value(await ops.getWorkflow(pkg.id)).steps.assessment.ready).toBe(false);
    expect(value(await ops.getState()).years[0].status).toBe('In Progress');
    pkg = value(await ops.openYear(pkg.id));
    await save(ops, pkg, { strengths: 'Current strengths' });
    expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  } finally { fixture.close(); }
});

test('external submission remains separate, warns for incomplete content, and persists date and recording timestamp', async () => {
  const root = storage();
  const ops = open(root);
  let pkg = value(await ops.createYear(2024));
  const request = { packageId: pkg.id, date: '2024-12-20', expectedRevision: pkg.contentRevision };
  const result = await ops.recordDeclaration(request);
  expect(result).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });
  if (!result.ok) expect(result.error.missing?.join(' ')).not.toMatch(/manual|confirm/i);
  pkg = value(await ops.recordDeclaration({ ...request, confirmIncomplete: true }));
  expect(pkg).toMatchObject({ declarationDate: '2024-12-20', declarationRecordedAt: '2026-10-31T19:00:00.000Z' });
  expect(value(await ops.getWorkflow(pkg.id))).toMatchObject({ status: 'In Progress', steps: { assessment: { ready: false } } });
  expect(await ops.recordDeclaration({
    ...request, expectedRevision: pkg.contentRevision, date: '2024-02-30', confirmIncomplete: true,
  })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  apps.pop()!.close();
  expect(value(await open(root).openYear(pkg.id))).toMatchObject({
    declarationDate: '2024-12-20', declarationRecordedAt: '2026-10-31T19:00:00.000Z',
  });
});
