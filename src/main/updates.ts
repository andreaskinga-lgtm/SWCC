import electronUpdater from 'electron-updater';
import electron from 'electron';
import type { AppUpdater, CancellationToken as DownloadCancellationToken, UpdateInfo } from 'electron-updater';
import type { WindowsUpdateInfo } from 'builder-util-runtime';
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider.js';
import providerFiles from 'electron-updater/out/providers/Provider.js';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { access, lstat, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { OperationError, Result, UpdateState } from '../shared/application.js';

const { CancellationToken, Provider, MacUpdater } = electronUpdater;
const { findFile, getFileList, resolveFiles } = providerFiles;
const releaseSource = { provider: 'github' as const, owner: 'andreaskinga-lgtm', repo: 'SWCC' };

export function isArm64Mac(): boolean {
  let translated = false;
  let armKernel = false;
  try { translated = execFileSync('sysctl', ['sysctl.proc_translated'], { encoding: 'utf8' }).includes('sysctl.proc_translated: 1'); }
  catch { /* Intel macOS may not expose the Rosetta key. */ }
  try { armKernel = execFileSync('uname', ['-a'], { encoding: 'utf8' }).includes('ARM'); }
  catch { /* The running architecture remains authoritative if probing fails. */ }
  return process.arch === 'arm64' || translated || armKernel;
}

class MacFileSelector extends MacUpdater {
  static select(files: ReturnType<typeof resolveFiles>, arm64: boolean) {
    const compatible = this.filterFilesForArch(files, arm64);
    return compatible.length ? findFile(compatible, 'zip', ['pkg', 'dmg']) : null;
  }
}

export function selectSupportedUpdateFile(info: UpdateInfo) {
  const files = resolveFiles(info, new URL('https://updates.invalid/'));
  let selected: ReturnType<typeof findFile> = null;
  if (process.platform === 'darwin' && ['x64', 'arm64'].includes(process.arch)) {
    // Use upstream's architecture preference and file selection, including Rosetta.
    const compatible = MacFileSelector.select(files, isArm64Mac());
    selected = compatible?.url.pathname.toLowerCase().endsWith('.zip') ? compatible : null;
  }
  if (process.platform === 'win32' && process.arch === 'x64' && !(info as WindowsUpdateInfo).packages) {
    const compatible = findFile(files, 'exe');
    // NSIS's selector can fall back to any EXE; this app ships only this x64,
    // full per-user installer contract (not web installers or other targets).
    selected = compatible && basename(decodeURIComponent(compatible.url.pathname)) === `SWCC-${info.version}-win-x64.exe`
      ? compatible : null;
  }
  if (selected && (!/^(?:[A-Za-z0-9+/]{86}==|[a-fA-F0-9]{128})$/.test(selected.info.sha512)
    || (selected.info.size !== undefined && (!Number.isSafeInteger(selected.info.size) || selected.info.size <= 0))))
    throw new Error('The compatible update payload has invalid integrity metadata. Check for updates and try again.');
  return selected;
}

export type UpdateProvider = Pick<AppUpdater,
  'autoDownload' | 'autoInstallOnAppQuit' | 'allowPrerelease' | 'allowDowngrade' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'setFeedURL' | 'on'>;

export interface UpdateCoordinator {
  initialize(): Promise<void>;
  getState(): UpdateState;
  dismissReadyUpdateNotice(): Promise<Result<UpdateState>>;
  setAutomaticUpdates(enabled: boolean): Promise<Result<UpdateState>>;
  startAutomaticUpdates(): void;
  stopAutomaticUpdates(): void;
  checkForUpdates(): Promise<Result<UpdateState>>;
  downloadUpdate(): Promise<Result<UpdateState>>;
  cancelUpdateDownload(): Promise<Result<UpdateState>>;
  installReadyUpdate(beforeHandoff: () => void): Promise<Result<void>>;
  subscribe(listener: (state: UpdateState) => void): () => void;
}

export type UpdateClock = Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;

interface VerifiedArtifact {
  path: string;
  sha512: string;
  size: number;
}

interface ReadyUpdate {
  schemaVersion: 2;
  version: string;
  platform: string;
  arch: string;
  artifacts: VerifiedArtifact[];
  updateInfo: UpdateInfo;
}

class ReadyCacheProvider extends Provider<UpdateInfo> {
  private readonly ready: ReadyUpdate;

  constructor(options: Record<string, unknown>, _updater: AppUpdater, runtime: ProviderRuntimeOptions) {
    super(runtime);
    this.ready = options.ready as ReadyUpdate;
  }

  async getLatestVersion() {
    return this.ready.updateInfo;
  }

  resolveFiles() {
    const artifact = this.ready.artifacts[0];
    return [{ url: pathToFileURL(artifact.path), info: matchingFile(this.ready.updateInfo, artifact.path)! }];
  }
}

function matchingFile(info: UpdateInfo, path: string) {
  const selected = selectSupportedUpdateFile(info);
  return selected && basename(decodeURIComponent(selected.url.pathname)) === basename(path) ? selected.info : undefined;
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

function isStableVersion(version: string): boolean {
  const parts = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z.-]+)?$/.exec(version)?.slice(1, 4).map(Number);
  return Boolean(parts && parts.every(Number.isSafeInteger));
}

function readDismissedVersions(path: string): Set<string> {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return new Set();
    const record = parsed as { schemaVersion?: unknown; versions?: unknown };
    if (record.schemaVersion !== 1 || !Array.isArray(record.versions)) return new Set();
    return new Set(record.versions.filter((version): version is string =>
      typeof version === 'string' && isStableVersion(version)));
  } catch {
    return new Set();
  }
}

function readReadyUpdate(value: unknown, currentVersion: string): ReadyUpdate {
  if (!value || typeof value !== 'object') throw new Error('The cached update record is invalid.');
  const record = value as Partial<ReadyUpdate>;
  if (record.schemaVersion !== 2 || typeof record.version !== 'string'
    || !isNewerStable(record.version, currentVersion)
    || record.platform !== process.platform || record.arch !== process.arch
    || !Array.isArray(record.artifacts) || record.artifacts.length !== 1
    || !record.artifacts.every(artifact => artifact && typeof artifact.path === 'string'
      && typeof artifact.sha512 === 'string' && Number.isSafeInteger(artifact.size) && artifact.size > 0)
    || !record.updateInfo || record.updateInfo.version !== record.version
    || !Array.isArray(record.updateInfo.files)
    || !record.updateInfo.files.every(file => file && typeof file.url === 'string' && typeof file.sha512 === 'string'))
    throw new Error('The cached update is invalid or incompatible with this app.');
  const artifact = record.artifacts[0];
  const file = matchingFile(record.updateInfo, artifact.path);
  if (!file || file.sha512 !== artifact.sha512 || file.size !== artifact.size)
    throw new Error('The cached update has no matching verified release metadata. Check for updates and download again.');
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
  const file = matchingFile(info, path);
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
  installationPath?: string,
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
  let installing = false;
  const listeners = new Set<(state: UpdateState) => void>();
  const readyPath = join(stateDirectory, 'ready.json');
  const dismissedVersionsPath = join(stateDirectory, 'notice-dismissals.json');
  let dismissedVersions = readDismissedVersions(dismissedVersionsPath);
  const preferencesPath = join(stateDirectory, 'preferences.json');
  let automaticUpdatesStarted = false;
  let automaticGeneration = 0;
  let automaticCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let coordinator: UpdateCoordinator | null = null;

  function publish(next: UpdateStatus) {
    if (next.status === 'ready' && next.candidateVersion && dismissedVersions.has(next.candidateVersion))
      next = { ...next, noticeDismissed: true };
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

  function persistDismissedVersions(versions: Set<string>) {
    mkdirSync(stateDirectory, { recursive: true });
    const pendingPath = `${dismissedVersionsPath}.pending`;
    try {
      writeFileSync(pendingPath, JSON.stringify({ schemaVersion: 1, versions: [...versions].sort() }), { mode: 0o600 });
      renameSync(pendingPath, dismissedVersionsPath);
    } finally {
      rmSync(pendingPath, { force: true });
    }
  }

  async function prepareReadyCache(ready: ReadyUpdate) {
    // The public cache path still performs upstream integrity checks. A file URI
    // makes a cache miss fail locally rather than turning readiness into traffic.
    updater.setFeedURL({ provider: 'custom', updateProvider: ReadyCacheProvider, ready });
    try {
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable || result.updateInfo.version !== ready.version)
        throw new Error('The cached release cannot be installed by this app. Check for updates and download again.');
      const artifacts = await verifyDownload(await updater.downloadUpdate(), ready.updateInfo);
      if (artifacts[0].path !== ready.artifacts[0].path || artifacts[0].sha512 !== ready.artifacts[0].sha512)
        throw new Error('The updater cache no longer matches the verified download. Check for updates and download again.');
      candidate = ready.updateInfo;
    } finally {
      updater.setFeedURL(releaseSource);
    }
  }

  updater.on('download-progress', progress => {
    if (!downloadPromise || cancellationToken?.cancelled || state.status !== 'downloading') return;
    publish({ ...state, progress: {
      percent: Math.min(100, Math.max(0, progress.percent)),
      transferred: progress.transferred, total: progress.total, bytesPerSecond: progress.bytesPerSecond,
    } });
  });
  function installFailure(failure: unknown): Result<void> {
    installing = false;
    const version = state.candidateVersion!;
    const platform = process.platform === 'darwin' ? 'mac' : 'win';
    const extension = process.platform === 'darwin' ? 'dmg' : 'exe';
    const message = `Restart to update failed. ${failure instanceof Error ? failure.message : String(failure)} If this copy is on a read-only volume, in a restricted location, or lacks permissions, close SWCC and use the matching manual installer in a writable application location. Do not bypass permissions; ask your administrator for managed installations. Request restart again only when ready.`;
    publish({ currentVersion, status: 'ready', candidateVersion: version, failure: 'install', message,
      installerUrl: `https://github.com/andreaskinga-lgtm/SWCC/releases/download/v${version}/SWCC-${version}-${platform}-${process.arch}.${extension}` });
    return { ok: false, error: { code: 'UPDATE', message } };
  }
  updater.on('error', failure => {
    // Download/check promises are authoritative, including after cancellation.
    if (installing) installFailure(failure);
  });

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
        await prepareReadyCache(ready);
        publish({ currentVersion, status: 'ready', candidateVersion: ready.version });
      } catch (failure) {
        publish({ currentVersion, status: 'error', failure: 'cache',
          message: `The cached update is unavailable. Check for updates and download again. ${failure instanceof Error ? failure.message : String(failure)}` });
      }
    },
    getState: () => ({ ...state }),
    async dismissReadyUpdateNotice() {
      if (state.status !== 'ready' || !state.candidateVersion)
        return { ok: false, error: { code: 'UPDATE', message: 'There is no verified update notice to dismiss.' } };
      const version = state.candidateVersion;
      const nextVersions = new Set(dismissedVersions);
      nextVersions.add(version);
      try {
        if (!dismissedVersions.has(version)) persistDismissedVersions(nextVersions);
        dismissedVersions = nextVersions;
      } catch (failure) {
        const detail = failure instanceof Error ? failure.message : String(failure);
        return { ok: false, error: { code: 'UPDATE', message: `Could not remember that this update notice was dismissed. ${detail}` } };
      }
      publish({ ...state, noticeDismissed: true });
      return { ok: true, value: { ...state } };
    },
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
      if (installing) return Promise.resolve({ ok: false, error: { code: 'UPDATE', message: 'An explicit update installation is in progress.' } });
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
          candidate = result.isUpdateAvailable && isNewerStable(result.updateInfo.version, currentVersion)
            && selectSupportedUpdateFile(result.updateInfo)
            ? { ...result.updateInfo, files: getFileList(result.updateInfo) } : null;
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
      if (installing) return Promise.resolve({ ok: false, error: { code: 'UPDATE', message: 'An explicit update installation is in progress.' } });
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
          const updateMetadata: UpdateInfo = { ...updateInfo, files: updateInfo.files.map(file => {
            const artifact = artifacts.find(artifact => basename(artifact.path) === basename(decodeURIComponent(new URL(file.url, 'https://updates.invalid/').pathname)));
            return artifact ? { ...file, size: artifact.size } : file;
          }) };
          const ready: ReadyUpdate = { schemaVersion: 2, version, platform: process.platform, arch: process.arch, artifacts, updateInfo: updateMetadata };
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
    async installReadyUpdate(beforeHandoff) {
      if (!available || state.status !== 'ready')
        return { ok: false, error: { code: 'UPDATE', message: 'Download and verify an update before restarting to update.' } };
      let ready: ReadyUpdate;
      try {
        ready = readReadyUpdate(JSON.parse(await readFile(readyPath, 'utf8')) as unknown, currentVersion);
        for (const artifact of ready.artifacts) await verifyArtifact(artifact);
      } catch (failure) {
        candidate = null;
        const message = `The cached update is unavailable. Check for updates and download again. ${failure instanceof Error ? failure.message : String(failure)}`;
        publish({ currentVersion, status: 'error', failure: 'cache', message });
        return { ok: false, error: { code: 'UPDATE', message } };
      }
      try {
        if (installationPath) {
          try {
            await access(installationPath, constants.W_OK);
            await access(dirname(installationPath), constants.W_OK);
          } catch {
            throw new Error('This installed copy or its containing application folder is read-only or not writable by your account.');
          }
        }
        if (!candidate) await prepareReadyCache(ready);
        const files = candidate?.files as (UpdateInfo['files'][number] & { isAdminRightsRequired?: boolean })[] | undefined;
        if (files?.some(file => file.isAdminRightsRequired))
          throw new Error('This release requires administrator-managed installation. Use its manual installer with your administrator.');
        installing = true;
        publish({ currentVersion, status: 'installing', candidateVersion: ready.version, message: 'Restarting to update…' });
        if (process.platform === 'win32') {
          // NsisUpdater retries EACCES/UNKNOWN using elevate.exe. Launch only the
          // upstream-verified per-user installer; do not approve quit on denial.
          const child = spawn(ready.artifacts[0].path, ['--updated', '--force-run', '/currentuser'], {
            detached: true, stdio: 'ignore', shell: false,
          });
          await new Promise<void>((resolve, reject) => {
            child.once('error', reject);
            child.once('spawn', resolve);
          });
          child.unref();
          beforeHandoff();
          setImmediate(() => {
            electron.autoUpdater.emit('before-quit-for-update');
            electron.app.quit();
          });
        } else {
          beforeHandoff();
          updater.quitAndInstall(false, true);
        }
        if (!installing) return { ok: false, error: { code: 'UPDATE', message: state.message! } };
        return { ok: true, value: undefined };
      } catch (failure) {
        return installFailure(failure);
      }
    },
  };
  return coordinator;
}
