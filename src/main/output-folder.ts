import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { OperationError } from '../shared/application.js';

export interface OutputFolderSystem {
  chooseFolder(current: string | null): Promise<string | null>;
  confirmUnavailable(folder: string, reason: string): Promise<boolean>;
}

export function outputFolderPreference(
  root: string,
  system: OutputFolderSystem | undefined,
  fail: (code: OperationError['code'], message: string) => never,
) {
  const path = join(root, 'output-folder.json');
  function get(): string | null {
    if (!existsSync(path)) return null;
    const saved = JSON.parse(readFileSync(path, 'utf8')) as { folder?: unknown };
    if (saved.folder !== null && (typeof saved.folder !== 'string' || !isAbsolute(saved.folder)))
      fail('STORAGE', 'The saved output-folder preference is invalid. Choose an output folder again in Settings.');
    return saved.folder as string | null;
  }
  function save(folder: string | null) {
    const pending = `${path}.pending`;
    try {
      const file = openSync(pending, 'w', 0o600);
      try { writeFileSync(file, JSON.stringify({ folder })); fsyncSync(file); }
      finally { closeSync(file); }
      renameSync(pending, path);
    } finally { rmSync(pending, { force: true }); }
    return folder;
  }
  async function available(folder: string) {
    if (!isAbsolute(folder) || !(await stat(folder)).isDirectory()) throw new Error('The destination is not an available folder.');
    await access(folder, constants.R_OK | constants.W_OK | constants.X_OK);
  }
  return {
    get,
    clear: () => { save(null); return null; },
    destination: async (name: string, choose: (defaultPath?: string) => Promise<string | null>) => {
      const folder = get();
      if (folder === null) return choose();
      try { await available(folder); }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!system) fail('STORAGE', `The default output folder "${folder}" is unavailable: ${reason}. Choose another folder in Settings. The saved default has not changed.`);
        if (!await system.confirmUnavailable(folder, reason)) return null;
        return choose();
      }
      return choose(join(folder, name));
    },
    choose: async () => {
      if (!system) fail('STORAGE', 'The output-folder chooser is unavailable. Retry from Settings.');
      const folder = await system.chooseFolder(get());
      if (folder === null) return { cancelled: true, folder: get() };
      try { await available(folder); }
      catch (error) {
        fail('STORAGE', `The selected output folder is unavailable: ${error instanceof Error ? error.message : String(error)}. The saved default has not changed.`);
      }
      save(folder);
      return { cancelled: false, folder };
    },
  };
}
