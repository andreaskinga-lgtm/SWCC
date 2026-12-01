import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { REVIEW_SECTIONS } from '../../src/shared/review.js';
import { dismissActionFeedback, expectActionFeedback } from './feedback-helpers.js';
import { closeDesktop } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;
test.beforeEach(async () => {
  root = resolve('.work', `desktop-completion-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${root}`],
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
async function navigate(name: string | RegExp) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
}
async function preparePlan() {
  await navigate('Self-assessment');
  await page.getByLabel('Assessment date').fill('2024-01-20');
  await page.getByLabel('Strengths').fill('Listening and follow-up');
  await page.getByLabel('Learning needs and interests').fill('Reflective supervision');
  await page.getByRole('checkbox', { name: 'Code of Ethics', exact: true }).check();
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  const goal = page.getByRole('dialog', { name: 'Add a learning goal' });
  await goal.getByLabel('Goal title', { exact: true }).fill('Deepen supervision');
  await goal.getByRole('button', { name: 'Add goal', exact: true }).click();
  await expect(goal).not.toBeVisible();
  await expect(page.getByRole('status', { name: 'Step 2 readiness' })).toHaveText('Complete');
  await navigate('Development plan');
  await page.getByRole('button', { name: 'Add activity', exact: true }).click();
  const activity = page.getByRole('dialog', { name: 'Record an activity' });
  await activity.getByLabel('Learning Activity/Experience', { exact: true }).fill('Peer consultation');
  await activity.getByRole('checkbox', { name: 'G1 Deepen supervision' }).check();
  await activity.getByRole('button', { name: 'Save activity', exact: true }).click();
  await expect(activity).not.toBeVisible();
  await page.getByLabel('Plan date').fill('2024-02-01');
  await page.getByLabel('Evidence notes').fill('Consultation notes retained');
  await page.getByLabel('Application to practice', { exact: true }).fill('Use reflective questions in supervision');
  await expect(page.getByRole('status', { name: 'Step 3 readiness' })).toHaveText('Complete');
}
async function readyReview() {
  await navigate('Year overview');
  await page.evaluate(async pages => {
    const state = await window.swcc.getState();
    if (!state.ok || !state.value.selectedPackage) throw new Error('No selected package');
    const id = state.value.selectedPackage.id;
    const visited = await window.swcc.recordReviewVisits({ packageId: id, pages });
    if (!visited.ok) throw new Error(visited.error.message);
  }, [...new Set([...REVIEW_SECTIONS.flatMap(section => [...section.pages]), 48])]);
  await desktop.evaluate(({ shell }) => { shell.openExternal = async () => {}; });
  await page.evaluate(async () => {
    const state = await window.swcc.getState();
    if (!state.ok || !state.value.selectedPackage) throw new Error('No selected package');
    const launched = await window.swcc.launchReviewResources(state.value.selectedPackage.id);
    if (!launched.ok) throw new Error(launched.error.message);
  });
  await page.reload();
  await expect(page.getByRole('status', { name: 'Annual package status' })).toHaveText('Complete');
}

test('all sections expose automatic feedback with no manual completion controls or historical confirmation messages', async () => {
  for (const name of ['Year overview', 'Self-assessment', 'Development plan', 'Standards Review']) {
    await navigate(name);
    await expect(page.getByRole('button', { name: /Complete Step|Confirm Step/ })).toHaveCount(0);
    await expect(page.getByText(/manually confirmed|previous confirmation|confirm completion below/i)).toHaveCount(0);
  }
});

async function focusAnnualCards() {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await desktop.evaluate(({ app, BrowserWindow }) => {
    app.focus({ steal: true });
    const window = BrowserWindow.getAllWindows()[0];
    window.show();
    window.focus();
  });
  await expect.poll(() => page.evaluate(() => window.swcc.getReaderActive())).toEqual({ ok: true, value: true });
}

test('whole annual action cards open every incomplete section from padding, status, heading and cue', async () => {
  await focusAnnualCards();
  const destinations = [
    { title: 'Standards Review', heading: 'Standards review' },
    { title: 'Self-assessment', heading: 'Self-assessment' },
    { title: 'Development plan', heading: 'Development plan' },
  ];
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
  for (const destination of destinations) {
    for (const target of ['padding', 'status', 'heading', 'cue']) {
      const card = page.getByRole('list', { name: 'Annual steps', exact: true })
        .getByRole('button', { name: destination.title, exact: true });
      await expect(card).toBeEnabled();
      await expect(card.getByRole('status')).toHaveText('Incomplete');
      if (target === 'padding') await card.click({ position: { x: 4, y: 4 } });
      else if (target === 'status') await card.getByRole('status').click();
      else await card.getByText(target === 'heading' ? destination.title : 'Open section', { exact: true }).click();
      await expect(page.getByRole('heading', { name: destination.heading, level: 1, exact: true })).toBeVisible();
      await navigate('Year overview');
    }
  }
});

test('annual action cards have visible native keyboard focus and Enter and Space navigation', async () => {
  await focusAnnualCards();
  const cards = page.getByRole('list', { name: 'Annual steps', exact: true }).getByRole('button');
  await cards.first().focus();
  for (let index = 0; index < 3; index++) {
    if (index) await page.keyboard.press('Tab');
    await expect(cards.nth(index)).toBeFocused();
    expect(await cards.nth(index).evaluate(element => {
      const style = getComputedStyle(element);
      return element.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 3;
    })).toBe(true);
  }
  for (const key of ['Enter', 'Space']) {
    for (const [index, heading] of ['Standards review', 'Self-assessment', 'Development plan'].entries()) {
      await cards.nth(index).focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
      await navigate('Year overview');
    }
  }
});

test('automatic completion is reversible and optional assessment edits do not reopen it', async () => {
  await preparePlan();
  await navigate('Self-assessment');
  const status = page.getByRole('status', { name: 'Step 2 readiness' });
  await page.getByLabel('Peer feedback').fill('Optional peer discussion');
  await expect(status).toHaveText('Complete');
  await page.getByLabel('Peer feedback').fill('');
  await expect(status).toHaveText('Complete');
  await page.getByLabel('Strengths').fill('');
  await expect(status).toHaveText('Incomplete');
  await expect(page.getByRole('list', { name: 'Step 2 missing items' })).toContainText('Add your strengths.');
  await page.getByLabel('Strengths').fill('Updated listening strengths');
  await expect(status).toHaveText('Complete');
});

test('external submission recording remains available but never completes incomplete sections', async () => {
  await page.getByRole('button', { name: 'Record submission date', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record external submission date' });
  await expect(dialog).toContainText('SWCC does not submit or verify renewal declarations.');
  await expect(dialog.getByRole('alert')).toContainText('Recording a submission date does not complete them.');
  await dialog.getByLabel('Actual external submission date').fill('2024-12-20');
  await dialog.getByRole('button', { name: 'Record submission date', exact: true }).click();
  const feedback = await expectActionFeedback(page, 'External submission date recorded');
  await expect(feedback).toContainText('SWCC has not submitted or verified a declaration.');
  await dismissActionFeedback(page);
  await expect(page.getByRole('status', { name: 'Annual package status' })).toHaveText('In Progress');
  await expect(page.getByText('Submission date recorded: 2024-12-20')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Submission date recorded: 2024-12-20')).toBeVisible();
  await expect(page.getByRole('status', { name: 'Step 2 readiness' })).not.toHaveText('Complete');
});

test('complete content exports without draft warnings or external submission while incomplete content explicitly offers drafts', async () => {
  await preparePlan();
  await readyReview();
  await expect(page.getByRole('button', { name: 'Record submission date', exact: true })).toBeVisible();
  for (const [button, title, action] of [
    ['Export Forms PDF', 'Export annual forms', 'Export PDF'],
    ['Export Complete Portfolio ZIP', 'Export complete annual portfolio', 'Export ZIP'],
  ]) {
    await page.getByRole('button', { name: button, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await expect(dialog.getByRole('region', { name: 'Draft export warning' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: action, exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  await navigate('Self-assessment');
  await page.getByLabel('Strengths').fill('');
  await navigate('Year overview');
  for (const button of ['Export Forms PDF', 'Export Complete Portfolio ZIP']) {
    await page.getByRole('button', { name: button, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const warning = dialog.getByRole('region', { name: 'Draft export warning' });
    await expect(warning).toContainText('Add your strengths.');
    await expect(warning).not.toContainText(/manual|submission date/i);
    await expect(dialog.getByRole('button', { name: /Export draft/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
});
