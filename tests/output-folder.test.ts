import { afterEach, expect, test } from 'vitest';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openApplication } from '../src/main/data/application.js';
import type { Result } from '../src/shared/application.js';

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
  const root = resolve('.work', `output-folder-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  return root;
}

test('Settings folder selection persists across restart and cancellation leaves the preference unchanged', async () => {
  const root = storage();
  const folder = storage();
  let selected: string | null = folder;
  const system = {
    chooseFolder: async () => selected,
    confirmUnavailable: async () => true,
  };
  let app = openApplication(root, {}, undefined, undefined, undefined, undefined, undefined, undefined, system);
  apps.push(app);
  expect(value(await app.operations.getOutputFolder())).toBeNull();
  expect(value(await app.operations.chooseOutputFolder())).toEqual({ cancelled: false, folder });
  selected = null;
  expect(value(await app.operations.chooseOutputFolder())).toEqual({ cancelled: true, folder });
  app.close();
  app = openApplication(root, {}, undefined, undefined, undefined, undefined, undefined, undefined, system);
  apps.push(app);
  expect(value(await app.operations.getOutputFolder())).toBe(folder);
  expect(value(await app.operations.clearOutputFolder())).toBeNull();
  expect(value(await app.operations.getOutputFolder())).toBeNull();
});

test.each(['forms', 'portfolio'] as const)('%s uses the saved folder across years and restart without learning per-export overrides or cancellation', async kind => {
  const root = storage();
  const folder = storage();
  const override = resolve(storage(), kind === 'forms' ? 'my-forms.pdf' : 'my-portfolio.zip');
  let destination: string | null = null;
  const dialogs: { name: string; path?: string }[] = [];
  const open = () => {
    const app = openApplication(root, {}, undefined, undefined, {
      chooseDestination: async selection => {
        dialogs.push({ name: selection.defaultName, path: selection.defaultPath });
        return destination;
      },
      readTemplate: () => readFileSync('resources/templates/annual-forms.pdf'),
      readFont: () => readFileSync('resources/fonts/NotoSans-Regular.ttf'),
    }, undefined, undefined, {
      chooseDestination: async (name, path) => {
        dialogs.push({ name, path });
        return destination;
      },
    }, { chooseFolder: async () => folder, confirmUnavailable: async () => { throw new Error('An available folder must not warn.'); } });
    apps.push(app);
    return app;
  };
  let app = open();
  const first = value(await app.operations.createYear(2024));
  const exportYear = (packageId: string) => kind === 'forms'
    ? app.operations.exportForms({ packageId, confirmDraft: true })
    : app.operations.exportPortfolio({ packageId, confirmDraft: true });
  expect(value(await exportYear(first.id))).toEqual({ cancelled: true });
  expect(dialogs.pop()).toEqual({ name: `CCP-2024-${kind === 'forms' ? 'forms.pdf' : 'portfolio.zip'}`, path: undefined });
  value(await app.operations.chooseOutputFolder());
  app.close();
  app = open();
  const second = value(await app.operations.createYear(2025));
  destination = override;
  expect(value(await exportYear(second.id))).toMatchObject({ cancelled: false, fileName: basename(override) });
  expect(existsSync(override)).toBe(true);
  const name = `CCP-2025-${kind === 'forms' ? 'forms.pdf' : 'portfolio.zip'}`;
  expect(dialogs.pop()).toEqual({ name, path: resolve(folder, name) });
  expect(value(await app.operations.getOutputFolder())).toBe(folder);
  destination = null;
  expect(value(await exportYear(first.id))).toEqual({ cancelled: true });
  const originalName = `CCP-2024-${kind === 'forms' ? 'forms.pdf' : 'portfolio.zip'}`;
  expect(dialogs.pop()).toEqual({ name: originalName, path: resolve(folder, originalName) });
  expect(value(await app.operations.getOutputFolder())).toBe(folder);
  expect(readdirSync(folder)).toEqual([]);
  expect(readdirSync(resolve(override, '..'))).toEqual([basename(override)]);
});

test.for([
  ['forms', 'missing'], ['portfolio', 'missing'],
  ['forms', 'inaccessible'], ['portfolio', 'inaccessible'],
] as const)('%s explains a %s default before offering another destination without changing Settings', async ([kind, problem], context) => {
  if (problem === 'inaccessible' && (process.platform === 'win32' || process.getuid?.() === 0)) {
    context.skip('Directory permission modes require an unprivileged POSIX user; Windows requires ACL-based acceptance.');
  }
  const root = storage();
  const folder = storage();
  const override = resolve(storage(), kind === 'forms' ? 'alternate.pdf' : 'alternate.zip');
  let proceed = false;
  let selected: string | null = override;
  const warnings: { folder: string; reason: string }[] = [];
  const dialogs: (string | undefined)[] = [];
  const choose = async (defaultPath?: string) => { dialogs.push(defaultPath); return selected; };
  const app = openApplication(root, {}, undefined, undefined, {
    chooseDestination: selection => choose(selection.defaultPath),
    readTemplate: () => readFileSync('resources/templates/annual-forms.pdf'),
    readFont: () => readFileSync('resources/fonts/NotoSans-Regular.ttf'),
  }, undefined, undefined, { chooseDestination: (_name, path) => choose(path) }, {
    chooseFolder: async () => folder,
    confirmUnavailable: async (folder, reason) => { warnings.push({ folder, reason }); return proceed; },
  });

  apps.push(app);
  const pkg = value(await app.operations.createYear(2024));
  value(await app.operations.chooseOutputFolder());
  if (problem === 'missing') rmSync(folder, { recursive: true });
  else chmodSync(folder, 0o000);
  try {
    const exportYear = () => kind === 'forms'
      ? app.operations.exportForms({ packageId: pkg.id, confirmDraft: true })
      : app.operations.exportPortfolio({ packageId: pkg.id, confirmDraft: true });
    expect(value(await exportYear())).toEqual({ cancelled: true });
    expect(warnings).toEqual([{ folder, reason: expect.stringMatching(/ENOENT|EACCES|EPERM/) }]);
    expect(dialogs).toEqual([]);
    expect(existsSync(override)).toBe(false);
    proceed = true;
    selected = null;
    expect(value(await exportYear())).toEqual({ cancelled: true });
    expect(readdirSync(resolve(override, '..'))).toEqual([]);
    selected = override;
    expect(value(await exportYear())).toMatchObject({ cancelled: false, fileName: basename(override) });
    expect(dialogs).toEqual([undefined, undefined]);
    expect(warnings).toHaveLength(3);
    expect(value(await app.operations.getOutputFolder())).toBe(folder);
    expect(readdirSync(resolve(override, '..'))).toEqual([basename(override)]);
  } finally {
    if (problem === 'inaccessible') chmodSync(folder, 0o700);
  }
});

test('an unavailable Settings selection reports the problem and keeps the existing preference', async () => {
  const root = storage();
  const folder = storage();
  let selected = folder;
  const app = openApplication(root, {}, undefined, undefined, undefined, undefined, undefined, undefined, {
    chooseFolder: async () => selected, confirmUnavailable: async () => true,
  });
  apps.push(app);
  value(await app.operations.chooseOutputFolder());
  for (const invalid of [resolve(root, 'missing-folder'), resolve(root, 'not-a-folder.txt')]) {
    selected = invalid;
    if (invalid.endsWith('.txt')) writeFileSync(invalid, 'Not a directory');
    expect(await app.operations.chooseOutputFolder()).toMatchObject({
      ok: false, error: { code: 'STORAGE', message: expect.stringContaining('saved default has not changed') },
    });
    expect(value(await app.operations.getOutputFolder())).toBe(folder);
  }
});
