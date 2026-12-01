import { afterEach, expect, test } from 'vitest';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import yauzl from 'yauzl';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Writable } from 'node:stream';
import Database from 'better-sqlite3';
import { openApplication } from '../src/main/data/application.js';
import type { Result } from '../src/shared/application.js';
import { REVIEW_SECTIONS } from '../src/shared/review.js';

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
const roots: string[] = [];
const apps: ReturnType<typeof openApplication>[] = [];
function storage() {
  const root = resolve('.work', `portfolio-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  return root;
}
const templates = {
  chooseDestination: async () => null,
  readTemplate: () => readFileSync('resources/templates/annual-forms.pdf'),
  readFont: () => readFileSync('resources/fonts/NotoSans-Regular.ttf'),
};
afterEach(() => {
  apps.splice(0).forEach(app => app.close());
  roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true }));
});
async function contents(path: string): Promise<Map<string, Buffer>> {
  return new Promise((resolveZip, reject) => {
    yauzl.open(path, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) { reject(error); return; }
      const entries = new Map<string, Buffer>();
      zip.on('error', reject);
      zip.on('entry', entry => {
        if (entries.has(entry.fileName)) { zip.close(); reject(new Error('Duplicate archive entry')); return; }
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) { zip.close(); reject(error); return; }
          const chunks: Buffer[] = [];
          stream.on('error', reject);
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => {
            entries.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => resolveZip(entries));
      zip.readEntry();
    });
  });
}

test.each(['forms', 'portfolio'] as const)('%s exports use current content without confirmation or submission dates and require affirmative draft confirmation after removal', async kind => {
  const root = storage();
  const source = resolve(root, 'evidence.txt');
  const destination = resolve(storage(), kind === 'forms' ? 'annual.pdf' : 'annual.zip');
  writeFileSync(source, 'Original evidence');
  let destinations = 0;
  const chooseDestination = async () => { destinations++; return destination; };
  const app = openApplication(root, {}, { openExternal: async () => {}, readDocument: () => new Uint8Array() },
    { chooseFile: async () => source }, { ...templates, chooseDestination }, undefined, undefined, { chooseDestination });
  apps.push(app);
  const ops = app.operations;
  let pkg = value(await ops.createYear(2024));
  pkg = value(await ops.saveDraft({
    packageId: pkg.id, expectedRevision: pkg.contentRevision,
    draft: { assessmentDate: '2024-01-20', planDate: '2024-02-01', strengths: 'Listening', peerFeedback: '',
      learningNeeds: 'Reflective supervision', annualStandards: ['code-of-ethics'] },
  }));
  pkg = value(await ops.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Reflective supervision' }));
  pkg = value(await ops.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Consultation', goalIds: [pkg.goals[0].id],
    applicationToPractice: 'Ask reflective questions',
  }));
  const imported = value(await ops.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
  }));
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  pkg = imported.package;
  value(await ops.recordReviewVisits({
    packageId: pkg.id, pages: [...new Set([...REVIEW_SECTIONS.flatMap(section => [...section.pages]), 48])],
  }));
  value(await ops.launchReviewResources(pkg.id));
  expect(pkg.declarationDate).toBeNull();
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  const exportAnnual = kind === 'forms' ? ops.exportForms : ops.exportPortfolio;
  expect(value(await exportAnnual({ packageId: pkg.id }))).toMatchObject({ cancelled: false });
  expect(destinations).toBe(1);
  if (kind === 'forms') {
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(destination)) }).promise;
    try { expect(pdf.numPages).toBe(3); }
    finally { await pdf.destroy(); }
  } else expect((await contents(destination)).has('CCP-2024-forms.pdf')).toBe(true);

  pkg = value(await ops.saveDraft({
    packageId: pkg.id, expectedRevision: pkg.contentRevision,
    draft: { assessmentDate: pkg.assessmentDate, planDate: pkg.planDate, strengths: pkg.strengths,
      peerFeedback: 'Optional edit', learningNeeds: pkg.learningNeeds, annualStandards: pkg.annualStandards },
  }));
  expect(value(await exportAnnual({ packageId: pkg.id }))).toMatchObject({ cancelled: false });
  value(await ops.removeEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, evidenceId: imported.attachment.id, expectedRevision: pkg.contentRevision,
  }));
  const blocked = await exportAnnual({ packageId: pkg.id });
  expect(blocked).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED', missing: [expect.stringMatching(/evidence/i)] } });
  if (!blocked.ok) expect(blocked.error.missing?.join(' ')).not.toMatch(/manual|submission|confirm/i);
  expect(destinations).toBe(2);
  expect(await exportAnnual({ packageId: pkg.id, confirmDraft: false } as never))
    .toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  expect(value(await exportAnnual({ packageId: pkg.id, confirmDraft: true }))).toMatchObject({ cancelled: false });
  expect(destinations).toBe(3);
});

test('annual portfolio warns for drafts and archives complete forms and original shared and supplementary evidence once', async () => {
  const root = storage();
  const destination = resolve(storage(), 'CCP-2024-portfolio.zip');
  const formsDestination = resolve(storage(), 'direct-forms.pdf');
  const source = resolve(root, 'café.txt');
  const original = Buffer.from('Original evidence — café.\n');
  writeFileSync(source, original);
  let suggested = '';
  const app = openApplication(root, { now: () => new Date('2026-10-31T12:00:00Z') }, undefined,
    { chooseFile: async () => source }, { ...templates, chooseDestination: async () => formsDestination }, undefined, undefined, {
      chooseDestination: async name => { suggested = name; return destination; },
    });

  apps.push(app);
  const operations = app.operations;
  let pkg = value(await operations.createYear(2024));
  for (const title of ['G55 First goal', 'Second goal']) pkg = value(await operations.createGoal({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title,
  }));
  const strengths = `${'Écoute attentive. '.repeat(170)}STRENGTHS-END`;
  const reflection = `A77 authored reflection.\n\n${'Apply the shared learning. '.repeat(120)}REFLECTION-END`;
  pkg = value(await operations.saveDraft({
    packageId: pkg.id, expectedRevision: pkg.contentRevision,
    draft: { assessmentDate: pkg.assessmentDate, planDate: pkg.planDate, strengths,
      peerFeedback: '', learningNeeds: '', annualStandards: [] },
  }));
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'A55 Shared workshop',
    goalIds: pkg.goals.map(goal => goal.id), applicationToPractice: reflection,
    evidenceDescription: 'E55 authored evidence.\nhttps://example.org/G99/A98/E97',
  }));
  const shared = pkg.activities[0];
  const imported = value(await operations.importEvidence({
    packageId: pkg.id, activityId: shared.id, expectedRevision: pkg.contentRevision,
  }));
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  pkg = imported.package;
  pkg = value(await operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Supplementary reading',
  }));
  const supplementaryBytes = Buffer.from([0, 255, 13, 10, 128, 42]);
  writeFileSync(source, supplementaryBytes);
  const supplementary = value(await operations.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[1].id, expectedRevision: pkg.contentRevision,
  }));
  if (supplementary.cancelled) throw new Error('Unexpected cancellation');
  pkg = supplementary.package;
  expect(await operations.exportPortfolio({ packageId: pkg.id }))
    .toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED', missing: expect.arrayContaining(['Review Code of Ethics.']) } });
  const before = value(await operations.getState());
  value(await operations.exportForms({ packageId: pkg.id, confirmDraft: true }));
  const result = value(await operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }));
  expect(result).toMatchObject({ cancelled: false, fileName: 'CCP-2024-portfolio.zip' });
  expect(suggested).toBe('CCP-2024-portfolio.zip');
  const zip = await contents(destination);
  expect([...zip.keys()].sort()).toEqual([
    'CCP-2024-forms.pdf', 'evidence-index.txt', 'evidence/café (2).txt', 'evidence/café.txt', 'manifest.json',
  ]);
  expect(zip.get('evidence/café.txt')).toEqual(original);
  expect(zip.get('evidence/café (2).txt')).toEqual(supplementaryBytes);
  const manifest = JSON.parse(zip.get('manifest.json')!.toString());
  expect(manifest).toMatchObject({
    kind: 'portfolio', archiveVersion: 1, year: 2024, createdAt: '2026-10-31T12:00:00.000Z',
    sourceSetId: 'swcc-supplied-2018-2026-v1', contentRevision: pkg.contentRevision,
    attachments: [
      { id: imported.attachment.id, packageId: pkg.id, activityId: shared.id,
        ref: 'E1', activityRef: 'A1', originalName: 'café.txt', path: 'evidence/café.txt',
        importedAt: imported.attachment.importedAt, byteCount: original.length, sha256: imported.attachment.sha256 },
      { id: supplementary.attachment.id, packageId: pkg.id, activityId: pkg.activities[1].id,
        ref: 'E2', activityRef: 'A2', originalName: 'café (2).txt', path: 'evidence/café (2).txt',
        byteCount: supplementaryBytes.length, sha256: supplementary.attachment.sha256 },
    ],
  });
  expect(manifest.files.map((file: { path: string }) => file.path).sort()).toEqual([...zip.keys()].filter(path => path !== 'manifest.json').sort());
  for (const file of manifest.files) {
    const bytes = zip.get(file.path)!;
    expect(file.byteCount).toBe(bytes.length);
    expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  }
  expect(manifest.attachments[0].sha256).toBe(imported.attachment.sha256);
  const index = zip.get('evidence-index.txt')!.toString();
  expect(index).toContain('A1 | E1 | Original filename: "café.txt" | Archive path: evidence/café.txt');
  expect(index).toContain('A2 | E2 | Original filename: "café (2).txt" | Archive path: evidence/café (2).txt');
  expect(index).not.toContain('Apply the shared learning');
  const pdf = await getDocument({ data: new Uint8Array(zip.get('CCP-2024-forms.pdf')!), useSystemFonts: true }).promise;
  const direct = await getDocument({ data: new Uint8Array(readFileSync(formsDestination)), useSystemFonts: true }).promise;
  try {
    expect(pdf.numPages).toBeGreaterThan(5);
    expect(pdf.numPages).toBe(direct.numPages);
    let text = '';
    let actualStrengths = '';
    let actualReflection = '';
    for (let page = 1; page <= pdf.numPages; page++) {
      const rendered = await pdf.getPage(page);
      const content = (await rendered.getTextContent()).items.flatMap(item => 'str' in item ? [item] : []);
      const directContent = (await (await direct.getPage(page)).getTextContent()).items.flatMap(item => 'str' in item ? [item] : []);
      const presentation = (lines: typeof content) => lines.map(({ str, transform, width, height }) => ({ str, transform, width, height }));
      expect(presentation(content)).toEqual(presentation(directContent));
      text += content.map(item => item.str).join(' ');
      const sat = content.some(item => item.str.includes('Self-Assessment'));
      const pdp = content.some(item => item.str.includes('Professional Development'));
      if (sat || pdp) {
        const rect = sat ? [79.8549, 126.325, 192.437, 405.163] : [569.457, 123.052, 715.421, 421.526];
        const narrative = content.filter(item => item.transform[4] >= rect[0] && item.transform[4] < rect[2]
          && item.transform[5] > rect[1] && item.transform[5] < rect[3]);
        for (const line of narrative) expect(Math.hypot(line.transform[0], line.transform[1])).toBeCloseTo(8, 1);
        const projected = narrative.map(item => item.str).join('');
        if (sat) actualStrengths += projected;
        else actualReflection += projected;
      }
      expect(await rendered.getAnnotations()).toEqual([]);
    }
    expect(actualStrengths.replace(/\s/gu, '')).toBe(strengths.replace(/\s/gu, ''));
    expect(actualReflection.replace(/\s/gu, '')).toBe(reflection.replace(/\s/gu, ''));
    expect(text.match(/Shared workshop/g)).toHaveLength(1);
    expect(text.match(/Supplementary reading/g)).toHaveLength(1);
    expect(text).not.toMatch(/\b[AGE][12]\b|Linked goals|No linked goal|\(continued\)|Planned/u);
    expect(text.replace(/\s/gu, '')).toContain('https://example.org/G99/A98/E97');
    expect(text).toContain('E55 authored evidence.');
    expect(text).toContain('café.txt');
    expect(text).toContain('café (2).txt');
    expect(text.match(/G55 First goal/g)).toHaveLength(2);
    expect(text.match(/A55 Shared workshop/g)).toHaveLength(1);
    expect(text.match(/STRENGTHS-END/g)).toHaveLength(1);
    expect(text.match(/REFLECTION-END/g)).toHaveLength(1);
  } finally { await pdf.destroy(); await direct.destroy(); }
  expect(value(await operations.getState())).toMatchObject({
    dataRevision: before.dataRevision, lastBackupAt: null, lastBackupRevision: null,
  });
});

test('upgraded annual content keeps assigned evidence and completion consistent through exports and Full backup/Restore', async () => {
  const root = storage();
  const output = storage();
  const folder = storage();
  const source = resolve(output, 'legacy.txt');
  const forms = resolve(output, 'annual.pdf');
  const portfolio = resolve(output, 'annual.zip');
  const backup = resolve(output, 'full.swcc-backup.zip');
  const defaults: (string | undefined)[] = [];
  const opened: Buffer[] = [];
  const open = () => {
    const app = openApplication(root, {}, { openExternal: async () => {}, readDocument: () => new Uint8Array() },
      { chooseFile: async () => source, openPath: async path => { opened.push(readFileSync(path)); return ''; } }, {
        ...templates,
        chooseDestination: async selection => { defaults.push(selection.defaultPath); return forms; },
      }, { chooseDestination: async () => backup }, { chooseArchive: async () => backup }, {
        chooseDestination: async (_name, path) => { defaults.push(path); return portfolio; },
      }, { chooseFolder: async () => folder, confirmUnavailable: async () => { throw new Error('The saved folder is available.'); } });
    apps.push(app);
    return app;
  };
  let app = open();
  let pkg = value(await app.operations.createYear(2024));
  pkg = value(await app.operations.saveDraft({
    packageId: pkg.id, expectedRevision: pkg.contentRevision,
    draft: { assessmentDate: '2024-01-20', planDate: '2024-02-01', strengths: 'Listening',
      peerFeedback: '', learningNeeds: 'Reflective supervision', annualStandards: ['code-of-ethics'] },
  }));
  for (const title of ['Reflective supervision', 'Collaborative practice']) {
    pkg = value(await app.operations.createGoal({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title }));
  }
  pkg = value(await app.operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Shared consultation',
    goalIds: pkg.goals.map(goal => goal.id), applicationToPractice: 'Retained reflective questions',
  }));
  pkg = value(await app.operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Independent reading',
    applicationToPractice: 'Retained supplementary reflection', evidenceDescription: 'Retained notes https://example.org/notes',
  }));
  const legacyNames = ['certificate.txt', 'CERTIFICATE.txt', 'certificate (2).txt', 'CON.txt', '_con.txt'];
  const expectedNames = ['certificate.txt', 'CERTIFICATE (3).txt', 'certificate (2).txt', '_CON.txt', '_con (2).txt'];
  const originals = legacyNames.map((_, index) => Buffer.from(`Original evidence ${index}\n`));
  for (const index of legacyNames.keys()) {
    writeFileSync(source, originals[index]);
    const imported = value(await app.operations.importEvidence({
      packageId: pkg.id, activityId: pkg.activities[index % 2].id, expectedRevision: pkg.contentRevision,
    }));
    if (imported.cancelled) throw new Error('Unexpected cancellation');
    pkg = imported.package;
  }
  value(await app.operations.recordReviewVisits({
    packageId: pkg.id, pages: [...new Set([...REVIEW_SECTIONS.flatMap(section => [...section.pages]), 48])],
  }));
  value(await app.operations.launchReviewResources(pkg.id));
  value(await app.operations.chooseOutputFolder());
  const before = value(await app.operations.getEvidence(pkg.id));
  const retainedActivities = pkg.activities;
  const managedFiles = readdirSync(resolve(root, 'dataset/evidence/2024'));
  apps.pop()!.close();
  const legacy = new Database(resolve(root, 'dataset/database.sqlite'));
  try {
    const rename = legacy.prepare('UPDATE evidence_attachments SET original_filename = ? WHERE id = ?');
    legacyNames.forEach((name, index) => rename.run(name, before[index].id));
    legacy.exec(`UPDATE learning_activities SET description = 'DISCARDED-DESCRIPTION', status = 'Completed',
      completion_date = '2023-12-30', evidence_links = '["https://example.org/DISCARDED-LINK"]'`);
    legacy.pragma('user_version = 7');
  } finally { legacy.close(); }

  app = open();
  const ops = app.operations;
  const assigned = value(await ops.getEvidence(pkg.id));
  expect(assigned).toEqual(before.map((entry, index) => ({ ...entry, originalName: expectedNames[index] })));
  pkg = value(await ops.openYear(pkg.id));
  expect(pkg.activities).toEqual(retainedActivities);
  expect(value(await ops.getOutputFolder())).toBe(folder);
  expect(value(await ops.getWorkflow(pkg.id))).toMatchObject({
    status: 'Complete',
    steps: { review: { ready: true }, assessment: { ready: true }, plan: { ready: true } },
  });
  expect(pkg.declarationDate).toBeNull();
  expect(Object.values(pkg.stepCompletions).every(step => step.completedAt === null)).toBe(true);
  expect(value(await ops.exportForms({ packageId: pkg.id }))).toMatchObject({ cancelled: false });
  expect(value(await ops.exportPortfolio({ packageId: pkg.id }))).toMatchObject({ cancelled: false });
  expect(defaults).toEqual([resolve(folder, 'CCP-2024-forms.pdf'), resolve(folder, 'CCP-2024-portfolio.zip')]);
  expect(value(await ops.getOutputFolder())).toBe(folder);
  expect(readdirSync(folder)).toEqual([]);
  const zip = await contents(portfolio);
  expect([...zip.keys()].sort()).toEqual([
    'CCP-2024-forms.pdf', 'evidence-index.txt', 'manifest.json', ...expectedNames.map(name => `evidence/${name}`),
  ].sort());
  const manifest = JSON.parse(zip.get('manifest.json')!.toString());
  const index = zip.get('evidence-index.txt')!.toString();
  for (const [position, attachment] of assigned.entries()) {
    const path = `evidence/${expectedNames[position]}`;
    expect(manifest.attachments[position]).toMatchObject({
      id: attachment.id, activityId: attachment.activityId, activityRef: position % 2 ? 'A2' : 'A1',
      originalName: expectedNames[position], path,
    });
    expect(zip.get(path)).toEqual(originals[position]);
    expect(index).toContain(`Original filename: "${expectedNames[position]}" | Archive path: ${path}`);
  }
  for (const bytes of [readFileSync(forms), zip.get('CCP-2024-forms.pdf')!]) {
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
    try {
      let text = '';
      for (let page = 1; page <= pdf.numPages; page++) {
        const content = await (await pdf.getPage(page)).getTextContent();
        text += content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
      }
      for (const name of expectedNames) expect(text).toContain(name);
      expect(text).toContain('Retained reflective questions');
      expect(text.replace(/\s/gu, '')).toContain('https://example.org/notes');
      expect(text).not.toMatch(/DISCARDED|2023-12-30|\bCompleted\b/);
    } finally { await pdf.destroy(); }
  }

  value(await ops.createFullBackup());
  const full = await contents(backup);
  expect([...full.keys()].sort()).toEqual([
    'database.sqlite', 'manifest.json', ...managedFiles.map(name => `evidence/2024/${name}`),
  ].sort());
  for (const attachment of assigned) {
    expect(full.get(`evidence/2024/${managedFiles.find(name => name.startsWith(`${attachment.ref}-`))}`))
      .toEqual(originals[Number(attachment.ref.slice(1)) - 1]);
  }
  expect(readdirSync(resolve(root, 'dataset/evidence/2024'))).toEqual(managedFiles);
  pkg = value(await ops.updateActivity({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
    applicationToPractice: '',
  }));
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('In Progress');
  value(await ops.createYear(2025));
  const inspected = value(await ops.inspectFullBackup());
  if (inspected.cancelled) throw new Error('Unexpected cancellation');
  value(await ops.replaceFullDataset({ previewId: inspected.preview.id, confirmed: true }));
  expect(value(await ops.getState()).years.map(year => year.year)).toEqual([2024]);
  expect(value(await ops.getEvidence(pkg.id))).toEqual(assigned);
  expect(value(await ops.openYear(pkg.id)).activities).toEqual(retainedActivities);
  expect(value(await ops.getWorkflow(pkg.id)).status).toBe('Complete');
  expect(value(await ops.getOutputFolder())).toBe(folder);
  for (const attachment of assigned) {
    value(await ops.openEvidence({
      packageId: pkg.id, activityId: attachment.activityId, evidenceId: attachment.id,
    }));
  }
  expect(opened).toEqual(originals);
  expect(readFileSync(source)).toEqual(originals[4]);
  apps.pop()!.close();
  app = open();
  expect(value(await app.operations.getEvidence(pkg.id))).toEqual(assigned);
  expect(value(await app.operations.getWorkflow(pkg.id)).status).toBe('Complete');
});

test('assigned safe filenames agree exactly in evidence, forms, portfolio metadata, index and archive paths', async () => {
  const root = storage();
  const destination = resolve(storage(), 'CCP-2024-portfolio.zip');
  let selected = '';
  const formsDestination = resolve(storage(), 'assigned.pdf');
  const app = openApplication(root, {}, undefined, { chooseFile: async () => selected },
    { ...templates, chooseDestination: async () => formsDestination }, undefined, undefined,
    { chooseDestination: async () => destination });
  apps.push(app);
  let pkg = value(await app.operations.createYear(2024));
  pkg = value(await app.operations.createActivity({
    packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Evidence inventory',
  }));
  const names = ['CON.txt', 'aux.txt', 'COM1.report.txt', 'LPT¹.csv', 'NUL .txt', ' .hidden.txt',
    'résumé.txt', 're\u0301sume\u0301.txt', 'bad<>:"\\|?*\u0001.txt', 'hidden\u0085\u202e.txt', `${'.'.repeat(235)}.txt`, 'CON.txt'];
  const expected = ['_CON.txt', '_aux.txt', '_COM1.report.txt', '_LPT¹.csv', '_NUL.txt', 'hidden.txt',
    'résumé.txt', 'résumé (2).txt', 'bad_________.txt', 'hidden__.txt', 'evidence.txt', '_CON (2).txt'];
  for (const [index, name] of names.entries()) {
    const directory = resolve(root, `input-${index}`);
    mkdirSync(directory);
    selected = resolve(directory, name);
    writeFileSync(selected, `original-${index}`);
    const imported = value(await app.operations.importEvidence({
      packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
    }));
    if (imported.cancelled) throw new Error('Unexpected cancellation');
    expect(imported.attachment.originalName).toBe(expected[index]);
    expect(readFileSync(selected, 'utf8')).toBe(`original-${index}`);
    pkg = imported.package;
  }
  const attachments = value(await app.operations.getEvidence(pkg.id));
  expect(attachments.map(entry => entry.originalName)).toEqual(expected);
  value(await app.operations.exportForms({ packageId: pkg.id, confirmDraft: true }));
  value(await app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }));
  const zip = await contents(destination);
  expect([...zip.keys()].sort()).toEqual([
    'CCP-2024-forms.pdf', 'evidence-index.txt', 'manifest.json',
    ...expected.map(name => `evidence/${name}`),
  ].sort());
  const manifest = JSON.parse(zip.get('manifest.json')!.toString());
  expect(manifest.attachments).toHaveLength(names.length);
  const archivePaths = new Set<string>();
  for (const [index, attachment] of manifest.attachments.entries()) {
    expect(attachment.originalName).toBe(expected[index]);
    expect(attachment).toMatchObject({
      id: attachments[index].id, activityId: pkg.activities[0].id, activityRef: 'A1',
      path: `evidence/${expected[index]}`,
    });
    const name = attachment.path.split('/')[1];
    expect(name).not.toMatch(/[<>:"/\\|?*]|\p{Cc}|\p{Cf}/u);
    expect(name).not.toMatch(/^[. ]|[. ]$/u);
    expect(name.normalize('NFKC').split('.')[0].trim()).not.toMatch(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]|CONIN\$|CONOUT\$)$/iu);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(180);
    expect(name).toMatch(/\.(txt|csv)$/u);
    expect(zip.get(attachment.path)?.toString()).toBe(`original-${index}`);
    expect(zip.get('evidence-index.txt')!.toString()).toContain(
      `A1 | E${index + 1} | Original filename: ${JSON.stringify(expected[index])} | Archive path: evidence/${expected[index]}`,
    );
    archivePaths.add(attachment.path);
  }
  expect(value(await app.operations.getEvidence(pkg.id))).toEqual(attachments);
  expect(archivePaths.size).toBe(names.length);
  for (const bytes of [readFileSync(formsDestination), zip.get('CCP-2024-forms.pdf')!]) {
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
    try {
      let text = '';
      for (let page = 1; page <= pdf.numPages; page++) {
        text += (await (await pdf.getPage(page)).getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
      }
      for (const name of expected) expect(text).toContain(name);
    } finally { await pdf.destroy(); }
  }
});

test('portfolio and forms refuse invalid assigned names instead of silently renaming them only at export', async () => {
  const root = storage();
  const destination = resolve(storage(), 'portfolio.zip');
  const source = resolve(root, 'notes.txt');
  writeFileSync(source, 'evidence bytes');
  writeFileSync(destination, 'previous complete portfolio');
  const app = openApplication(root, {}, undefined, { chooseFile: async () => source },
    { ...templates, chooseDestination: async () => destination }, undefined, undefined,
    { chooseDestination: async () => destination });
  apps.push(app);
  let pkg = value(await app.operations.createYear(2024));
  pkg = value(await app.operations.createActivity({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Evidence' }));
  const imported = value(await app.operations.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
  }));
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  const db = new Database(resolve(root, 'dataset/database.sqlite'));
  try { db.prepare("UPDATE evidence_attachments SET original_filename = 'CON.txt'").run(); }
  finally { db.close(); }
  expect(await app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true })).toMatchObject({
    ok: false, error: { code: 'EVIDENCE', message: expect.stringContaining('filename') },
  });
  expect(await app.operations.exportForms({ packageId: pkg.id, confirmDraft: true })).toMatchObject({
    ok: false, error: { code: 'EVIDENCE', message: expect.stringContaining('filename') },
  });
  expect(readFileSync(destination, 'utf8')).toBe('previous complete portfolio');
});

test('portfolio drains admitted evidence writes and prevents concurrent edits, deletions and other archives until publication', async () => {
  const root = storage();
  const destination = resolve(storage(), 'CCP-2024-portfolio.zip');
  const source = resolve(root, 'pending.txt');
  writeFileSync(source, 'Evidence admitted before portfolio');
  let release!: (path: string) => void;
  const selection = new Promise<string>(resolveSelection => { release = resolveSelection; });
  const app = openApplication(root, {}, undefined, { chooseFile: () => selection }, templates, {
    chooseDestination: async () => resolve(storage(), 'backup.zip'),
  }, undefined, { chooseDestination: async () => destination });
  apps.push(app);
  const operations = app.operations;
  let pkg = value(await operations.createYear(2024));
  pkg = value(await operations.createActivity({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Initial activity' }));
  const importing = operations.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
  });
  const exporting = operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true });
  try {
    expect(await operations.deleteYear({ packageId: pkg.id, expectedRevision: pkg.contentRevision, confirmed: true }))
      .toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.updateActivity({
      packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision, title: 'Mid-export mutation',
    })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.recordReviewVisits({ packageId: pkg.id, pages: [2] }))
      .toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.deleteActivity({
      packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision, confirmed: true,
    })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.saveDraft({
      packageId: pkg.id, expectedRevision: pkg.contentRevision,
      draft: { assessmentDate: pkg.assessmentDate, planDate: pkg.planDate, strengths: 'Mid-export',
        peerFeedback: '', learningNeeds: '', annualStandards: [] },
    })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.removeEvidence({
      packageId: pkg.id, activityId: pkg.activities[0].id, evidenceId: randomUUID(), expectedRevision: pkg.contentRevision,
    })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.recordDeclaration({
      packageId: pkg.id, expectedRevision: pkg.contentRevision, date: '2024-10-31', confirmIncomplete: true,
    })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.exportForms({ packageId: pkg.id, confirmDraft: true }))
      .toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }))
      .toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.createFullBackup()).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(await operations.inspectFullBackup()).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    await expect.poll(async () => value(await operations.getPortfolioProgress()).phase).toBe('waiting');
    expect(value(await operations.getState()).selectedPackage?.activities[0].title).toBe('Initial activity');
  } finally {
    release(source);
    await importing;
    await exporting;
  }
  const imported = value(await importing);
  if (imported.cancelled) throw new Error('Unexpected cancellation');
  value(await exporting);
  const zip = await contents(destination);
  expect(zip.get('evidence/pending.txt')?.toString()).toBe('Evidence admitted before portfolio');
  expect(JSON.parse(zip.get('manifest.json')!.toString()).contentRevision).toBe(imported.package.contentRevision);
  expect(value(await operations.getPortfolioProgress()).phase).toBe('idle');
  value(await operations.updateActivity({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: imported.package.contentRevision, title: 'After export',
  }));
});

test.each(['missing', 'corrupt', 'changed-during-archive', 'symlink'] as const)(
  '%s evidence fails the public export without omitting bytes or replacing the prior complete file', async failure => {
    const root = storage();
    const output = storage();
    const destination = resolve(output, 'CCP-2024-portfolio.zip');
    const source = resolve(root, 'notes.txt');
    writeFileSync(source, 'original evidence');
    writeFileSync(destination, 'previous complete portfolio');
    let managed = '';
    const app = openApplication(root, {}, undefined, { chooseFile: async () => source }, templates, undefined, undefined, {
      chooseDestination: async () => destination,
      openOutput: path => {
        if (failure === 'changed-during-archive') writeFileSync(managed, 'modified evidence');
        return createWriteStream(path, { flags: 'wx' });
      },
    });
    apps.push(app);
    let pkg = value(await app.operations.createYear(2024));
    pkg = value(await app.operations.createActivity({
      packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Evidence integrity',
    }));
    const imported = value(await app.operations.importEvidence({
      packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
    }));
    if (imported.cancelled) throw new Error('Unexpected cancellation');
    const directory = resolve(root, 'dataset/evidence/2024');
    managed = resolve(directory, readdirSync(directory)[0]);
    if (failure === 'missing') rmSync(managed);
    if (failure === 'corrupt') writeFileSync(managed, 'modified evidence');
    if (failure === 'symlink') { rmSync(managed); symlinkSync(source, managed); }
    expect(await app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }))
      .toMatchObject({ ok: false, error: { code: 'EVIDENCE' } });
    expect(readFileSync(destination).toString()).toBe('previous complete portfolio');
    expect(readdirSync(output)).toEqual(['CCP-2024-portfolio.zip']);
    expect(existsSync(resolve(root, 'runtime')) ? readdirSync(resolve(root, 'runtime')) : []).toEqual([]);
    expect(value(await app.operations.getPortfolioProgress()).phase).toBe('idle');
  },
);

test.each(['disk', 'pdf', 'destination', 'cancel-dialog', 'cancel-archive'] as const)(
  '%s failure or cancellation never publishes a partial-success portfolio and releases busy protection', async failure => {
    const root = storage();
    const output = storage();
    const destination = resolve(output, 'CCP-2024-portfolio.zip');
    writeFileSync(destination, 'previous complete portfolio');
    let started!: () => void;
    const writing = new Promise<void>(resolveWriting => { started = resolveWriting; });
    const app = openApplication(root, {}, undefined, undefined, {
      ...templates, readFont: () => failure === 'pdf' ? new Uint8Array() : templates.readFont(),
    }, undefined, undefined, {
      chooseDestination: async () => failure === 'cancel-dialog' ? null : failure === 'destination'
        ? resolve(root, 'dataset', 'unsafe.zip') : destination,
      openOutput: path => {
        if (failure === 'disk') return new Writable({ write: (_chunk, _encoding, done) => done(new Error('ENOSPC: disk full')) });
        if (failure === 'cancel-archive') return new Writable({ write: () => { started(); } });
        return createWriteStream(path, { flags: 'wx' });
      },
    });
    apps.push(app);
    const pkg = value(await app.operations.createYear(2024));
    const exporting = app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true });
    if (failure === 'cancel-archive') {
      await writing;
      const progress = value(await app.operations.getPortfolioProgress());
      expect(progress.phase).toBe('archiving');
      expect(progress.bytesTotal).toBeGreaterThan(0);
      value(await app.operations.cancelPortfolioExport());
    }
    const result = await exporting;
    if (failure.startsWith('cancel-')) expect(result).toEqual({ ok: true, value: { cancelled: true } });
    else expect(result).toMatchObject({ ok: false, error: { code: failure === 'pdf' ? 'EXPORT' : failure === 'destination' ? 'VALIDATION' : 'STORAGE' } });
    expect(readFileSync(destination).toString()).toBe('previous complete portfolio');
    expect(readdirSync(output)).toEqual(['CCP-2024-portfolio.zip']);
    expect(existsSync(resolve(root, 'runtime')) ? readdirSync(resolve(root, 'runtime')) : []).toEqual([]);
    expect(existsSync(resolve(root, 'dataset/unsafe.zip'))).toBe(false);
    expect(value(await app.operations.getPortfolioProgress()).phase).toBe('idle');
    value(await app.operations.createYear(2023));
  },
);

test('cancelling while waiting for an admitted import leaves that independent import intact', async () => {
  const root = storage();
  const destination = resolve(storage(), 'CCP-2024-portfolio.zip');
  const source = resolve(root, 'notes.txt');
  writeFileSync(source, 'retained original');
  let release!: (path: string) => void;
  const selected = new Promise<string>(resolveSelection => { release = resolveSelection; });
  const app = openApplication(root, {}, undefined, { chooseFile: () => selected }, templates, undefined, undefined,
    { chooseDestination: async () => destination });
  apps.push(app);
  let pkg = value(await app.operations.createYear(2024));
  pkg = value(await app.operations.createActivity({ packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Independent import' }));
  const importing = app.operations.importEvidence({
    packageId: pkg.id, activityId: pkg.activities[0].id, expectedRevision: pkg.contentRevision,
  });
  const exporting = app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true });
  try {
    await expect.poll(async () => value(await app.operations.getPortfolioProgress()).phase).toBe('waiting');
    value(await app.operations.cancelPortfolioExport());
    expect(await exporting).toEqual({ ok: true, value: { cancelled: true } });
    expect(existsSync(destination)).toBe(false);
  } finally { release(source); await importing; }
  expect(value(await app.operations.getEvidence(pkg.id))).toMatchObject([{ ref: 'E1', integrity: 'readable' }]);
});

test('portfolio is rejected while full backup owns collection, and drains an already admitted Forms PDF export', async () => {
  const root = storage();
  const output = storage();
  let releaseBackup!: (path: string | null) => void;
  let releaseForms!: (path: string | null) => void;
  const backupSelection = new Promise<string | null>(resolveSelection => { releaseBackup = resolveSelection; });
  const formsSelection = new Promise<string | null>(resolveSelection => { releaseForms = resolveSelection; });
  const app = openApplication(root, {}, undefined, undefined, {
    ...templates, chooseDestination: () => formsSelection,
  }, { chooseDestination: () => backupSelection }, undefined, {
    chooseDestination: async () => resolve(output, 'CCP-2024-portfolio.zip'),
  });
  apps.push(app);
  const pkg = value(await app.operations.createYear(2024));
  const backup = app.operations.createFullBackup();
  try {
    expect(await app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }))
      .toMatchObject({ ok: false, error: { code: 'BUSY' } });
  } finally { releaseBackup(null); await backup; }
  const forms = app.operations.exportForms({ packageId: pkg.id, confirmDraft: true });
  const portfolio = app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true });
  try {
    await expect.poll(async () => value(await app.operations.getPortfolioProgress()).phase).toBe('waiting');
    expect(existsSync(resolve(output, 'CCP-2024-portfolio.zip'))).toBe(false);
  } finally {
    releaseForms(resolve(output, 'CCP-2024-forms.pdf'));
    await forms;
    await portfolio;
  }
  value(await forms);
  value(await portfolio);
  expect((await contents(resolve(output, 'CCP-2024-portfolio.zip'))).has('CCP-2024-forms.pdf')).toBe(true);
});

test('a real published portfolio cannot be mistaken for a restorable full backup', async () => {
  const root = storage();
  const destination = resolve(storage(), 'CCP-2024-portfolio.zip');
  const app = openApplication(root, {}, undefined, undefined, templates, undefined,
    { chooseArchive: async () => destination }, { chooseDestination: async () => destination });
  apps.push(app);
  const pkg = value(await app.operations.createYear(2024));
  const before = value(await app.operations.getState());
  value(await app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true }));
  expect(await app.operations.inspectFullBackup()).toMatchObject({
    ok: false, error: { code: 'VALIDATION', message: expect.stringContaining('portfolio archives are not restorable') },
  });
  expect(value(await app.operations.getState())).toEqual(before);
  expect(value(await app.operations.getRestoreProgress()).phase).toBe('idle');
});
