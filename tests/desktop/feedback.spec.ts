import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { closeDesktop } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;

test.beforeEach(async () => {
  root = resolve('.work', `desktop-feedback-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(root, 'storage')}`],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '' },
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
});

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  rmSync(root, { recursive: true, force: true });
});

test('forms export success feedback stays centered, accessible, and dismissible without claiming completion', async () => {
  await expect(page.getByRole('heading', { name: 'Year overview', exact: true })).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.dataset.swccTransition);
  await page.setViewportSize({ width: 900, height: 480 });
  await desktop.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, resolve(root, 'annual-forms.pdf'));
  await page.getByRole('button', { name: 'Export Forms PDF', exact: true }).click();
  const entry = page.getByRole('dialog', { name: 'Export annual forms' });
  await entry.getByRole('button', { name: 'Export draft PDF', exact: true }).click();
  const success = page.getByRole('dialog', { name: 'Forms PDF exported', exact: true });
  await expect(success).toBeVisible();
  await expect(success.getByRole('status')).toContainText('This is not a full-app backup.');
  await page.waitForFunction(() => {
    const dialog = document.getElementById('action-feedback-title')?.closest('dialog');
    if (!dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return Math.abs(bounds.y + bounds.height / 2 - window.innerHeight / 2) < 0.5;
  }, null, { polling: 'raf' });
  const close = success.getByRole('button', { name: 'Close feedback' });
  const ok = success.getByRole('button', { name: 'OK', exact: true });
  await close.focus();
  await page.keyboard.press('Tab');
  await expect(ok).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(success).toBeHidden();
  await expect(page.getByRole('status', { name: 'Annual package status' })).toHaveText('Draft');
});

test('draft export feedback lists unmet content requirements without manual or submission requirements', async () => {
  await page.evaluate(async () => {
    const state = await window.swcc.getState();
    if (!state.ok || !state.value.selectedPackage) throw new Error('No selected package');
    let pkg = state.value.selectedPackage;
    for (let index = 1; index <= 18; index++) {
      const result = await window.swcc.createGoal({
        packageId: pkg.id, expectedRevision: pkg.contentRevision, title: `Learning goal ${index}`,
      });
      if (!result.ok) throw new Error(result.error.message);
      pkg = result.value;
    }
  });
  await page.reload();
  await page.getByRole('button', { name: 'Export Forms PDF', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export annual forms' });
  const warning = dialog.getByRole('region', { name: 'Draft export warning' });
  await expect(warning).toContainText('Add your strengths.');
  await expect(warning.getByRole('listitem').filter({ hasText: /^G1 / })).toHaveCount(1);
  await expect(warning.getByRole('listitem').filter({ hasText: /^G18 / })).toHaveCount(1);
  await expect(warning).not.toContainText(/manual|submission date/i);
  await expect(dialog.getByRole('button', { name: 'Export draft PDF', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
