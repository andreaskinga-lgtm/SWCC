import { afterEach, expect, test, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChildProcess, execFileSync, spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'node:http';
import type { UpdateInfo } from 'electron-updater';
import { createUpdateCoordinator, selectSupportedUpdateFile } from '../src/main/updates.js';
import type { UpdateCoordinator, UpdateProvider } from '../src/main/updates.js';
import { serveInstalledUpdatePayload } from './desktop/installed-update-helpers.js';

vi.mock('node:child_process', async importOriginal => {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original, execFileSync: vi.fn(original.execFileSync), spawn: vi.fn(original.spawn) };
});
vi.mock('electron', () => ({
  default: { app: { quit: vi.fn() }, autoUpdater: { emit: vi.fn() } },
}));

const payload = Buffer.from('Verified update payload');
const sha512 = createHash('sha512').update(payload).digest('base64');
const roots: string[] = [];
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const originalArch = Object.getOwnPropertyDescriptor(process, 'arch')!;

afterEach(() => {
  Object.defineProperty(process, 'platform', originalPlatform);
  Object.defineProperty(process, 'arch', originalArch);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.mocked(execFileSync).mockReset();
  vi.mocked(electron.app.quit).mockReset();
  vi.useRealTimers();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function target(platform: string, arch: string, rosetta = false) {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  Object.defineProperty(process, 'arch', { value: arch, configurable: true });
  vi.mocked(execFileSync).mockImplementation((program) => {
    if (program === 'sysctl') return `sysctl.proc_translated: ${rosetta ? 1 : 0}`;
    if (program === 'uname') return rosetta || arch === 'arm64' ? 'Darwin ARM64' : 'Darwin X86_64';
    throw new Error(`Unexpected architecture probe: ${program}`);
  });
}

function provider(files: UpdateInfo['files'], options: { root?: string; version?: string } = {}) {
  const root = options.root ?? resolve('.work', `update-review-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  const info: UpdateInfo = {
    version: options.version ?? '0.3.0', releaseDate: '2026-11-28T00:00:00Z', files, path: files[0].url, sha512: files[0].sha512,
  };
  class Updater extends EventEmitter {
    autoDownload = true;
    autoInstallOnAppQuit = true;
    allowPrerelease = true;
    allowDowngrade = true;
    setFeedURL = vi.fn();
    quitAndInstall = vi.fn();
    checkForUpdates = vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: info, versionInfo: info }));
    downloadUpdate = vi.fn(async () => {
      const path = resolve(root, files[0].url);
      writeFileSync(path, payload);
      return [path];
    });
  }
  const updater = new Updater();
  return { updater, coordinator: createUpdateCoordinator(updater as unknown as UpdateProvider, '0.2.0', true, root), root, info };
}

const updateFiles = [{ url: 'SWCC-0.3.0-win-x64.exe', sha512, size: payload.length }];

function reaches(coordinator: UpdateCoordinator, status: ReturnType<UpdateCoordinator['getState']>['status']) {
  return new Promise<void>(resolveState => {
    const unsubscribe = coordinator.subscribe(state => {
      if (state.status === status) { unsubscribe(); resolveState(); }
    });
  });
}

test('automatic checks wait for startup, never overlap, repeat six hours after completion, and stop on exit', async () => {
  vi.useFakeTimers();
  target('win32', 'x64');
  const { coordinator, updater, info } = provider(updateFiles);
  let releaseCheck!: () => void;
  updater.checkForUpdates.mockImplementationOnce(() => new Promise(resolveCheck => {
    releaseCheck = () => resolveCheck({ isUpdateAvailable: false, updateInfo: info, versionInfo: info });
  }));
  updater.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: info, versionInfo: info });
  await coordinator.initialize();
  coordinator.startAutomaticUpdates();
  coordinator.startAutomaticUpdates();
  await vi.advanceTimersByTimeAsync(4_999);
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(coordinator.getState().status).toBe('checking');
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  const checked = reaches(coordinator, 'no-update');
  releaseCheck();
  await checked;
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000 - 1);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
  coordinator.stopAutomaticUpdates();
  await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
});

test('an automatic integrity failure retries successfully on the next six-hour check', async () => {
  vi.useFakeTimers();
  target('win32', 'x64');
  const { coordinator, updater, root } = provider(updateFiles);
  updater.downloadUpdate.mockImplementationOnce(async () => {
    const path = resolve(root, updateFiles[0].url);
    writeFileSync(path, Buffer.alloc(payload.length, 0));
    return [path];
  });
  await coordinator.initialize();
  const failed = reaches(coordinator, 'error');
  coordinator.startAutomaticUpdates();
  await vi.advanceTimersByTimeAsync(5_000);
  await failed;
  expect(coordinator.getState()).toMatchObject({ status: 'error', failure: 'download', message: expect.stringContaining('integrity') });
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000 - 1);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  const ready = reaches(coordinator, 'ready');
  await vi.advanceTimersByTimeAsync(1);
  await ready;
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  coordinator.stopAutomaticUpdates();
});

test('disabling automatic updates cancels an active download and ignores a late completion', async () => {
  vi.useFakeTimers();
  target('win32', 'x64');
  const { coordinator, updater, root } = provider(updateFiles);
  let finishDownload!: (paths: string[]) => void;
  updater.downloadUpdate.mockImplementationOnce(() => new Promise(resolveDownload => { finishDownload = resolveDownload; }));
  await coordinator.initialize();
  await coordinator.checkForUpdates();
  const downloading = coordinator.downloadUpdate();
  await Promise.resolve();
  const disabled = coordinator.setAutomaticUpdates(false);
  const path = resolve(root, updateFiles[0].url);
  writeFileSync(path, payload);
  finishDownload([path]);
  expect(await downloading).toMatchObject({ ok: false, error: { message: 'Download cancelled.' } });
  expect(await disabled).toMatchObject({ ok: true, value: { automaticUpdatesEnabled: false, status: 'available' } });
  updater.emit('update-downloaded', { version: '0.3.0', downloadedFile: path });
  updater.emit('download-progress', { percent: 100 });
  expect(coordinator.getState()).toMatchObject({ automaticUpdatesEnabled: false, status: 'available' });
  coordinator.startAutomaticUpdates();
  await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  const approveClose = vi.fn();
  expect(await coordinator.installReadyUpdate(approveClose)).toMatchObject({ ok: false });
  expect(approveClose).not.toHaveBeenCalled();
  coordinator.stopAutomaticUpdates();
});

test('disabling automatic updates preserves verified readiness and the preference when the coordinator is recreated', async () => {
  target('win32', 'x64');
  const { coordinator, root } = provider(updateFiles);
  await coordinator.initialize();
  await coordinator.checkForUpdates();
  expect(await coordinator.downloadUpdate()).toMatchObject({ ok: true, value: { status: 'ready' } });
  expect(await coordinator.setAutomaticUpdates(false)).toMatchObject({ ok: true, value: { status: 'ready', automaticUpdatesEnabled: false } });
  const reopened = provider(updateFiles, { root });
  await reopened.coordinator.initialize();
  expect(reopened.coordinator.getState()).toMatchObject({ status: 'ready', candidateVersion: '0.3.0', automaticUpdatesEnabled: false });
  expect(reopened.updater.quitAndInstall).not.toHaveBeenCalled();
});

test.each(['missing', 'partial', 'integrity', 'incompatible', 'invalid record'] as const)(
  'a %s cached update cannot become ready after reopening and can be downloaded again',
  async corruption => {
    target('win32', 'x64');
    const { coordinator, root } = provider(updateFiles);
    await coordinator.checkForUpdates();
    expect(await coordinator.downloadUpdate()).toMatchObject({ ok: true });
    const artifact = resolve(root, updateFiles[0].url);
    const receipt = resolve(root, 'ready.json');
    if (corruption === 'missing') rmSync(artifact);
    if (corruption === 'partial') writeFileSync(artifact, 'Partial');
    if (corruption === 'integrity') writeFileSync(artifact, Buffer.alloc(payload.length, 0));
    if (corruption === 'incompatible') target('win32', 'arm64');
    if (corruption === 'invalid record') writeFileSync(receipt, '{invalid');
    const reopened = provider(updateFiles, { root });
    await reopened.coordinator.initialize();
    expect(reopened.coordinator.getState()).toMatchObject({ status: 'error', failure: 'cache' });
    expect(reopened.updater.checkForUpdates).not.toHaveBeenCalled();
    expect(reopened.updater.downloadUpdate).not.toHaveBeenCalled();
    const approveClose = vi.fn();
    expect(await reopened.coordinator.installReadyUpdate(approveClose)).toMatchObject({ ok: false });
    expect(approveClose).not.toHaveBeenCalled();
    target('win32', 'x64');
    expect(await reopened.coordinator.checkForUpdates()).toMatchObject({ ok: true });
    expect(await reopened.coordinator.downloadUpdate()).toMatchObject({ ok: true, value: { status: 'ready' } });
  },
);

test.each([
  ['a draft release', '0.3.0', false],
  ['a prerelease', '0.3.0-beta.1', true],
  ['a downgrade', '0.1.0', true],
] as const)('does not offer or download %s', async (_description, version, isUpdateAvailable) => {
  target('win32', 'x64');
  const { coordinator, updater, info } = provider(updateFiles, { version });
  updater.checkForUpdates.mockResolvedValue({ isUpdateAvailable, updateInfo: info, versionInfo: info });
  expect(await coordinator.checkForUpdates()).toMatchObject({ ok: true, value: { status: 'no-update' } });
  expect(await coordinator.downloadUpdate()).toMatchObject({ ok: false });
  expect(updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false, allowPrerelease: false, allowDowngrade: false });
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
});

test('concurrent checks share one provider request without admitting a download during the check', async () => {
  target('win32', 'x64');
  const { coordinator, updater } = provider(updateFiles);
  const first = coordinator.checkForUpdates();
  const second = coordinator.checkForUpdates();
  expect(await coordinator.downloadUpdate()).toMatchObject({ ok: false });
  expect(await Promise.all([first, second])).toEqual([
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: true, status: 'available', candidateVersion: '0.3.0' } },
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: true, status: 'available', candidateVersion: '0.3.0' } },
  ]);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
});

test('concurrent downloads share one verified payload and reject a competing check', async () => {
  target('win32', 'x64');
  const { coordinator, updater } = provider(updateFiles);
  await coordinator.checkForUpdates();
  const results = await Promise.all([coordinator.downloadUpdate(), coordinator.downloadUpdate(), coordinator.checkForUpdates()]);
  expect(results.slice(0, 2)).toEqual([
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: true, status: 'ready', candidateVersion: '0.3.0' } },
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: true, status: 'ready', candidateVersion: '0.3.0' } },
  ]);
  expect(results[2]).toMatchObject({ ok: false, error: { message: 'Wait for the update download to finish.' } });
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
});

test('Intel discovery rejects an ARM64-only manifest even when upstream announces availability', async () => {
  vi.useFakeTimers();
  target('darwin', 'x64');
  const { coordinator, updater } = provider([{ url: 'SWCC-0.3.0-mac-arm64.zip', sha512, size: payload.length }]);
  expect(await coordinator.checkForUpdates()).toMatchObject({ ok: true, value: { status: 'no-update' } });
  expect((await coordinator.downloadUpdate()).ok).toBe(false);
  coordinator.startAutomaticUpdates();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(coordinator.getState().status).toBe('no-update');
  coordinator.stopAutomaticUpdates();
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
});

test('Windows discovery does not offer an ARM64 executable outside the supported x64 NSIS release contract', async () => {
  target('win32', 'x64');
  const { coordinator, updater } = provider([{ url: 'SWCC-0.3.0-win-arm64.exe', sha512, size: payload.length }]);
  expect(await coordinator.checkForUpdates()).toMatchObject({ ok: true, value: { status: 'no-update' } });
  expect((await coordinator.downloadUpdate()).ok).toBe(false);
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
});

test('discovery rejects a ZIP without usable SHA-512 metadata instead of offering a doomed download', async () => {
  target('darwin', 'arm64');
  const { coordinator } = provider([{ url: 'SWCC-0.3.0-mac-arm64.zip', sha512: 'invalid', size: payload.length }]);
  expect(await coordinator.checkForUpdates()).toMatchObject({ ok: false });
  expect(coordinator.getState().status).toBe('error');
  expect((await coordinator.downloadUpdate()).ok).toBe(false);
});

test('a denied verified per-user NSIS launch never elevates or approves closing the app', async () => {
  target('win32', 'x64');
  const { coordinator, updater } = provider([{ url: 'SWCC-0.3.0-win-x64.exe', sha512, size: payload.length }]);
  await coordinator.checkForUpdates();
  expect((await coordinator.downloadUpdate()).ok).toBe(true);
  const approveClose = vi.fn();
  const result = await coordinator.installReadyUpdate(approveClose);
  expect(result.ok).toBe(false);
  expect(coordinator.getState()).toMatchObject({ status: 'ready', failure: 'install' });
  expect(coordinator.getState().message).toMatch(/EACCES|UNKNOWN|ENOEXEC/);
  expect(coordinator.getState().installerUrl).toContain('SWCC-0.3.0-win-x64.exe');
  expect(approveClose).not.toHaveBeenCalled();
  expect(electron.app.quit).not.toHaveBeenCalled();
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  expect(vi.mocked(spawn).mock.calls.map(call => [call[0], call[1]]))
    .toEqual([[expect.stringContaining('SWCC-0.3.0-win-x64.exe'), ['--updated', '--force-run', '/currentuser']]]);
});

test('UNKNOWN launch errors remain actionable and require fresh consent before a successful non-elevating handoff', async () => {
  target('win32', 'x64');
  const { coordinator, updater } = provider([{ url: 'SWCC-0.3.0-win-x64.exe', sha512, size: payload.length }]);
  await coordinator.checkForUpdates();
  await coordinator.downloadUpdate();
  const child = new ChildProcess();
  vi.spyOn(child, 'unref').mockImplementation(() => {});
  vi.mocked(spawn).mockImplementationOnce(() => {
    queueMicrotask(() => child.emit('error', Object.assign(new Error('Launch denied: UNKNOWN'), { code: 'UNKNOWN' })));
    return child;
  });
  const order: string[] = [];
  const approveClose = vi.fn(() => { order.push('approved'); });
  expect((await coordinator.installReadyUpdate(approveClose)).ok).toBe(false);
  expect(order).toEqual([]);
  expect(electron.app.quit).not.toHaveBeenCalled();
  await new Promise<void>(resolveWait => setImmediate(resolveWait));
  expect(vi.mocked(spawn)).toHaveBeenCalledTimes(1);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();

  vi.mocked(spawn).mockImplementationOnce(() => {
    queueMicrotask(() => { order.push('launched'); child.emit('spawn'); });
    return child;
  });
  vi.mocked(electron.app.quit).mockImplementation(() => { order.push('quit'); });
  expect((await coordinator.installReadyUpdate(approveClose)).ok).toBe(true);
  expect(order).toEqual(['launched', 'approved']);
  await new Promise<void>(resolveWait => setImmediate(resolveWait));
  expect(order).toEqual(['launched', 'approved', 'quit']);
  expect(approveClose).toHaveBeenCalledTimes(1);
  expect(vi.mocked(spawn).mock.calls.every(call => !String(call[0]).includes('elevate.exe'))).toBe(true);
});

for (const [description, arch, rosetta, urls, expected] of [
  ['Intel combined manifest', 'x64', false, ['x64', 'arm64'], 'x64'],
  ['Rosetta combined manifest', 'x64', true, ['x64', 'arm64'], 'arm64'],
  ['ARM64 x64-only fallback', 'arm64', false, ['x64'], 'x64'],
] as const) test(`discovery and download verification honor upstream selection for ${description}`, async () => {
  target('darwin', arch, rosetta);
  const files = urls.map(architecture => ({ url: `SWCC-0.3.0-mac-${architecture}.zip`, sha512, size: payload.length }));
  const { coordinator, updater, root } = provider(files);
  const selectedName = `SWCC-0.3.0-mac-${expected}.zip`;
  expect(selectSupportedUpdateFile({
    version: '0.3.0', releaseDate: '2026-11-28T00:00:00Z', files, path: files[0].url, sha512,
  })?.info.url).toBe(selectedName);
  expect((await coordinator.checkForUpdates()).ok).toBe(true);
  if (expected === 'arm64') {
    expect(await coordinator.downloadUpdate()).toMatchObject({ ok: false });
    expect(coordinator.getState().message).toContain('no matching integrity metadata');
  }
  updater.downloadUpdate.mockImplementationOnce(async () => {
    const path = resolve(root, selectedName);
    writeFileSync(path, payload);
    return [path];
  });
  expect(await coordinator.downloadUpdate()).toMatchObject({ ok: true, value: { status: 'ready' } });
});

test('the installed x64 fixture serves the upstream-selected ARM64 payload on Rosetta rather than returning 404', async () => {
  target('darwin', 'x64', true);
  const x64 = 'SWCC-0.3.0-mac-x64.zip';
  const arm64 = 'SWCC-0.3.0-mac-arm64.zip';
  const { root } = provider([{ url: x64, sha512, size: payload.length }]);
  const artifacts = { [x64]: resolve(root, x64), [arm64]: resolve(root, arm64) };
  writeFileSync(artifacts[x64], 'Intel ZIP');
  writeFileSync(artifacts[arm64], 'Apple Silicon ZIP');
  const selected = selectSupportedUpdateFile({
    version: '0.3.0', releaseDate: '2026-11-28T00:00:00Z', path: x64, sha512,
    files: [{ url: x64, sha512 }, { url: arm64, sha512 }],
  });
  expect(selected?.url.pathname).toBe('/SWCC-0.3.0-mac-arm64.zip');
  const server = createServer((request, response) => {
    if (!serveInstalledUpdatePayload({ artifact: artifacts[x64], artifacts }, request.url!, 'valid', response))
      response.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture transport did not start.');
    const response = await fetch(`http://127.0.0.1:${address.port}${selected!.url.pathname}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Apple Silicon ZIP');
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolveClose => server.close(() => resolveClose()));
  }
});
