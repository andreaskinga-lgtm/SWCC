import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import electronUpdater from 'electron-updater';
import { createServer } from 'node:http';
import electronTransport from 'electron-updater/out/electronHttpExecutor.js';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const payload = Buffer.from('Controlled updater verified payload\n');
const sha512 = createHash('sha512').update(payload).digest('base64');
const artifactName = `SWCC-${process.env.SWCC_TEST_UPDATER_VERSION ?? '0.3.0'}-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}.${process.platform === 'win32' ? 'exe' : 'zip'}`;
let releaseSlowCheck;

function record(entry) {
  const log = process.env.SWCC_TEST_UPDATER_LOG;
  if (log) appendFileSync(log, `${JSON.stringify(entry)}\n`);
}

if (process.platform === 'win32') {
  const spawn = childProcess.spawn;
  childProcess.spawn = (command, args, options) => {
    const ownedArtifact = join(electron.app.getPath('userData'), 'controlled-updater-cache', artifactName);
    if (command !== ownedArtifact) return spawn(command, args, options);
    record({ type: 'install' });
    const child = new childProcess.ChildProcess();
    child.unref = () => {};
    process.nextTick(() => {
      if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'install-permission')
        child.emit('error', Object.assign(new Error('Cannot update this read-only installation: EACCES.'), { code: 'EACCES' }));
      else child.emit('spawn');
    });
    return child;
  };
  syncBuiltinESMExports();
}

class ControlledUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  downloads = 0;
  checks = 0;

  setFeedURL(options) {
    this.offlineProvider = options.provider === 'custom'
      ? new options.updateProvider(options, this, { executor: null, platform: process.platform, isUseMultipleRangeRequest: false })
      : null;
  }

  async checkForUpdates() {
    if (this.offlineProvider) return { isUpdateAvailable: true, updateInfo: await this.offlineProvider.getLatestVersion() };
    this.checks++;
    record({
      type: 'check',
      autoDownload: this.autoDownload,
      autoInstallOnAppQuit: this.autoInstallOnAppQuit,
      allowPrerelease: this.allowPrerelease,
      allowDowngrade: this.allowDowngrade,
    });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'slow-check' && this.checks === 2) {
      await new Promise(resolve => { releaseSlowCheck = resolve; });
    } else {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'failure') {
      throw new Error('The controlled release service failed.');
    }

    const version = process.env.SWCC_TEST_UPDATER_VERSION ?? '0.3.0';
    const updateInfo = {
      version, files: [{ url: artifactName, sha512, size: payload.length }],
      releaseDate: new Date().toISOString(),
    };
    const isUpdateAvailable = ['available', 'invalid', 'cancelled-late', 'interrupted', 'install-permission'].includes(process.env.SWCC_TEST_UPDATER_SCENARIO);
    this.emit(isUpdateAvailable ? 'update-available' : 'update-not-available', updateInfo);
    return { isUpdateAvailable, updateInfo };
  }

  async downloadUpdate(cancellationToken) {
    if (this.offlineProvider) {
      return this.offlineProvider.resolveFiles(await this.offlineProvider.getLatestVersion()).map(file => fileURLToPath(file.url));
    }
    this.downloads++;
    record({ type: 'download', autoInstallOnAppQuit: this.autoInstallOnAppQuit });
    cancellationToken?.onCancel(() => record({ type: 'cancel' }));
    this.emit('download-progress', {
      percent: 50, transferred: payload.length / 2, total: payload.length, bytesPerSecond: 100,
    });
    const directory = join(electron.app.getPath('userData'), 'controlled-updater-cache');
    mkdirSync(directory, { recursive: true });
    const file = join(directory, artifactName);
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'cancelled-late') {
      const cancelled = new Promise(resolve => {
        cancellationToken?.onCancel(() => resolve());
      });
      setTimeout(() => {
        writeFileSync(file, payload);
        this.emit('update-downloaded', {
          version: process.env.SWCC_TEST_UPDATER_VERSION ?? '0.3.0', downloadedFile: file,
        });
      }, 700);
      await cancelled;
      return [file];
    }
    await new Promise(resolve => setTimeout(resolve, 700));
    writeFileSync(file, process.env.SWCC_TEST_UPDATER_SCENARIO === 'invalid' && this.downloads === 1
      ? Buffer.from('Invalid downloaded payload\n') : payload);
    this.emit('update-downloaded', {
      version: process.env.SWCC_TEST_UPDATER_VERSION ?? '0.3.0', downloadedFile: file,
    });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'interrupted' && this.downloads === 1) {
      writeFileSync(file, 'Partial');
      const error = new Error('The controlled download was interrupted.');
      this.emit('error', error);
      throw error;
    }
    return [file];
  }

  quitAndInstall() {
    record({ type: 'install' });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'install-permission') {
      setTimeout(() => this.emit('error', new Error('Cannot update this read-only installation: EACCES.')), 100);
      return;
    }
    electron.app.quit();
  }
}

async function realMacUpdater() {
  const root = electron.app.getPath('userData');
  const scenario = process.env.SWCC_TEST_UPDATER_SCENARIO;
  const files = scenario === 'upstream-combined'
    ? ['x64', 'arm64'].map(architecture => ({
      url: `SWCC-0.3.0-mac-${architecture}.zip`, sha512, size: payload.length,
    }))
    : [{ url: scenario === 'upstream-x64-fallback' ? 'SWCC-0.3.0-mac-x64.zip'
      : scenario === 'upstream-dmg-only' ? 'SWCC-0.3.0-mac-arm64.dmg' : artifactName, sha512, size: payload.length }];
  const configPath = join(root, 'controlled-app-update.yml');
  writeFileSync(configPath, JSON.stringify({ updaterCacheDirName: 'upstream-cache' }));
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    record({ type: 'request', path });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'upstream-offline-install') {
      response.writeHead(503).end('Release transport is offline.');
      return;
    }
    if (path === '/latest-mac.yml') {
      response.end(JSON.stringify({
        version: '0.3.0', releaseDate: '2026-11-28T00:00:00Z',
        files,
      }));
    } else if (files.some(file => path === `/${file.url}`)) {
      response.setHeader('Content-Length', payload.length);
      response.end(process.env.SWCC_TEST_UPDATER_SCENARIO === 'upstream-invalid'
        ? Buffer.alloc(payload.length, 0) : payload);
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  electron.app.on('quit', () => server.close());
  const nativeUpdater = electron.autoUpdater;
  let nativeFeed;
  const setFeedURL = nativeUpdater.setFeedURL.bind(nativeUpdater);
  nativeUpdater.setFeedURL = options => {
    record({ type: 'native-feed' });
    nativeFeed = options;
    setFeedURL(options);
  };
  nativeUpdater.checkForUpdates = () => {
    record({ type: 'native-check' });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO?.endsWith('-install')) {
      void (async () => {
        const response = await fetch(nativeFeed.url, { headers: nativeFeed.headers });
        if (!response.ok) throw new Error('The native cache feed is unavailable.');
        const feed = await response.json();
        const artifact = await fetch(feed.url);
        if (!artifact.ok) throw new Error('The native cached artifact is unavailable.');
        const downloaded = Buffer.from(await artifact.arrayBuffer());
        if (!downloaded.equals(payload)) throw new Error('The native cached artifact does not match.');
        record({ type: 'native-payload', payload: downloaded.toString('utf8') });
        nativeUpdater.emit('update-downloaded');
      })().catch(failure => nativeUpdater.emit('error', failure));
      return;
    }
    throw new Error('An ordinary download must not stage a native install.');
  };
  nativeUpdater.quitAndInstall = () => {
    record({ type: 'native-install' });
    if (process.env.SWCC_TEST_UPDATER_SCENARIO?.endsWith('-install')) {
      electron.app.quit();
      return;
    }
    throw new Error('No installation was requested.');
  };
  const updater = new electronUpdater.MacUpdater(undefined, {
    version: electron.app.getVersion(), name: 'SWCC', isPackaged: true,
    appUpdateConfigPath: configPath, userDataPath: root, baseCachePath: root,
    whenReady: () => electron.app.whenReady(),
    quit: () => electron.app.quit(), relaunch: () => electron.app.relaunch(),
    onQuit: handler => electron.app.once('quit', (_event, exitCode) => handler(exitCode)),
  });
  // Constructor injection isolates upstream files; use its real Electron transport.
  updater.httpExecutor = new electronTransport.ElectronHttpExecutor();
  updater.disableDifferentialDownload = true;
  const setSource = updater.setFeedURL.bind(updater);
  const controlledSource = { provider: 'generic', url: `http://127.0.0.1:${server.address().port}` };
  updater.setFeedURL = options => setSource(options.provider === 'github' ? controlledSource : options);
  updater.setFeedURL(controlledSource);
  return updater;
}

export const autoUpdater = process.env.SWCC_TEST_UPDATER_SCENARIO?.startsWith('upstream')
  ? await realMacUpdater() : new ControlledUpdater();

function createControlledClock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  const clock = {
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { due: now + Math.max(0, Number(delay) || 0), callback });
      return id;
    },
    clearTimeout(id) {
      timers.delete(Number(id));
    },
  };
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'POST' && url.pathname === '/release-check') {
      releaseSlowCheck?.();
      releaseSlowCheck = undefined;
      response.writeHead(204).end();
      return;
    }
    const milliseconds = Number(url.searchParams.get('milliseconds'));
    if (request.method !== 'POST' || url.pathname !== '/advance' || !Number.isSafeInteger(milliseconds) || milliseconds < 0) {
      response.writeHead(400).end();
      return;
    }
    const target = now + milliseconds;
    let fired = 0;
    while (true) {
      const due = [...timers.entries()]
        .filter(([, timer]) => timer.due <= target)
        .sort((left, right) => left[1].due - right[1].due || left[0] - right[0])[0];
      if (!due) break;
      const [id, timer] = due;
      timers.delete(id);
      now = timer.due;
      timer.callback();
      if (++fired > 1000) throw new Error('The controlled updater clock exceeded its timer limit.');
    }
    now = target;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ now }));
  });
  server.listen(0, '127.0.0.1', () => {
    const controlFile = process.env.SWCC_TEST_CLOCK_CONTROL_FILE;
    if (controlFile) {
      mkdirSync(dirname(controlFile), { recursive: true });
      writeFileSync(controlFile, JSON.stringify({ port: server.address().port }));
    }
  });
  electron.app.once('will-quit', () => server.close());
  return clock;
}

export const clock = process.env.SWCC_TEST_CONTROLLED_CLOCK === '1' ? createControlledClock() : undefined;
