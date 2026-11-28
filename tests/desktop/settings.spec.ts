import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { closeDesktop, desktopEnvironment } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;

test.beforeEach(async () => {
  root = resolve('.work', `desktop-settings-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${root}`],
    env: desktopEnvironment(),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  expect(page.url()).toMatch(/^file:/);
});

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  rmSync(root, { recursive: true, force: true });
});

test('Settings opens Updates without a year and keeps full backup and restore available', async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  await expect(page.getByLabel('Year package')).toHaveValue('');

  const portfolioNavigation = page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('navigation');
  const settings = portfolioNavigation.getByRole('button', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await expect(portfolioNavigation.getByRole('button', { name: 'Backup and restore', exact: true })).toHaveCount(0);
  await settings.click();

  await expect(settings).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  const settingsNavigation = page.getByRole('navigation', { name: 'Settings sections' });
  const updates = settingsNavigation.getByRole('button', { name: 'Updates', exact: true });
  const backupAndRestore = settingsNavigation.getByRole('button', { name: 'Backup & Restore', exact: true });
  await expect(updates).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Updates', level: 2 })).toBeVisible();
  await expect(page.getByText(/^Current version: \d+\.\d+\.\d+$/)).toBeVisible();
  await expect(page.getByRole('status', { name: 'Update status' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /download update|restart to update/i })).toHaveCount(0);
  await expect(page.getByLabel('Year package')).toHaveValue('');

  await backupAndRestore.focus();
  await page.keyboard.press('Enter');
  await expect(backupAndRestore).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Backup & Restore', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create full backup', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Preview full backup', exact: true })).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Local storage', exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Backup status' })).toBeVisible();

  await page.setViewportSize({ width: 620, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(backupAndRestore).toBeInViewport();
});
