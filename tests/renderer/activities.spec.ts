import { test, expect } from './fixture.js';
import type { Page } from '@playwright/test';

let page: Page;
test.beforeEach(async ({ page: current }) => { page = current; });

test.use({ reducedMotion: 'reduce' });
test.beforeEach(async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
});

async function navigate(name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
}

async function addActivity(title: string) {
  await page.getByRole('button', { name: 'Add activity', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record an activity' });
  await expect(dialog.getByLabel('Learning Activity/Experience')).toHaveAttribute('spellcheck', 'true');
  await expect(dialog.getByLabel('Application to practice')).toBeVisible();
  await dialog.getByLabel('Learning Activity/Experience').fill(title);
  await dialog.getByRole('button', { name: 'Save activity', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test('selected activity borders keep the same corner radii as unselected cards', async () => {
  await navigate('Development plan');
  await addActivity('First activity');
  await addActivity('Second activity');

  for (const width of [1280, 620]) {
    await page.setViewportSize({ width, height: 800 });
    for (const ref of ['A1', 'A2']) {
      const selected = page.getByRole('button', { name: `Select activity ${ref}`, exact: true });
      await selected.focus();
      await selected.press('Enter');
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      const radii = await page.locator('.activity-index > button').evaluateAll(cards => cards.map(card => {
        const style = getComputedStyle(card);
        return {
          selected: card.getAttribute('aria-pressed') === 'true',
          corners: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
        };
      }));
      expect(radii.find(card => card.selected)?.corners).toEqual(radii.find(card => !card.selected)?.corners);
    }
  }
});

test('activity entry keeps reflection directly after the title, notes and attachments without obsolete controls', async () => {
  await navigate('Development plan');
  await page.getByRole('button', { name: 'Add activity', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record an activity' });
  await dialog.getByLabel('Learning Activity/Experience').fill('Consultation');
  await dialog.getByLabel('Application to practice').fill('Changed my practice');
  await expect(dialog.getByLabel(/description|Activity status|Completion date|Evidence links/i)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save activity', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const editor = page.getByRole('article', { name: 'Activity editor A1' });
  const title = editor.getByLabel('Learning Activity/Experience', { exact: true });
  await expect(title).toHaveValue('Consultation');
  await expect(editor.getByLabel('Application to practice')).toHaveValue('Changed my practice');
  await title.focus();
  await page.keyboard.press('Tab');
  await expect(editor.getByLabel('Application to practice')).toBeFocused();
  await expect(editor.getByLabel(/description|Activity status|Completion date|Evidence links/i)).toHaveCount(0);
  await expect(editor.getByRole('heading', { name: 'Attached evidence files' })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Import evidence file' })).toBeVisible();
  await editor.getByLabel('Evidence notes').fill('Notes at https://example.org/learning');
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  await navigate('Year overview');
  await expect(page.getByRole('heading', { name: 'Activities', exact: true })).toBeVisible();
  await expect(page.locator('.activity-state')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: /Open activity A1/ }).click();
  await expect(editor.getByLabel('Evidence notes')).toHaveValue('Notes at https://example.org/learning');
  await expect(editor.getByLabel('Application to practice')).toHaveValue('Changed my practice');
});
