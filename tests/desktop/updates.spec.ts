import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { closeDesktop, desktopEnvironment } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;
let updaterLog: string;

async function openUpdates(scenario: string | null, version = '0.3.0') {
  root = resolve('.work', `desktop-updates-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  updaterLog = resolve(root, 'updater.log');
  const updaterEnvironment = scenario ? {
    SWCC_TEST_UPDATER_MODULE: resolve('tests/desktop/controlled-updater.mjs'),
    SWCC_TEST_UPDATER_SCENARIO: scenario,
    SWCC_TEST_UPDATER_VERSION: version,
    SWCC_TEST_UPDATER_LOG: updaterLog,
  } : {
    SWCC_TEST_UPDATER_MODULE: '',
    SWCC_TEST_UPDATER_SCENARIO: '',
    SWCC_TEST_UPDATER_VERSION: '',
    SWCC_TEST_UPDATER_LOG: updaterLog,
  };
  desktop = await electron.launch({
    args: ['.', `--user-data-dir=${root}`],
    env: desktopEnvironment(updaterEnvironment),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  expect(page.url()).toMatch(/^file:/);
  await page.getByRole('button', { name: 'I understand' }).click();
  const navigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
}

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  if (root) rmSync(root, { recursive: true, force: true });
});

test('checking discovers a newer stable release without downloading it', async () => {
  await openUpdates('available');
  await expect(page.getByText('Current version: 0.2.0')).toBeVisible();
  expect(existsSync(updaterLog)).toBe(false);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Checking for updates');
  await expect(page.getByRole('status', { name: 'Update status' }))
    .toContainText('Version 0.3.0 is available');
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
    { ok: true, value: { currentVersion: '0.2.0', status: 'available', candidateVersion: '0.3.0' } },
    { ok: true, value: { currentVersion: '0.2.0', status: 'available', candidateVersion: '0.3.0' } },
  ]);
  const calls = readFileSync(updaterLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  expect(calls).toHaveLength(1);
});
