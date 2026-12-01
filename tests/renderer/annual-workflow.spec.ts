import { test, expect } from './fixture.js';
import type { Locator, Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

async function openYear(page: Page, state: 'incomplete' | 'mixed' | 'complete' = 'incomplete') {
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.evaluate(async state => {
    const unwrap = <T,>(result: import('../../src/shared/application.js').Result<T>): T => {
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    };
    let pkg = unwrap(await window.swcc.createYear(2024));
    if (state !== 'incomplete') {
      pkg = unwrap(await window.swcc.saveDraft({
        packageId: pkg.id, expectedRevision: pkg.contentRevision,
        draft: {
          assessmentDate: '2024-01-20', strengths: 'Listening and follow-up', peerFeedback: '',
          learningNeeds: 'Reflective supervision', annualStandards: ['code-of-ethics'], planDate: '2024-02-01',
        },
      }));
      pkg = unwrap(await window.swcc.createGoal({
        packageId: pkg.id, expectedRevision: pkg.contentRevision, title: 'Deepen supervision',
      }));
      if (state === 'complete') {
        pkg = unwrap(await window.swcc.createActivity({
          packageId: pkg.id, expectedRevision: pkg.contentRevision,
          title: 'Peer consultation', goalIds: [pkg.goals[0].id],
          applicationToPractice: 'Use reflective questions', evidenceDescription: 'Consultation notes retained',
        }));
        unwrap(await window.swcc.recordReviewVisits({
          packageId: pkg.id, pages: Array.from({ length: 48 }, (_, index) => index + 1),
        }));
        unwrap(await window.swcc.launchReviewResources(pkg.id));
      }
    }
  }, state);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Year overview', exact: true })).toBeVisible();
}

const destinations = [
  { title: 'Standards Review', heading: 'Standards review' },
  { title: 'Self-assessment', heading: 'Self-assessment' },
  { title: 'Development plan', heading: 'Development plan' },
];

async function cardPresentation(card: Locator) {
  return card.evaluate(element => [
    '', '.annual-step-top', '.annual-step-status', '.annual-step-title', '.annual-step-detail', '.annual-step-missing',
  ].map(selector => {
    const target = selector ? element.querySelector(selector) : element;
    if (!target) return null;
    const style = getComputedStyle(target);
    return {
      text: selector ? target.textContent : null,
      styles: [
        style.backgroundColor, style.color, style.borderColor, style.borderWidth, style.borderRadius,
        style.padding, style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight,
      ],
    };
  }));
}

for (const state of ['incomplete', 'mixed', 'complete'] as const) {
  test(`individual section progress cards match Year overview in the ${state} state`, async ({ page }) => {
    await openYear(page, state);
    for (const [index, destination] of destinations.entries()) {
      const overviewCard = page.getByRole('list', { name: 'Annual steps', exact: true })
        .getByRole('button', { name: destination.title, exact: true });
      await page.mouse.move(0, 0);
      const presentation = await cardPresentation(overviewCard);
      const missing = await overviewCard.getByRole('listitem').allTextContents();
      const icon = await overviewCard.getByRole('status').locator('svg').innerHTML();
      await overviewCard.click();
      const card = page.getByRole('region', { name: `Step ${index + 1}: ${destination.title}`, exact: true });
      await expect(card).toBeVisible();
      expect(await cardPresentation(card)).toEqual(presentation);
      await expect(card.getByRole('heading', { name: `Step ${index + 1}: ${destination.title}`, level: 2, exact: true })).toBeVisible();
      await expect(card.getByRole('status', { name: `Step ${index + 1} readiness` }).locator('svg')).toHaveCount(1);
      expect(await card.getByRole('status').locator('svg').innerHTML()).toBe(icon);
      expect(await card.getByRole('listitem').allTextContents()).toEqual(missing);
      await expect(card.locator('button, a, [tabindex]')).toHaveCount(0);
      await expect(card).not.toContainText('Open section');
      await card.hover();
      expect(await cardPresentation(card)).toEqual(presentation);
      await page.setViewportSize({ width: 390, height: 844 });
      await card.scrollIntoViewIfNeeded();
      expect(await card.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return element.scrollWidth <= element.clientWidth && bounds.x >= 0 && bounds.right <= innerWidth;
      })).toBe(true);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
    }
  });
}

test('padding, status, heading and Open section all open every section, even when incomplete', async ({ page }) => {
  await openYear(page);
  for (const destination of destinations) {
    for (const target of ['padding', 'status', 'heading', 'cue']) {
      const card = page.getByRole('list', { name: 'Annual steps', exact: true })
        .getByRole('button', { name: destination.title, exact: true });
      if (target === 'padding') await card.click({ position: { x: 4, y: 4 } });
      else if (target === 'status') await card.getByRole('status').click();
      else await card.getByText(target === 'heading' ? destination.title : 'Open section', { exact: true }).click();
      await expect(page.getByRole('heading', { name: destination.heading, level: 1, exact: true })).toBeVisible();
      await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
    }
  }
});

test('each card is one keyboard stop with visible focus and native Enter and Space activation', async ({ page }) => {
  await openYear(page, 'mixed');
  const cards = page.getByRole('list', { name: 'Annual steps', exact: true }).getByRole('button');
  await cards.first().focus();
  for (let index = 0; index < destinations.length; index++) {
    if (index) await page.keyboard.press('Tab');
    await expect(cards.nth(index)).toBeFocused();
    expect(await cards.nth(index).evaluate(element => {
      const style = getComputedStyle(element);
      return element.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 3;
    })).toBe(true);
  }
  for (const key of ['Enter', 'Space']) {
    for (const [index, destination] of destinations.entries()) {
      await cards.nth(index).focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: destination.heading, level: 1, exact: true })).toBeVisible();
      await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
    }
  }
});

test('a pending operation disables all cards without making incomplete sections inaccessible afterward', async ({ page }) => {
  await openYear(page);
  await page.evaluate(() => {
    const open = window.swcc.openYear;
    window.swcc.openYear = async id => {
      await new Promise<void>(resolve => window.addEventListener('resume-open-year', () => resolve(), { once: true }));
      return open(id);
    };
  });
  await page.getByRole('button', { name: 'Export Forms PDF', exact: true }).click();
  const cards = page.getByRole('list', { name: 'Annual steps', exact: true }).getByRole('button');
  try {
    for (const card of await cards.all()) {
      await expect(card).toBeDisabled();
      await card.evaluate(element => (element as HTMLButtonElement).click());
    }
    await expect(page.getByRole('heading', { name: 'Year overview', exact: true })).toBeVisible();
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('resume-open-year')));
  }
  const dialog = page.getByRole('dialog', { name: 'Export annual forms' });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  for (const card of await cards.all()) await expect(card).toBeEnabled();
});

test('long card headings and requirements wrap within a 390px overview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openYear(page);
  const steps = page.getByRole('list', { name: 'Annual steps', exact: true });
  const card = steps.getByRole('button').first();
  // Stress future copy changes without adding fictional labels or requirements to production.
  await card.locator('strong').evaluate(element => {
    element.textContent = 'Standards Review: Code of Ethics and Standards of Practice for Social Work and Social Service Work';
  });
  await card.getByRole('listitem').first().evaluate(element => {
    element.textContent = `Review the remaining standards and supporting requirements: ${'LongRequirement'.repeat(20)}`;
  });
  for (const item of await steps.getByRole('button').all()) {
    await item.scrollIntoViewIfNeeded();
    expect(await item.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const box = await item.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  }
  for (const text of [card.locator('strong'), card.getByRole('listitem').first()]) {
    expect(await text.evaluate(element => {
      const style = getComputedStyle(element);
      return element.getBoundingClientRect().height > parseFloat(style.lineHeight) * 2
        && element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight;
    })).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('activity entry and reversible requirements keep annual cards and both draft warnings in agreement', async ({ page }) => {
  await openYear(page, 'complete');
  const navigate = (name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
  const annualStatus = page.getByRole('status', { name: 'Annual package status' });
  const checkExports = async (missing?: string) => {
    for (const [button, title, action] of [
      ['Export Forms PDF', 'Export annual forms', 'PDF'],
      ['Export Complete Portfolio ZIP', 'Export complete annual portfolio', 'ZIP'],
    ]) {
      await page.getByRole('button', { name: button, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      const warning = dialog.getByRole('region', { name: 'Draft export warning' });
      if (missing) {
        await expect(warning.getByRole('listitem')).toHaveText([missing]);
        await expect(warning).not.toContainText(/manual|confirmation|submission date|completion date|status/i);
      } else await expect(warning).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: `Export ${missing ? 'draft ' : ''}${action}`, exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
  };
  await expect(annualStatus).toHaveText('Complete');
  await checkExports();
  await page.getByRole('list', { name: 'Annual steps', exact: true })
    .getByRole('button', { name: 'Development plan', exact: true }).click();
  await page.getByRole('button', { name: 'Add activity', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record an activity' });
  await dialog.getByLabel('Learning Activity/Experience').fill('Supplementary reading');
  await dialog.getByRole('button', { name: 'Save activity', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Step 3 readiness' })).toHaveText('Complete');
  await page.getByRole('button', { name: 'Select activity A1', exact: true }).click();
  await page.getByLabel('Evidence notes', { exact: true }).fill('');
  await expect(page.getByRole('status', { name: 'Step 3 readiness' })).toHaveText('Incomplete');
  await navigate('Year overview');
  await expect(annualStatus).toHaveText('In Progress');
  await expect(page.getByRole('status', { name: 'Step 1 readiness' })).toHaveText('Complete');
  await expect(page.getByRole('status', { name: 'Step 2 readiness' })).toHaveText('Complete');
  const evidenceMissing = 'A1 needs evidence notes or a readable evidence file.';
  await expect(page.getByRole('list', { name: 'Step 3 missing items' })).toHaveText(evidenceMissing);
  await checkExports(evidenceMissing);
  await navigate('Development plan');
  await page.getByRole('button', { name: 'Select activity A1', exact: true }).click();
  await page.getByLabel('Evidence notes', { exact: true }).fill('Notes at https://example.org/consultation');
  await expect(page.getByRole('status', { name: 'Step 3 readiness' })).toHaveText('Complete');
  await page.getByLabel('Plan date', { exact: true }).fill('');
  await expect(page.getByRole('status', { name: 'Step 3 readiness' })).toHaveText('Incomplete');
  await navigate('Year overview');
  await expect(annualStatus).toHaveText('In Progress');
  await expect(page.getByRole('list', { name: 'Step 3 missing items' })).toHaveText('Enter a valid plan date.');
  await checkExports('Enter a valid plan date.');
  await navigate('Development plan');
  await page.getByLabel('Plan date', { exact: true }).fill('2024-02-01');
  await navigate('Year overview');
  await expect(annualStatus).toHaveText('Complete');
  await checkExports();
  await page.reload();
  await expect(annualStatus).toHaveText('Complete');
});

for (const state of ['incomplete', 'mixed', 'complete'] as const) {
  test(`annual cards expose current content requirements in the ${state} state`, async ({ page }) => {
    await openYear(page, state);
    const workflow = page.getByRole('complementary', { name: 'Annual workflow' });
    const steps = workflow.getByRole('list', { name: 'Annual steps', exact: true });
    const cards = steps.getByRole('button');
    await expect(cards).toHaveCount(3);
    for (const [index, title] of ['Standards Review', 'Self-assessment', 'Development plan'].entries()) {
      const card = cards.nth(index);
      await expect(card).toBeEnabled();
      await expect(card).toContainText(title);
      await expect(card).toContainText('Open section');
      const complete = state === 'complete' || state === 'mixed' && index === 1;
      await expect(card.getByRole('status', { name: `Step ${index + 1} readiness` }))
        .toHaveText(complete ? 'Complete' : 'Incomplete');
      await expect(card.getByText('All requirements met', { exact: true })).toHaveCount(complete ? 1 : 0);
      await expect(card.getByRole('list', { name: `Step ${index + 1} missing items` })).toHaveCount(complete ? 0 : 1);
      await expect(card.locator('button, a, input, select, textarea, [tabindex]')).toHaveCount(0);
      // Status symbols remain visible without relying on the text or color.
      await expect(card.getByRole('status').locator('svg')).toHaveCount(1);
    }
    if (state !== 'complete') {
      await expect(cards.nth(0)).toContainText('Review Code of Ethics.');
      await expect(cards.nth(2)).toContainText(state === 'mixed' ? 'G1 needs a linked activity.' : 'Enter a valid plan date.');
    }
    await expect(workflow).not.toContainText(/manual|confirmation/i);
    await expect(workflow).not.toContainText(/external renewal|submission date|recorded in SWCC/i);
    await expect(workflow.getByRole('button', { name: /record submission date|edit recorded date/i })).toHaveCount(0);
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
  });
}
