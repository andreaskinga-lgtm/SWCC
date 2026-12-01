import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { closeDesktop, desktopEnvironment } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;

test.skip(process.platform !== 'darwin' && process.platform !== 'win32', 'Integrated chrome targets macOS and Windows.');

async function launch() {
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${root}`],
    env: desktopEnvironment(),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
}

test.beforeEach(async () => {
  root = resolve('.work', `desktop-window-chrome-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  await launch();
});

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  rmSync(root, { recursive: true, force: true });
});

test('integrated chrome keeps year and navigation controls usable at desktop and minimum sizes', async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');

  await expect(page.locator('.map-top')).toHaveCSS('-webkit-app-region', 'drag');
  for (const selector of [
    '.map-wordmark', '.map-wordmark span', '.year-picker', '.year-picker > span',
    '.save-status', '.save-status-content',
  ]) {
    await expect(page.locator(selector)).not.toHaveCSS('-webkit-app-region', 'no-drag');
  }
  await expect(page.getByRole('combobox', { name: 'Year package' })).toHaveCSS('-webkit-app-region', 'no-drag');
  await expect(page.locator('.map-mark')).toHaveCSS('-webkit-app-region', 'drag');
  await expect(page.locator('.map-mark svg')).not.toHaveCSS('-webkit-app-region', 'no-drag');

  expect((await page.getByRole('complementary', { name: 'Portfolio navigation' }).boundingBox())?.width).toBe(96);
  await expect(page.getByRole('navigation', { name: 'Prototype controls' })).toHaveCount(0);
  if (process.platform === 'darwin') {
    expect((await page.locator('.map-mark svg').boundingBox())?.y).toBe(48);
    const controlPosition = await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getWindowButtonPosition());
    expect(controlPosition).toEqual({ x: 12, y: 12 });
  }

  await page.getByRole('button', { name: 'All years', exact: true }).click();
  await page.getByLabel('New package year').fill('2025');
  await page.getByLabel('New package year').press('Enter');
  await page.getByRole('combobox', { name: 'Year package' }).selectOption({ label: '2024' });
  await expect(page.getByRole('combobox', { name: 'Year package' }).locator('option:checked')).toHaveText('2024');

  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(520, 550));
  await page.getByRole('complementary', { name: 'Portfolio navigation' }).getByRole('button', { name: 'Self-assessment', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Self-assessment', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Year package' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test.describe('Windows caption controls', () => {
  test.skip(process.platform !== 'win32', 'Native Windows caption interactions require Windows.');

  test('softened buttons operate the window and save pending drafts before closing', async () => {
    await page.getByRole('button', { name: 'I understand' }).click();
    await page.getByLabel('New package year').fill('2024');
    await page.getByLabel('New package year').press('Enter');

    await page.getByRole('button', { name: 'Maximize window' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Restore window' })).toBeVisible();
    await page.getByRole('button', { name: 'Restore window' }).click();
    await expect(page.getByRole('button', { name: 'Maximize window' })).toBeVisible();

    await page.getByRole('button', { name: 'Minimize window' }).click();
    await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());

    await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
    await page.getByLabel('Strengths', { exact: true }).fill('Saved through the custom close button');
    const closed = page.waitForEvent('close');
    await page.getByRole('button', { name: 'Close window' }).click();
    await closed;
    await desktop.close();
    await launch();
    await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
    await expect(page.getByLabel('Strengths', { exact: true })).toHaveValue('Saved through the custom close button');
  });
});
