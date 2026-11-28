import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import yauzl from 'yauzl';
import { closeDesktop, desktopEnvironment } from './environment.js';
import { dismissActionFeedback, expectActionFeedback } from './feedback-helpers.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;
let updaterLog: string;
let updaterClockFile: string;
let backupOutput: string | undefined;

async function openUpdates(
  scenario: string | null,
  version = '0.3.0',
  reopen = false,
  automaticUpdates = false,
  controlledClock = false,
) {
  if (!reopen) root = resolve('.work', `desktop-updates-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  updaterLog = resolve(root, 'updater.log');
  updaterClockFile = resolve(root, 'clock-control.json');
  if (controlledClock) rmSync(updaterClockFile, { force: true });
  if (!reopen && scenario && !automaticUpdates) {
    const updatesDirectory = resolve(root, 'updates');
    mkdirSync(updatesDirectory, { recursive: true });
    writeFileSync(resolve(updatesDirectory, 'preferences.json'), JSON.stringify({
      schemaVersion: 1, automaticUpdatesEnabled: false,
    }));
  }
  const updaterEnvironment = scenario ? {
    SWCC_TEST_UPDATER_MODULE: resolve('tests/desktop/controlled-updater.mjs'),
    SWCC_TEST_UPDATER_SCENARIO: scenario,
    SWCC_TEST_UPDATER_VERSION: version,
    SWCC_TEST_UPDATER_LOG: updaterLog,
    SWCC_TEST_CONTROLLED_CLOCK: controlledClock ? '1' : '',
    SWCC_TEST_CLOCK_CONTROL_FILE: controlledClock ? updaterClockFile : '',
  } : {
    SWCC_TEST_UPDATER_MODULE: '',
    SWCC_TEST_UPDATER_SCENARIO: '',
    SWCC_TEST_UPDATER_VERSION: '',
    SWCC_TEST_UPDATER_LOG: updaterLog,
    SWCC_TEST_CONTROLLED_CLOCK: '',
    SWCC_TEST_CLOCK_CONTROL_FILE: '',
  };
  desktop = await electron.launch({
    args: ['.', `--user-data-dir=${root}`],
    env: desktopEnvironment(updaterEnvironment),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  expect(page.url()).toMatch(/^file:/);
  const acknowledge = page.getByRole('button', { name: 'I understand' });
  if (await acknowledge.isVisible()) await acknowledge.click();
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
}

async function advanceUpdaterClock(milliseconds: number) {
  await expect.poll(() => existsSync(updaterClockFile)).toBe(true);
  const { port } = JSON.parse(readFileSync(updaterClockFile, 'utf8')) as { port: number };
  const response = await fetch(`http://127.0.0.1:${port}/advance?milliseconds=${milliseconds}`, { method: 'POST' });
  expect(response.ok).toBe(true);
}

async function releaseUpdaterCheck() {
  const { port } = JSON.parse(readFileSync(updaterClockFile, 'utf8')) as { port: number };
  const response = await fetch(`http://127.0.0.1:${port}/release-check`, { method: 'POST' });
  expect(response.ok).toBe(true);
}

function updaterCalls(): { type: string; [key: string]: unknown }[] {
  if (!existsSync(updaterLog)) return [];
  return readFileSync(updaterLog, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  if (root) rmSync(root, { recursive: true, force: true });
  if (backupOutput) {
    rmSync(backupOutput, { force: true });
    backupOutput = undefined;
  }
});

test('automatic updates are enabled by default and manual-only mode persists across reopening', async () => {
  await openUpdates('available', '0.3.0', false, true, true);
  const automaticUpdates = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await expect(automaticUpdates).toBeChecked();
  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls()).toEqual([]);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is available');
  expect(updaterCalls().map(call => call.type)).toEqual(['check']);

  await desktop.close();
  await openUpdates('available', '0.3.0', true, true, true);
  const persistedPreference = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await expect(persistedPreference).not.toBeChecked();
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls().map(call => call.type)).toEqual(['check']);
});

test('automatic mode checks and downloads a newer stable release after startup', async () => {
  await openUpdates('available', '0.3.0', false, true, true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).toBeChecked();
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

test('turning off automatic updates cancels the download and ignores a late completion', async () => {
  await openUpdates('cancelled-late', '0.3.0', false, true, true);
  const automaticUpdates = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Downloading version 0.3.0');

  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'cancel']);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Download cancelled');
  await page.waitForTimeout(800);
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText('Version 0.3.0 is ready');
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'cancel']);
});

test('automatic download failures retry on a later check without blocking the app', async () => {
  await openUpdates('invalid', '0.3.0', false, true, true);
  const status = page.getByRole('status', { name: 'Update status' });
  await advanceUpdaterClock(60_000);
  await expect(status).toContainText('Update download failed');
  await expect(status).toContainText('integrity');
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);

  await advanceUpdaterClock(6 * 60 * 60 * 1000 - 1);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);
  await advanceUpdaterClock(1);
  await expect(status).toContainText('Version 0.3.0 is ready');
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'check', 'download']);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('disabling automatic updates retains a verified update across reopening', async () => {
  await openUpdates('available', '0.3.0', false, true, true);
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');

  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');

  await desktop.close();
  await openUpdates('failure', '0.3.0', true, true, true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);
});

test('automatic checks wait six hours, do not overlap, and stop when the app exits', async () => {
  await openUpdates('slow-check', '0.3.0', false, true, true);
  const status = page.getByRole('status', { name: 'Update status' });
  await advanceUpdaterClock(60_000);
  await expect(status).toContainText('No newer stable version is available');
  expect(updaterCalls().filter(call => call.type === 'check')).toHaveLength(1);

  await advanceUpdaterClock(6 * 60 * 60 * 1000 - 1);
  expect(updaterCalls().filter(call => call.type === 'check')).toHaveLength(1);
  await advanceUpdaterClock(1);
  await expect.poll(() => updaterCalls().filter(call => call.type === 'check').length).toBe(2);
  await expect(status).toContainText('Checking for updates');

  await advanceUpdaterClock(6 * 60 * 60 * 1000);
  expect(updaterCalls().filter(call => call.type === 'check')).toHaveLength(2);
  await releaseUpdaterCheck();
  await expect(status).toContainText('No newer stable version is available');
  await advanceUpdaterClock(6 * 60 * 60 * 1000 - 1);
  expect(updaterCalls().filter(call => call.type === 'check')).toHaveLength(2);
  await advanceUpdaterClock(1);
  await expect.poll(() => updaterCalls().filter(call => call.type === 'check').length).toBe(3);

  const process = desktop.process();
  await desktop.close();
  const checksAtExit = updaterCalls().filter(call => call.type === 'check').length;
  await new Promise(resolveDelay => setTimeout(resolveDelay, 150));
  expect(updaterCalls().filter(call => call.type === 'check')).toHaveLength(checksAtExit);
  expect(process?.exitCode).not.toBeNull();
});

test('checking discovers a newer stable release without downloading it', async () => {
  await openUpdates('available');
  await expect(page.getByText('Current version: 0.2.0')).toBeVisible();
  expect(existsSync(updaterLog)).toBe(false);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Checking for updates');
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Version 0.3.0 is available');
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: /restart to update/i })).toHaveCount(0);

  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls).toEqual([{
    type: 'check',
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: false,
    allowDowngrade: false,
  }]);
});

test('explicit download shows progress and verified readiness without installing', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  const progress = page.getByRole('progressbar', { name: 'Update download' });
  await expect(progress).toHaveAttribute('value', '50');
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('50%');
  await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeDisabled();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Version 0.3.0 is ready');
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.map(call => call.type)).toEqual(['check', 'download']);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('an invalid downloaded payload cannot become ready and can be explicitly retried', async () => {
  await openUpdates('invalid');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Update download failed');
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('integrity');
  await page.waitForTimeout(200);
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
  await page.getByRole('button', { name: 'Retry download', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
});

test('a verified update survives ordinary exit and reopening offline without another download', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await desktop.close();
  await openUpdates('failure', '0.3.0', true);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await expect(page.getByText('Current version: 0.2.0')).toBeVisible();
  await desktop.close();
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

for (const corruption of ['missing', 'partial', 'integrity', 'incompatible', 'invalid record'] as const) {
  test(`a ${corruption} cached update is not reported ready after reopening`, async () => {
    await openUpdates('available');
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await page.getByRole('button', { name: 'Download update', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
    await desktop.close();

    const recordPath = resolve(root, 'updates/ready.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    const artifact = record.artifacts[0].path;
    if (corruption === 'missing') rmSync(artifact);
    if (corruption === 'partial') writeFileSync(artifact, 'Partial');
    if (corruption === 'integrity') writeFileSync(artifact, Buffer.alloc(record.artifacts[0].size, 0));
    if (corruption === 'incompatible') writeFileSync(recordPath, JSON.stringify({ ...record, arch: 'unsupported' }));
    if (corruption === 'invalid record') writeFileSync(recordPath, '{invalid');

    await openUpdates('available', '0.3.0', true);
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Update cache failed');
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('download again');
    await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
    expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
      .toEqual(['check', 'download']);
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await page.getByRole('button', { name: 'Download update', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  });
}

test('cancelling a download rejects late completion and never retries without a fresh request', async () => {
  await openUpdates('cancelled-late');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel download', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Download cancelled');
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeEnabled();
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download', 'cancel']);
  await page.waitForTimeout(800);
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText('Version 0.3.0 is ready');
  await desktop.close();
  await openUpdates('available', '0.3.0', true);
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText('Version 0.3.0 is ready');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
});

test('an interrupted download ignores a stale completion event and leaves the app usable', async () => {
  await openUpdates('interrupted');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Update download failed. The controlled download was interrupted.');
  await expect(page.getByRole('button', { name: 'Retry download', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Retry download', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('the bridge coalesces downloads and rejects a competing check', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeEnabled();
  const results = await page.evaluate(() => Promise.all([
    window.swcc.downloadUpdate(), window.swcc.downloadUpdate(), window.swcc.checkForUpdates(),
  ]));
  expect(results).toEqual([
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: false, status: 'ready', candidateVersion: '0.3.0' } },
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: false, status: 'ready', candidateVersion: '0.3.0' } },
    { ok: false, error: { code: 'UPDATE', message: 'Wait for the update download to finish.' } },
  ]);
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

test('the real macOS updater downloads and verifies without staging a native install on ordinary exit', async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await desktop.close();
  await openUpdates('failure', '0.3.0', true);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await desktop.close();
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.filter(call => call.type === 'request').map(call => call.path))
    .toEqual(['/latest-mac.yml', `/SWCC-0.3.0-${process.platform}-${process.arch}.zip`]);
  expect(calls.filter(call => call.type === 'native-feed')).toHaveLength(1);
  expect(calls.filter(call => /native-check|install/.test(call.type))).toEqual([]);
});

test('the real macOS updater rejects an upstream checksum mismatch rather than reporting ready', async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream-invalid');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Update download failed');
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('sha512 checksum mismatch');
  await expect(page.getByRole('button', { name: 'Retry download', exact: true })).toBeEnabled();
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.filter(call => /native-|install/.test(call.type))).toEqual([]);
});

test('full backup and dataset replacement exclude readiness and preserve the installation preference', async () => {
  await openUpdates('available', '0.3.0', false, true, true);
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await navigation.getByRole('button', { name: 'All years', exact: true }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
  const automaticUpdates = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await expect(automaticUpdates).toBeChecked();
  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  const sections = page.getByRole('navigation', { name: 'Settings sections' });
  await sections.getByRole('button', { name: 'Backup & Restore', exact: true }).click();
  const archivePath = backupOutput = `${root}-saved.swcc-backup.zip`;
  await desktop.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, archivePath);
  await page.getByRole('button', { name: 'Create full backup', exact: true }).click();
  await expectActionFeedback(page, 'Full backup saved');
  await dismissActionFeedback(page);
  const entries = await new Promise<string[]>((resolveEntries, reject) => {
    yauzl.open(archivePath, { lazyEntries: true }, (error, archive) => {
      if (error || !archive) { reject(error); return; }
      const names: string[] = [];
      archive.on('entry', entry => { names.push(entry.fileName); archive.readEntry(); });
      archive.on('end', () => resolveEntries(names));
      archive.on('error', reject);
      archive.readEntry();
    });
  });
  expect(entries.some(name => /updates|ready\.json|controlled-updater-cache/.test(name))).toBe(false);
  await navigation.getByRole('button', { name: 'All years', exact: true }).click();
  await page.getByLabel('New package year').fill('2026');
  await page.getByLabel('New package year').press('Enter');
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
  await sections.getByRole('button', { name: 'Backup & Restore', exact: true }).click();
  await page.getByRole('button', { name: 'Preview full backup', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preview full-app restore' })
    .getByRole('button', { name: 'Replace all years', exact: true }).click();
  await expectActionFeedback(page, 'All years restored');
  await dismissActionFeedback(page);
  const restored = await page.evaluate(() => window.swcc.getState());
  expect(restored).toMatchObject({ ok: true, value: { years: [{ year: 2024 }] } });
  await sections.getByRole('button', { name: 'Updates', exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  await desktop.close();
  await openUpdates('failure', '0.3.0', true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.3.0 is ready');
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

for (const [description, version] of [
  ['a draft release', '0.3.0'],
  ['a prerelease', '0.3.0-beta.1'],
  ['a downgrade', '0.1.0'],
  ['an incompatible artifact', '0.3.0'],
] as const) {
  test(`does not offer ${description}`, async () => {
    await openUpdates('ineligible', version);
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Update status' }))
      .toContainText('No newer stable version is available');
    await expect(page.getByRole('button', { name: /download update|restart to update/i })).toHaveCount(0);
    const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(calls).toEqual([{
      type: 'check',
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowPrerelease: false,
      allowDowngrade: false,
    }]);
  });
}

test('reports check failures and lets the user retry', async () => {
  await openUpdates('failure');
  const checkButton = page.getByRole('button', { name: 'Check for updates', exact: true });
  await checkButton.click();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Update check failed. The controlled release service failed.');
  await expect(checkButton).toBeEnabled();
  await checkButton.click();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Update check failed. The controlled release service failed.');
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n')).toHaveLength(2);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('makes update checking unavailable in a development build', async () => {
  await openUpdates(null);
  await expect(page.getByText('Current version: 0.2.0')).toBeVisible();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('unavailable in a development build');
  await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeDisabled();
  expect(existsSync(updaterLog)).toBe(false);
});

test('coalesces concurrent update checks at the main-process boundary', async () => {
  await openUpdates('available');
  const results = await page.evaluate(() => Promise.all([
    window.swcc.checkForUpdates(),
    window.swcc.checkForUpdates(),
  ]));
  expect(results).toEqual([
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: false, status: 'available', candidateVersion: '0.3.0' } },
    { ok: true, value: { currentVersion: '0.2.0', automaticUpdatesEnabled: false, status: 'available', candidateVersion: '0.3.0' } },
  ]);
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls).toHaveLength(1);
});
