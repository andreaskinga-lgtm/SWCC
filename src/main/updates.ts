import electronUpdater from 'electron-updater';
import type { AppUpdater, CancellationToken as DownloadCancellationToken, UpdateInfo } from 'electron-updater';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import type { OperationError, Result, UpdateState } from '../shared/application.js';

const { CancellationToken } = electronUpdater;

export type UpdateProvider = Pick<AppUpdater,
  'autoDownload' | 'autoInstallOnAppQuit' | 'allowPrerelease' | 'allowDowngrade' | 'checkForUpdates' | 'downloadUpdate' | 'on'>;

export interface UpdateCoordinator {
  initialize(): Promise<void>;
  getState(): UpdateState;
  setAutomaticUpdates(enabled: boolean): Promise<Result<UpdateState>>;
  startAutomaticUpdates(): void;
  stopAutomaticUpdates(): void;
  checkForUpdates(): Promise<Result<UpdateState>>;
  downloadUpdate(): Promise<Result<UpdateState>>;
  cancelUpdateDownload(): Promise<Result<UpdateState>>;
  subscribe(listener: (state: UpdateState) => void): () => void;
}

export type UpdateClock = Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;

interface VerifiedArtifact {
  path: string;
  sha512: string;
  size: number;
}

interface ReadyUpdate {
  schemaVersion: 1;
  version: string;
  platform: string;
  arch: string;
  artifacts: VerifiedArtifact[];
}

type UpdateStatus = Omit<UpdateState, 'automaticUpdatesEnabled'>;

function isNewerStable(version: string, currentVersion: string): boolean {
  const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z.-]+)?$/;
  const target = stable.exec(version)?.slice(1, 4).map(Number);
  const current = stable.exec(currentVersion)?.slice(1, 4).map(Number);
  if (!target || !current || ![...target, ...current].every(Number.isSafeInteger)) return false;
  for (let index = 0; index < 3; index++) {
    if (target[index] !== current[index]) return target[index] > current[index];
  }
  return false;
}

function readReadyUpdate(value: unknown, currentVersion: string): ReadyUpdate {
  if (!value || typeof value !== 'object') throw new Error('The cached update record is invalid.');
  const record = value as Partial<ReadyUpdate>;
  if (record.schemaVersion !== 1 || typeof record.version !== 'string'
    || !isNewerStable(record.version, currentVersion)
    || record.platform !== process.platform || record.arch !== process.arch
    || !Array.isArray(record.artifacts) || record.artifacts.length !== 1
    || !record.artifacts.every(artifact => artifact && typeof artifact.path === 'string'
      && typeof artifact.sha512 === 'string' && Number.isSafeInteger(artifact.size) && artifact.size > 0))
    throw new Error('The cached update is invalid or incompatible with this app.');
  return record as ReadyUpdate;
}

async function verifyArtifact(artifact: VerifiedArtifact): Promise<void> {
  if (!isAbsolute(artifact.path) || !/^(?:[A-Za-z0-9+/]{86}==|[a-fA-F0-9]{128})$/.test(artifact.sha512))
    throw new Error('The update artifact integrity metadata is invalid. Check for updates and try again.');
  const details = await lstat(artifact.path);
  if (!details.isFile() || details.size !== artifact.size || details.size === 0)
    throw new Error('The update artifact integrity check failed: the download is missing or incomplete. Try again.');
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(artifact.path)) hash.update(chunk);
  if (hash.digest(artifact.sha512.length === 128 ? 'hex' : 'base64') !== artifact.sha512)
    throw new Error('The update artifact integrity check failed. Download the update again.');
}

async function verifyDownload(paths: string[], info: UpdateInfo): Promise<VerifiedArtifact[]> {
  if (paths.length !== 1) throw new Error('The update download did not produce a complete supported artifact. Try again.');
  const path = paths[0];
  const file = info.files.find(file => basename(decodeURIComponent(new URL(file.url, 'https://updates.invalid/').pathname)) === basename(path));
  if (!file || !file.sha512) throw new Error('The downloaded artifact has no matching integrity metadata. Check for updates and try again.');
  const artifact = { path, sha512: file.sha512, size: file.size ?? (await lstat(path)).size };
  await verifyArtifact(artifact);
  return [artifact];
}

export function createUpdateCoordinator(
  updater: UpdateProvider,
  currentVersion: string,
  available: boolean,
  stateDirectory: string,
  clock: UpdateClock = globalThis,
): UpdateCoordinator {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;

  const unavailableMessage = 'Update checks are unavailable in a development build.';
  let automaticUpdatesEnabled = true;
  let state: UpdateState = {
    currentVersion, automaticUpdatesEnabled,
    ...(available ? { status: 'idle' as const } : { status: 'unavailable' as const, message: unavailableMessage }),
  };
  let checkPromise: Promise<Result<UpdateState>> | null = null;
  let downloadPromise: Promise<Result<UpdateState>> | null = null;
  let cancellationToken: DownloadCancellationToken | null = null;
  let candidate: UpdateInfo | null = null;
  const listeners = new Set<(state: UpdateState) => void>();
  const readyPath = join(stateDirectory, 'ready.json');
  const preferencesPath = join(stateDirectory, 'preferences.json');
  let automaticUpdatesStarted = false;
  let automaticGeneration = 0;
  let automaticCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let coordinator: UpdateCoordinator | null = null;

  function publish(next: UpdateStatus) {
    state = { ...next, automaticUpdatesEnabled };
    for (const listener of listeners) listener({ ...state });
  }

  function clearAutomaticCheckTimer() {
    if (automaticCheckTimer !== null) {
      clock.clearTimeout(automaticCheckTimer);
      automaticCheckTimer = null;
    }
  }

  function isAutomaticRunCurrent(generation: number) {
    return automaticUpdatesStarted && automaticUpdatesEnabled && available && generation === automaticGeneration;
  }

  function scheduleAutomaticCheck(delay: number) {
    if (!automaticUpdatesStarted || !automaticUpdatesEnabled || !available) return;
    clearAutomaticCheckTimer();
    automaticCheckTimer = clock.setTimeout(() => {
      automaticCheckTimer = null;
      const generation = automaticGeneration;
      void runAutomaticCheck(generation);
    }, delay);
  }

  async function runAutomaticCheck(generation: number) {
    if (!isAutomaticRunCurrent(generation) || !coordinator) return;
    try {
      const checked = await coordinator.checkForUpdates();
      if (!isAutomaticRunCurrent(generation)) return;
      if (checked.ok && checked.value.status === 'available') await coordinator.downloadUpdate();
    } finally {
      if (isAutomaticRunCurrent(generation)) scheduleAutomaticCheck(6 * 60 * 60 * 1000);
    }
  }

  updater.on('download-progress', progress => {
    if (!downloadPromise || cancellationToken?.cancelled || state.status !== 'downloading') return;
    publish({ ...state, progress: {
      percent: Math.min(100, Math.max(0, progress.percent)),
      transferred: progress.transferred, total: progress.total, bytesPerSecond: progress.bytesPerSecond,
    } });
  });
  // The operation promises are authoritative; events can arrive after cancellation.
  updater.on('error', () => {});

  coordinator = {
    async initialize() {
      try {
        const contents = await readFile(preferencesPath, 'utf8');
        const preference = JSON.parse(contents) as { schemaVersion?: unknown; automaticUpdatesEnabled?: unknown };
        automaticUpdatesEnabled = preference.schemaVersion === 1 && typeof preference.automaticUpdatesEnabled === 'boolean'
          ? preference.automaticUpdatesEnabled : false;
        state = { ...state, automaticUpdatesEnabled };
      } catch (failure) {
        if ((failure as NodeJS.ErrnoException).code !== 'ENOENT') automaticUpdatesEnabled = false;
        state = { ...state, automaticUpdatesEnabled };
      }
      if (!available) return;
      try {
        let contents: string;
        try { contents = await readFile(readyPath, 'utf8'); }
        catch (failure) {
          if ((failure as NodeJS.ErrnoException).code === 'ENOENT') return;
          throw failure;
        }
        const ready = readReadyUpdate(JSON.parse(contents) as unknown, currentVersion);
        for (const artifact of ready.artifacts) await verifyArtifact(artifact);
        publish({ currentVersion, status: 'ready', candidateVersion: ready.version });
      } catch (failure) {
        publish({ currentVersion, status: 'error', failure: 'cache',
          message: `The cached update is unavailable. Check for updates and download again. ${failure instanceof Error ? failure.message : String(failure)}` });
      }
    },
    getState: () => ({ ...state }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async setAutomaticUpdates(enabled) {
      if (enabled === automaticUpdatesEnabled) return { ok: true, value: { ...state } };
      const currentStatus: UpdateStatus = state;
      if (!enabled) {
        automaticUpdatesEnabled = false;
        automaticGeneration++;
        clearAutomaticCheckTimer();
        cancellationToken?.cancel();
        publish(currentStatus);
      }
      try {
        mkdirSync(stateDirectory, { recursive: true });
        const pendingPath = `${preferencesPath}.pending`;
        try {
          writeFileSync(pendingPath, JSON.stringify({ schemaVersion: 1, automaticUpdatesEnabled: enabled }), { mode: 0o600 });
          renameSync(pendingPath, preferencesPath);
        } finally {
          rmSync(pendingPath, { force: true });
        }
      } catch (failure) {
        const error: OperationError = {
          code: 'UPDATE', message: `Could not save the automatic update preference. ${failure instanceof Error ? failure.message : String(failure)}`,
        };
        return { ok: false, error };
      }
      if (enabled) {
        automaticUpdatesEnabled = true;
        automaticGeneration++;
        publish(currentStatus);
        scheduleAutomaticCheck(5_000);
      }
      if (!enabled && downloadPromise) await downloadPromise;
      return { ok: true, value: { ...state } };
    },
    startAutomaticUpdates() {
      if (automaticUpdatesStarted) return;
      automaticUpdatesStarted = true;
      scheduleAutomaticCheck(5_000);
    },
    stopAutomaticUpdates() {
      automaticUpdatesStarted = false;
      automaticGeneration++;
      clearAutomaticCheckTimer();
      cancellationToken?.cancel();
    },
    checkForUpdates() {
      if (!available) {
        const error: OperationError = { code: 'UPDATE', message: unavailableMessage };
        return Promise.resolve({ ok: false, error });
      }
      if (checkPromise) return checkPromise;
      if (downloadPromise) return Promise.resolve({ ok: false, error: { code: 'UPDATE', message: 'Wait for the update download to finish.' } });
      if (state.status === 'ready') return Promise.resolve({ ok: true, value: { ...state } });

      candidate = null;
      publish({ currentVersion, status: 'checking' });
      checkPromise = Promise.resolve().then(async () => {
        try {
          const result = await updater.checkForUpdates();
          if (!result) throw new Error('The update provider returned no result.');
          candidate = result.isUpdateAvailable && isNewerStable(result.updateInfo.version, currentVersion) ? result.updateInfo : null;
          const next: UpdateStatus = candidate
            ? { currentVersion, status: 'available', candidateVersion: result.updateInfo.version }
            : { currentVersion, status: 'no-update' };
          publish(next);
          return { ok: true, value: { ...state } };
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : String(failure);
          const error: OperationError = { code: 'UPDATE', message: message || 'The update check failed. Try again.' };
          const next: UpdateStatus = { currentVersion, status: 'error', message: error.message };
          publish(next);
          return { ok: false, error };
        } finally {
          checkPromise = null;
        }
      });
      return checkPromise;
    },
    downloadUpdate() {
      if (downloadPromise) return downloadPromise;
      if (!available || !candidate || checkPromise) {
        return Promise.resolve({ ok: false, error: { code: 'UPDATE', message: 'Check for an available update before downloading.' } });
      }
      if (state.status === 'ready') return Promise.resolve({ ok: true, value: { ...state } });
      const updateInfo = candidate;
      const version = updateInfo.version;
      const token = new CancellationToken();
      cancellationToken = token;
      publish({ currentVersion, status: 'downloading', candidateVersion: version });
      downloadPromise = Promise.resolve().then(async (): Promise<Result<UpdateState>> => {
        try {
          const files = await updater.downloadUpdate(token);
          if (token.cancelled) throw new Error('Download cancelled.');
          const artifacts = await verifyDownload(files, updateInfo);
          if (token.cancelled) throw new Error('Download cancelled.');
          const ready: ReadyUpdate = { schemaVersion: 1, version, platform: process.platform, arch: process.arch, artifacts };
          mkdirSync(stateDirectory, { recursive: true });
          const pendingPath = `${readyPath}.pending`;
          try {
            writeFileSync(pendingPath, JSON.stringify(ready), { mode: 0o600 });
            renameSync(pendingPath, readyPath);
          } finally {
            rmSync(pendingPath, { force: true });
          }
          const next: UpdateStatus = { currentVersion, status: 'ready', candidateVersion: version };
          publish(next);
          return { ok: true, value: { ...state } };
        } catch (failure) {
          if (token.cancelled || (failure instanceof Error && failure.name === 'CancellationError')) {
            publish({ currentVersion, status: 'available', candidateVersion: version, message: 'Download cancelled. Choose Download update to try again.' });
            return { ok: false, error: { code: 'UPDATE', message: 'Download cancelled.' } };
          }
          const error: OperationError = { code: 'UPDATE', message: failure instanceof Error ? failure.message : String(failure) };
          publish({ currentVersion, status: 'error', candidateVersion: version, failure: 'download', message: error.message });
          return { ok: false, error };
        } finally {
          downloadPromise = null;
          cancellationToken = null;
        }
      });
      return downloadPromise;
    },
    async cancelUpdateDownload() {
      const activeDownload = downloadPromise;
      cancellationToken?.cancel();
      if (activeDownload) await activeDownload;
      return { ok: true, value: { ...state } };
    },
  };
  return coordinator;
}
