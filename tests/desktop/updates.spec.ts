import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import yauzl from 'yauzl';
import { closeDesktop, desktopEnvironment } from './environment.js';
import { dismissActionFeedback, expectActionFeedback } from './feedback-helpers.js';
import { dismissInstalledUpdateNotice } from './installed-update-helpers.js';
import { isArm64Mac } from '../../src/main/updates.js';

const { version: currentVersion }: { version: string } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const [majorVersion, minorVersion] = currentVersion.split('.');
const nextVersion = `${majorVersion}.${Number(minorVersion) + 1}.0`;
const laterVersion = `${majorVersion}.${Number(minorVersion) + 2}.0`;

let desktop: ElectronApplication;
let page: Page;
let root: string;
let updaterLog: string;
let updaterClockFile: string;
let backupOutput: string | undefined;

async function readyUpdate() {
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();
}

async function createPackage() {
  await page.getByRole('navigation').getByRole('button', { name: 'All years', exact: true }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
  const result = await page.evaluate(() => window.swcc.getState());
  if (!result.ok || !result.value.selectedPackage) throw new Error('Package creation failed.');
  return result.value.selectedPackage;
}

function storageFixture(action: string) {
  const executable = createRequire(import.meta.url)('electron') as string;
  const result = spawnSync(executable, ['tests/desktop/storage-fixture.mjs', resolve(root, 'dataset/database.sqlite'), action], {
    env: { ...desktopEnvironment(), ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
}

async function openUpdates(
  scenario: string | null,
  version = nextVersion,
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

function updaterCallTypes() {
  return updaterCalls().map(call => call.type);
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
  await openUpdates('available', nextVersion, false, true, true);
  const automaticUpdates = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await expect(automaticUpdates).toBeChecked();
  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls()).toEqual([]);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is available`);
  expect(updaterCalls().map(call => call.type)).toEqual(['check']);

  await desktop.close();
  await openUpdates('available', nextVersion, true, true, true);
  const persistedPreference = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await expect(persistedPreference).not.toBeChecked();
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls().map(call => call.type)).toEqual(['check']);
});

test('automatic mode checks and downloads a newer stable release after startup', async () => {
  await openUpdates('available', nextVersion, false, true, true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).toBeChecked();
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

test('turning off automatic updates cancels the download and ignores a late completion', async () => {
  await openUpdates('cancelled-late', nextVersion, false, true, true);
  const automaticUpdates = page.getByRole('checkbox', { name: 'Automatically check for and download updates' });
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Downloading version ${nextVersion}`);

  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(automaticUpdates).not.toBeChecked();
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'cancel']);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Download cancelled');
  await page.waitForTimeout(800);
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText(`Version ${nextVersion} is ready`);
  await advanceUpdaterClock(24 * 60 * 60 * 1000);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'cancel']);
});

test('automatic download failures retry on a later check without blocking the app', async () => {
  await openUpdates('invalid', nextVersion, false, true, true);
  const status = page.getByRole('status', { name: 'Update status' });
  await advanceUpdaterClock(60_000);
  await expect(status).toContainText('Update download failed');
  await expect(status).toContainText('integrity');
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);

  await advanceUpdaterClock(6 * 60 * 60 * 1000 - 1);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);
  await advanceUpdaterClock(1);
  await expect(status).toContainText(`Version ${nextVersion} is ready`);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download', 'check', 'download']);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('disabling automatic updates retains a verified update across reopening', async () => {
  await openUpdates('available', nextVersion, false, true, true);
  await advanceUpdaterClock(60_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);

  await page.getByText('Automatically check for and download updates', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);

  await desktop.close();
  await openUpdates('failure', nextVersion, true, true, true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  expect(updaterCalls().map(call => call.type)).toEqual(['check', 'download']);
});

test('automatic checks wait six hours, do not overlap, and stop when the app exits', async () => {
  await openUpdates('slow-check', nextVersion, false, true, true);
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
  await expect(page.getByText(`Current version: ${currentVersion}`)).toBeVisible();
  expect(existsSync(updaterLog)).toBe(false);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Checking for updates');
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText(`Version ${nextVersion} is available`);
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
    .toContainText(`Version ${nextVersion} is ready`);
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.map(call => call.type)).toEqual(['check', 'download']);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('a manually downloaded update shows a quiet notice and Settings badge without interrupting navigation', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Update download' })).toHaveAttribute('value', '50');
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Downloading version ${nextVersion}`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await navigation.getByRole('button', { name: 'All years', exact: true }).click();
  const notice = page.getByRole('status', { name: 'Update ready notice' });
  await expect(notice).toHaveCount(0);
  const yearInput = page.getByLabel('New package year');
  await yearInput.focus();
  await expect(notice).toContainText(`Version ${nextVersion} is ready`);
  await expect(notice.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();
  await expect(yearInput).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(navigation.getByRole('button', { name: 'Settings', exact: true }))
    .toHaveAttribute('aria-describedby', 'settings-update-ready-description');
});

test('Restart to update from the quiet notice uses the guarded save path', async () => {
  await openUpdates('available');
  await readyUpdate();
  await createPackage();
  await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
  storageFixture('true');
  const strengths = page.getByLabel('Strengths');
  await strengths.fill('Retain these edits after a blocked notice restart');
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Not saved');
  await dismissActionFeedback(page);

  const notice = page.getByRole('status', { name: 'Update ready notice' });
  await notice.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expectActionFeedback(page, 'work could not be saved');
  await dismissActionFeedback(page);
  await expect(strengths).toHaveValue('Retain these edits after a blocked notice restart');
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');

  storageFixture('false');
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  await notice.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(updaterCallTypes().filter(type => type === 'install')).toHaveLength(1);
});

test('dismissing a ready notice survives reopening, preserves Settings access, and allows a later version', async () => {
  await openUpdates('available');
  await readyUpdate();
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await dismissInstalledUpdateNotice(page);
  const notice = page.getByRole('status', { name: 'Update ready notice' });
  await expect(notice).toHaveCount(0);
  const settings = navigation.getByRole('button', { name: 'Settings', exact: true });
  await expect(settings).toHaveAttribute('aria-describedby', 'settings-update-ready-description');
  await settings.click();
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();

  expect(await page.evaluate(() => window.swccWindow.close())).toMatchObject({ ok: true });
  await expect.poll(() => desktop.windows().length).toBe(0);
  await openUpdates('failure', nextVersion, true);
  const reopenedNavigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await reopenedNavigation.getByRole('button', { name: 'All years', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update ready notice' })).toHaveCount(0);
  const reopenedSettings = reopenedNavigation.getByRole('button', { name: 'Settings', exact: true });
  await expect(reopenedSettings).toHaveAttribute('aria-describedby', 'settings-update-ready-description');
  await reopenedSettings.click();
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();

  expect(await page.evaluate(() => window.swccWindow.close())).toMatchObject({ ok: true });
  await expect.poll(() => desktop.windows().length).toBe(0);
  rmSync(resolve(root, 'updates/ready.json'), { force: true });
  await openUpdates('available', laterVersion, true);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${laterVersion} is available`);
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${laterVersion} is ready`);
  const laterNavigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await laterNavigation.getByRole('button', { name: 'All years', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update ready notice' })).toContainText(`Version ${laterVersion} is ready`);
});

test('Restart to update explicitly hands a verified update to the installer and closes safely', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download', 'install']);
});

test('a native permission failure keeps SWCC open and offers the matching manual installer', async () => {
  await openUpdates('install-permission');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('read-only');
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('manual installer');
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeEnabled();
  expect(desktop.windows()).toHaveLength(1);
  await desktop.evaluate(({ shell }) => {
    shell.openExternal = async url => {
      process.env.SWCC_TEST_OPENED_INSTALLER = url;
    };
  });
  await page.getByRole('button', { name: 'Open matching release installer', exact: true }).click();
  const platform = process.platform === 'darwin' ? 'mac' : 'win';
  const extension = process.platform === 'darwin' ? 'dmg' : 'exe';
  expect(await desktop.evaluate(() => process.env.SWCC_TEST_OPENED_INSTALLER))
    .toBe(`https://github.com/andreaskinga-lgtm/SWCC/releases/download/v${nextVersion}/SWCC-${nextVersion}-${platform}-${process.arch}.${extension}`);
  await desktop.close();
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download', 'install']);
});

for (const kind of ['activity', 'goal'] as const) test(`an unfinished ${kind} blocks restart with an explanation and keeps its input until deliberately dismissed`, async () => {
  await openUpdates('available');
  await readyUpdate();
  await createPackage();
  await page.getByRole('navigation').getByRole('button', { name: kind === 'activity' ? 'Development plan' : 'Self-assessment', exact: true }).click();
  await page.getByRole('button', { name: kind === 'activity' ? 'Add activity' : 'Add goal', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: kind === 'activity' ? 'Record an activity' : 'Add a learning goal', exact: true });
  const title = dialog.getByLabel(kind === 'activity' ? 'Activity title' : 'Goal title', { exact: true });
  await title.fill(`Keep this unfinished ${kind}`);
  expect(await page.evaluate(() => window.swcc.restartToUpdate())).toEqual({ ok: true, value: undefined });
  await expectActionFeedback(page, 'Finish or deliberately dismiss');
  await dismissActionFeedback(page);
  await expect(title).toHaveValue(`Keep this unfinished ${kind}`);
  expect(updaterCallTypes()).not.toContain('install');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForTimeout(200);
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');
  await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(updaterCallTypes().filter(type => type === 'install')).toHaveLength(1);
});

test('explicit restart flushes pending draft and review input and installs reopened readiness without repeat release requests', async () => {
  await openUpdates('available');
  await readyUpdate();
  const pkg = await createPackage();
  await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
  await page.getByLabel('Strengths').fill('Draft flushed before installer handoff');
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expect.poll(() => desktop.windows().length).toBe(0);
  await openUpdates('available', nextVersion, true);
  expect(await page.evaluate(() => window.swcc.getState()))
    .toMatchObject({ ok: true, value: { selectedPackage: { strengths: 'Draft flushed before installer handoff' } } });
  expect(updaterCallTypes()).toEqual(['check', 'download', 'install']);
  await page.getByRole('navigation').getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expect.poll(() => desktop.windows().length).toBe(0);
  await openUpdates('available', nextVersion, true);
  expect(await page.evaluate(id => window.swcc.getReview(id), pkg.id))
    .toMatchObject({ ok: true, value: { zoom: 125 } });
  expect(updaterCallTypes()).toEqual(['check', 'download', 'install', 'install']);
});

for (const kind of ['draft', 'review'] as const) test(`failed ${kind} saves block restart and preserve input without a queued installation after retry`, async () => {
  await openUpdates('available');
  await readyUpdate();
  await createPackage();
  await page.getByRole('navigation').getByRole('button', { name: kind === 'draft' ? 'Self-assessment' : 'Review', exact: true }).click();
  if (kind === 'review') await expect(page.locator('canvas')).toBeVisible();
  storageFixture(kind === 'draft' ? 'true' : 'review-position-fail');
  if (kind === 'draft') await page.getByLabel('Strengths').fill('Retained after a blocked restart');
  else await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expectActionFeedback(page, 'work could not be saved');
  await dismissActionFeedback(page);
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Not saved');
  if (kind === 'draft') await expect(page.getByLabel('Strengths')).toHaveValue('Retained after a blocked restart');
  else await expect(page.getByRole('button', { name: 'Zoom out', exact: true })).toBeEnabled();
  expect(updaterCallTypes()).not.toContain('install');
  storageFixture(kind === 'draft' ? 'false' : 'review-position-repair');
  await page.getByRole('button', { name: kind === 'draft' ? 'Retry save' : 'Retry review save', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  await page.waitForTimeout(200);
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(updaterCallTypes().filter(type => type === 'install')).toHaveLength(1);
});

for (const kind of ['backup', 'forms', 'portfolio', 'restore'] as const) test(`active ${kind} work blocks restart rather than queuing installation when the native dialog finishes`, async () => {
  await openUpdates('available');
  await readyUpdate();
  const pkg = await createPackage();
  await desktop.evaluate(({ dialog }) => {
    const choose = () => new Promise<Electron.SaveDialogReturnValue & Electron.OpenDialogReturnValue>(resolveDialog => {
      (globalThis as typeof globalThis & { releaseUpdateDialog: () => void }).releaseUpdateDialog =
        () => resolveDialog({ canceled: true, filePath: '', filePaths: [] });
    });
    dialog.showSaveDialog = choose;
    dialog.showOpenDialog = choose;
  });
  const running = page.evaluate(async ({ kind, id }) => {
    if (kind === 'backup') return window.swcc.createFullBackup();
    if (kind === 'restore') return window.swcc.inspectFullBackup();
    if (kind === 'forms') return window.swcc.exportForms({ packageId: id, confirmDraft: true });
    return window.swcc.exportPortfolio({ packageId: id, confirmDraft: true });
  }, { kind, id: pkg.id });
  await expect.poll(() => desktop.evaluate(() =>
    Boolean((globalThis as typeof globalThis & { releaseUpdateDialog?: () => void }).releaseUpdateDialog))).toBe(true);
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expectActionFeedback(page, 'still running');
  await dismissActionFeedback(page);
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');
  await desktop.evaluate(() => {
    (globalThis as typeof globalThis & { releaseUpdateDialog: () => void }).releaseUpdateDialog();
  });
  expect(await running).toMatchObject({ ok: true, value: { cancelled: true } });
  await page.waitForTimeout(200);
  expect(updaterCallTypes()).not.toContain('install');
  await page.evaluate(() => window.swcc.restartToUpdate());
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(updaterCallTypes().filter(type => type === 'install')).toHaveLength(1);
});

for (const failed of [false, true]) test(`restart drains a relevant in-flight evidence mutation ${failed ? 'and blocks its failed save' : 'before installer handoff'}`, async () => {
  await openUpdates('available');
  await readyUpdate();
  const pkg = await createPackage();
  const created = await page.evaluate(record => window.swcc.createActivity({
    packageId: record.id, expectedRevision: record.contentRevision, title: 'Evidence before update', goalIds: [],
  }), pkg);
  if (!created.ok) throw new Error(created.error.message);
  const source = resolve(root, 'pending-evidence.txt');
  if (!failed) writeFileSync(source, 'Evidence mutation completed before installation');
  await desktop.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => new Promise(resolveDialog => {
      (globalThis as typeof globalThis & { releaseUpdateEvidence: () => void }).releaseUpdateEvidence =
        () => resolveDialog({ canceled: false, filePaths: [path] });
    });
  }, source);
  const running = page.evaluate(record => window.swcc.importEvidence({
    packageId: record.id, activityId: record.activities[0].id, expectedRevision: record.contentRevision,
  }), created.value);
  await expect.poll(() => desktop.evaluate(() =>
    Boolean((globalThis as typeof globalThis & { releaseUpdateEvidence?: () => void }).releaseUpdateEvidence))).toBe(true);
  await page.evaluate(() => window.swcc.restartToUpdate());
  await page.waitForTimeout(200);
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');
  await desktop.evaluate(() => {
    (globalThis as typeof globalThis & { releaseUpdateEvidence: () => void }).releaseUpdateEvidence();
  });
  expect((await running).ok).toBe(!failed);
  if (failed) {
    await expectActionFeedback(page, 'Restart to update was blocked');
    await dismissActionFeedback(page);
    await page.waitForTimeout(200);
    expect(updaterCallTypes()).not.toContain('install');
    await page.evaluate(() => window.swcc.restartToUpdate());
  }
  await expect.poll(() => desktop.windows().length).toBe(0);
  if (!failed) {
    await openUpdates('available', nextVersion, true);
    expect(await page.evaluate(id => window.swcc.getEvidence(id), pkg.id))
      .toMatchObject({ ok: true, value: [{ originalName: 'pending-evidence.txt', integrity: 'readable' }] });
  }
});

test('a payload corrupted after readiness cannot be installed or remain installable', async () => {
  await openUpdates('available');
  await readyUpdate();
  const ready = JSON.parse(readFileSync(resolve(root, 'updates/ready.json'), 'utf8'));
  writeFileSync(ready.artifacts[0].path, Buffer.alloc(ready.artifacts[0].size, 0));
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await navigation.getByRole('button', { name: 'All years', exact: true }).click();
  const notice = page.getByRole('status', { name: 'Update ready notice' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expectActionFeedback(page, 'integrity');
  await dismissActionFeedback(page);
  await expect(notice).toHaveCount(0);
  await expect(navigation.getByRole('button', { name: 'Settings', exact: true }))
    .not.toHaveAttribute('aria-describedby', 'settings-update-ready-description');
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
  expect(desktop.windows()).toHaveLength(1);
  expect(updaterCallTypes()).not.toContain('install');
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
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
});

test('a verified update survives ordinary exit and reopening offline without another download', async () => {
  await openUpdates('available');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  const closed = desktop.waitForEvent('close');
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
  await openUpdates('failure', nextVersion, true);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  await expect(page.getByText(`Current version: ${currentVersion}`)).toBeVisible();
  await desktop.close();
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

for (const corruption of ['missing', 'partial', 'integrity', 'incompatible', 'invalid record'] as const) {
  test(`a ${corruption} cached update is not reported ready after reopening`, async () => {
    await openUpdates('available');
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await page.getByRole('button', { name: 'Download update', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
    await desktop.close();

    const recordPath = resolve(root, 'updates/ready.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    const artifact = record.artifacts[0].path;
    if (corruption === 'missing') rmSync(artifact);
    if (corruption === 'partial') writeFileSync(artifact, 'Partial');
    if (corruption === 'integrity') writeFileSync(artifact, Buffer.alloc(record.artifacts[0].size, 0));
    if (corruption === 'incompatible') writeFileSync(recordPath, JSON.stringify({ ...record, arch: 'unsupported' }));
    if (corruption === 'invalid record') writeFileSync(recordPath, '{invalid');

    await openUpdates('available', nextVersion, true);
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Update cache failed');
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText('download again');
    await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
    expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
      .toEqual(['check', 'download']);
    await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await page.getByRole('button', { name: 'Download update', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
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
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText(`Version ${nextVersion} is ready`);
  await desktop.close();
  await openUpdates('available', nextVersion, true);
  await expect(page.getByRole('status', { name: 'Update status' })).not.toContainText(`Version ${nextVersion} is ready`);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
});

test('an interrupted download ignores a stale completion event and leaves the app usable', async () => {
  await openUpdates('interrupted');
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Update download failed. The controlled download was interrupted.');
  await expect(page.getByRole('button', { name: 'Retry download', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Retry download', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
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
    { ok: true, value: { currentVersion, automaticUpdatesEnabled: false, status: 'ready', candidateVersion: nextVersion } },
    { ok: true, value: { currentVersion, automaticUpdatesEnabled: false, status: 'ready', candidateVersion: nextVersion } },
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
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  await desktop.close();
  await openUpdates('failure', nextVersion, true);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  await desktop.close();
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.filter(call => call.type === 'request').map(call => call.path))
    .toEqual(['/latest-mac.yml', `/SWCC-${nextVersion}-${process.platform}-${process.arch}.zip`]);
  expect(calls.filter(call => call.type === 'native-feed')).toHaveLength(1);
  expect(calls.filter(call => /native-check|install/.test(call.type))).toEqual([]);
});

test('the real macOS updater stages and hands off natively only after explicit restart consent', async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream-install');
  await readyUpdate();
  expect(updaterCallTypes().filter(type => /native-check|install/.test(type))).toEqual([]);
  await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect.poll(() => desktop.windows().length).toBe(0);
  expect(updaterCallTypes().filter(type => /native-check|install/.test(type)))
    .toEqual(['native-check', 'native-install']);
});

test('the real macOS upstream restores a verified ready update and installs offline without release traffic', async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream-install');
  await readyUpdate();
  await desktop.close();
  expect(updaterCallTypes().filter(type => /native-check|install/.test(type))).toEqual([]);

  await openUpdates('upstream-offline-install', nextVersion, true);
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();
  expect(updaterCallTypes().filter(type => /native-check|install/.test(type))).toEqual([]);
  await desktop.close();
  expect(updaterCallTypes().filter(type => /native-check|install/.test(type))).toEqual([]);
  await openUpdates('upstream-offline-install', nextVersion, true);
  await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
  await expect.poll(() => desktop.windows().length).toBe(0);
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.filter(call => call.type === 'request').map(call => call.path))
    .toEqual(['/latest-mac.yml', `/SWCC-${nextVersion}-${process.platform}-${process.arch}.zip`]);
  expect(calls.filter(call => /native-check|install/.test(call.type)).map(call => call.type))
    .toEqual(['native-check', 'native-install']);
  expect(calls.filter(call => call.type === 'native-payload'))
    .toEqual([{ type: 'native-payload', payload: 'Controlled updater verified payload\n' }]);
});

for (const corruption of ['provider receipt', 'release metadata'] as const) test(`the real upstream rejects missing cached ${corruption} offline without reporting ready or fetching a release`, async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream-install');
  await readyUpdate();
  await desktop.close();
  const readyPath = resolve(root, 'updates/ready.json');
  const ready = JSON.parse(readFileSync(readyPath, 'utf8'));
  if (corruption === 'provider receipt') rmSync(resolve(ready.artifacts[0].path, '../update-info.json'));
  else {
    delete ready.updateInfo;
    writeFileSync(readyPath, JSON.stringify(ready));
  }
  await openUpdates('upstream-offline-install', nextVersion, true);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Update cache failed');
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
  await desktop.close();
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls.filter(call => call.type === 'request').map(call => call.path))
    .toEqual(['/latest-mac.yml', `/SWCC-${nextVersion}-${process.platform}-${process.arch}.zip`]);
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

for (const scenario of ['upstream-combined', 'upstream-x64-fallback']) {
  test(`the real macOS transport downloads the vendor-selected payload from ${scenario}`, async () => {
    test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
    await openUpdates(scenario);
    await readyUpdate();
    const expected = scenario === 'upstream-combined' && isArm64Mac() ? 'arm64' : 'x64';
    expect(updaterCalls().filter(call => call.type === 'request').map(call => call.path))
      .toEqual(['/latest-mac.yml', `/SWCC-${nextVersion}-mac-${expected}.zip`]);
    expect(updaterCallTypes().filter(type => /native-check|install/.test(type))).toEqual([]);
  });
}

test('an upstream-available macOS release without a ZIP is not offered or automatically downloaded', async () => {
  test.skip(process.platform !== 'darwin', 'Native macOS updater behavior');
  await openUpdates('upstream-dmg-only', nextVersion, false, true, true);
  await advanceUpdaterClock(5_000);
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('No newer stable version is available');
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toHaveCount(0);
  expect(updaterCalls().filter(call => call.type === 'request').map(call => call.path)).toEqual(['/latest-mac.yml']);
});

test('full backup and dataset replacement exclude readiness and preserve the installation preference', async () => {
  await openUpdates('available', nextVersion, false, true, true);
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
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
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
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  await desktop.close();
  await openUpdates('failure', nextVersion, true);
  await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText(`Version ${nextVersion} is ready`);
  expect(readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line).type))
    .toEqual(['check', 'download']);
});

for (const [description, version] of [
  ['a draft release', nextVersion],
  ['a prerelease', `${nextVersion}-beta.1`],
  ['a downgrade', '0.1.0'],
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
  await expect(page.getByText(`Current version: ${currentVersion}`)).toBeVisible();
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
    { ok: true, value: { currentVersion, automaticUpdatesEnabled: false, status: 'available', candidateVersion: nextVersion } },
    { ok: true, value: { currentVersion, automaticUpdatesEnabled: false, status: 'available', candidateVersion: nextVersion } },
  ]);
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls).toHaveLength(1);
});
