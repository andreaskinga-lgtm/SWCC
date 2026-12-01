import { test, expect } from './fixture.js';
import type { Page, Locator } from '@playwright/test';
import { expectActionFeedback } from '../desktop/feedback-helpers.js';

let page: Page;
test.beforeEach(async ({ page: current }) => { page = current; });

test.beforeEach(async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
  await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
});
async function failWrites(enabled: boolean) {
  await page.evaluate(failing => { window.rendererFixture.failGoalWrites = failing; }, enabled);
}

async function dragToBackdrop(dialog: Locator, text: Locator, expectSelection = true) {
  const [dialogBox, textBox] = await Promise.all([
    dialog.boundingBox(),
    expectSelection ? text.boundingBox() : text.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }),
  ]);
  expect(dialogBox).not.toBeNull();
  expect(textBox).not.toBeNull();
  const y = textBox!.y + textBox!.height / 2;
  const outsideX = dialogBox!.x + dialogBox!.width + 20;
  const startX = expectSelection ? textBox!.x + textBox!.width / 2 : textBox!.x + Math.min(4, textBox!.width / 2);
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(outsideX, y, { steps: 8 });
  if (expectSelection) expect(await page.evaluate(() => window.getSelection()?.toString())).not.toBe('');
  await page.mouse.up();
  return { outsideX, y };
}

test('dragging a text selection from a dialog to its backdrop does not dismiss it, but a backdrop click does', async () => {
  const dialog = page.getByRole('dialog', { name: 'Add a learning goal' });
  const copy = dialog.getByText('Goals appear in both your self-assessment and development plan.', { exact: true });
  const { outsideX, y } = await dragToBackdrop(dialog, copy);
  await expect(dialog).toBeVisible();
  await page.mouse.click(outsideX, y);
  await expect(dialog).toBeHidden();
});

test('dragging from feedback content to its backdrop does not dismiss it', async () => {
  const dialog = page.getByRole('dialog', { name: 'Add a learning goal' });
  await dialog.getByLabel('Goal title').fill('Pending goal');
  await failWrites(true);
  await dialog.getByRole('button', { name: 'Add goal', exact: true }).click();
  const feedback = await expectActionFeedback(page, 'disk full');
  await failWrites(false);
  const { outsideX, y } = await dragToBackdrop(feedback, feedback.getByRole('alert'), false);

  await expect(feedback).toBeVisible();
  await page.mouse.click(outsideX, y);
  await expect(feedback).toBeHidden();
});
