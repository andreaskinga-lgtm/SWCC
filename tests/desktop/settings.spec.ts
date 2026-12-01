import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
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
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(root, 'storage')}`],
    env: desktopEnvironment(),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  expect(page.url()).toMatch(/^file:/);
});

test.describe('Default output folder', () => {
  test('Settings selects and displays the default output folder, preserves it on cancellation and restart, and can clear it', async () => {
    const folder = resolve(root, 'exports with a long folder name');
    mkdirSync(folder);
    await page.getByRole('button', { name: 'I understand' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Output folder', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Default output folder' })).toContainText('No default output folder');
    await desktop.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions;
        if (!options.properties?.includes('openDirectory')) throw new Error('Expected native folder selection.');
        return { canceled: false, filePaths: [folder] };
      };
    }, folder);
    await page.getByRole('button', { name: 'Choose output folder', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Choose output folder', exact: true })).toBeEnabled();
    await expect(page.getByRole('status', { name: 'Default output folder' })).toContainText(folder);
    await desktop.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    await page.getByRole('button', { name: 'Choose output folder', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Default output folder' })).toContainText(folder);
    await closeDesktop(desktop);
    desktop = await electron.launch({
      executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
      args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(root, 'storage')}`],
      env: desktopEnvironment(),
    });
    page = await desktop.firstWindow();
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Output folder', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Default output folder' })).toContainText(folder);
    await page.setViewportSize({ width: 620, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Use save dialog defaults', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Default output folder' })).toContainText('No default output folder');
  });

  test('native export dialogs retain names and filters, warn about missing defaults, and never change Settings or full backup destinations', async () => {
    const folder = resolve(root, 'exports');
    mkdirSync(folder);
    await page.getByRole('button', { name: 'I understand' }).click();
    await desktop.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, folder);
    const selection = await page.evaluate(() => window.swcc.chooseOutputFolder());
    expect(selection).toMatchObject({ ok: true, value: { folder } });
    const created = await page.evaluate(() => window.swcc.createYear(2024));
    if (!created.ok) throw new Error(created.error.message);
    const packageId = created.value.id;
    await desktop.evaluate(({ dialog }) => {
      (globalThis as typeof globalThis & { outputDialogs: Electron.SaveDialogOptions[] }).outputDialogs = [];
      dialog.showSaveDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.SaveDialogOptions;
        (globalThis as typeof globalThis & { outputDialogs: Electron.SaveDialogOptions[] }).outputDialogs.push(options);
        return { canceled: true, filePath: '' };
      };
    });
    const runExports = () => page.evaluate(async packageId => [
      await window.swcc.exportForms({ packageId, confirmDraft: true }),
      await window.swcc.exportPortfolio({ packageId, confirmDraft: true }),
    ], packageId);
    expect(await runExports()).toEqual([
      { ok: true, value: { cancelled: true } }, { ok: true, value: { cancelled: true } },
    ]);
    const dialogs = await desktop.evaluate(() =>
      (globalThis as typeof globalThis & { outputDialogs: Electron.SaveDialogOptions[] }).outputDialogs);
    expect(dialogs).toMatchObject([
      { defaultPath: resolve(folder, 'CCP-2024-forms.pdf'), filters: [{ extensions: ['pdf'] }] },
      { defaultPath: resolve(folder, 'CCP-2024-portfolio.zip'), filters: [{ extensions: ['zip'] }] },
    ]);
    rmSync(folder, { recursive: true });
    await desktop.evaluate(({ dialog }, folder) => {
      (globalThis as typeof globalThis & { outputWarnings: Electron.MessageBoxOptions[] }).outputWarnings = [];
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.MessageBoxOptions;
        if (!options.detail?.includes(folder)) throw new Error('Missing unavailable-folder explanation.');
        (globalThis as typeof globalThis & { outputWarnings: Electron.MessageBoxOptions[] }).outputWarnings.push(options);
        return { response: 0, checkboxChecked: false };
      };
    }, folder);
    await runExports();
    const unavailableDialogs = await desktop.evaluate(() => ({
      dialogs: (globalThis as typeof globalThis & { outputDialogs: Electron.SaveDialogOptions[] }).outputDialogs,
      warnings: (globalThis as typeof globalThis & { outputWarnings: Electron.MessageBoxOptions[] }).outputWarnings,
    }));
    expect(unavailableDialogs.warnings).toHaveLength(2);
    expect(unavailableDialogs.warnings[0]).toMatchObject({
      message: 'Default output folder unavailable', buttons: ['Choose another destination', 'Cancel'],
    });
    expect(unavailableDialogs.dialogs.slice(2).map(dialog => dialog.defaultPath)).toEqual([
      'CCP-2024-forms.pdf', 'CCP-2024-portfolio.zip',
    ]);
    expect(await page.evaluate(() => window.swcc.getOutputFolder())).toEqual({ ok: true, value: folder });
    expect(await page.evaluate(() => window.swcc.createFullBackup())).toEqual({ ok: true, value: { cancelled: true } });
    const backupPath = await desktop.evaluate(() =>
      (globalThis as typeof globalThis & { outputDialogs: Electron.SaveDialogOptions[] }).outputDialogs.at(-1)?.defaultPath);
    expect(backupPath).toMatch(/^SWCC-.*\.swcc-backup\.zip$/);
    expect(existsSync(folder)).toBe(false);
    expect(readdirSync(root)).toEqual(['storage']);
  });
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
