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
  await expect(dialog.getByLabel('Activity title')).toHaveAttribute('spellcheck', 'true');
  await expect(dialog.getByLabel('Activity description (optional - will not be included in exports)')).toBeVisible();
  await dialog.getByLabel('Activity title').fill(title);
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
