import { test, expect } from './fixture.js';
import type { Page } from '@playwright/test';

let page: Page;
test.beforeEach(async ({ page: current }) => { page = current; });

test.use({ reducedMotion: 'reduce' });

test('plain page headings replace slogans while useful prompts and warnings remain', async () => {
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');

  for (const name of ['Year overview', 'Self-assessment', 'Development plan', 'Settings']) {
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
    await expect(page.locator('.page-heading p')).toHaveCount(0);
  }
  await page.getByRole('navigation', { name: 'Settings sections' })
    .getByRole('button', { name: 'Backup & Restore', exact: true }).click();
  await expect(page.getByRole('main')).toContainText('Backups are not encrypted');
  await expect(page.getByRole('main')).toContainText('It does not merge them');

  await page.getByRole('navigation').getByRole('button', { name: 'Development plan', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No activities yet', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Select Add activity');
  await page.getByRole('button', { name: 'Add activity', exact: true }).click();
  const activity = page.getByRole('dialog', { name: 'Record an activity', exact: true });
  await expect(activity.getByLabel('Learning Activity/Experience', { exact: true })).toBeVisible();
  await expect(activity.getByRole('group', { name: 'Linked goals (optional)' })).toBeVisible();
  await expect(activity).not.toContainText('Record it once');
  await activity.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
  await expect(page.getByRole('main')).toContainText('What are you doing well in your practice?');
  await expect(page.getByRole('list', { name: 'Step 2 missing items' })).toContainText('Add your strengths');

  await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Annual progress', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Close the annual loop');
  await expect(page.getByRole('main')).not.toContainText('Work freely. Complete deliberately.');
  await expect(page.locator('.board-footer')).toHaveCount(0);
  await page.getByRole('button', { name: 'Export Forms PDF', exact: true }).click();
  const forms = page.getByRole('dialog', { name: 'Export annual forms', exact: true });
  await expect(forms).toContainText('Evidence files are not included');
  await expect(forms).toContainText('not a restorable full-app backup');
  await expect(forms.getByRole('button', { name: 'Export draft PDF', exact: true })).toBeEnabled();
  await forms.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Standards review', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.page-heading')).toContainText('Code of Ethics and Standards of Practice');
});

test('page snapshots retain their scale when entering and leaving the wider standards review', async () => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'I understand' }).click();
  await page.getByLabel('New package year').fill('2024');
  await page.getByLabel('New package year').press('Enter');
  await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();

  for (const destination of ['Development plan', 'Self-assessment', 'Standards Review', 'Self-assessment']) {
    await page.waitForFunction(() => !document.documentElement.dataset.swccTransition);
    const sample = await page.getByRole('navigation').getByRole('button', { name: destination, exact: true })
      .evaluate(async button => {
        if (!(button instanceof HTMLButtonElement)) throw new Error('Navigation must use a button.');
        const original = document.startViewTransition;
        const content = document.querySelector<HTMLElement>('.page-transition-scope');
        if (!original || !content) throw new Error('Native page transitions must be available.');
        const outgoingWidth = content.getBoundingClientRect().width;
        const observed = new Promise<{
          incomingWidth: number;
          snapshots: { oldWidth: number; oldHeight: number; newWidth: number; newHeight: number }[];
        }>((resolve, reject) => {
          document.startViewTransition = function (...args) {
            const transition = original.apply(this, args);
            void transition.ready.then(() => {
              const animations = document.getAnimations().filter(animation => animation instanceof CSSAnimation
                && (animation.animationName.includes('swcc-page-content')
                  || animation.animationName === 'swcc-page-in' || animation.animationName === 'swcc-page-out'));
              if (!animations.length) throw new Error('Page snapshot animations were not captured.');
              const snapshots = [0, 130].map(time => {
                for (const animation of animations) {
                  animation.pause();
                  animation.currentTime = time;
                }
                const oldStyle = getComputedStyle(document.documentElement, '::view-transition-old(swcc-page-content)');
                const newStyle = getComputedStyle(document.documentElement, '::view-transition-new(swcc-page-content)');
                return {
                  oldWidth: parseFloat(oldStyle.width), oldHeight: parseFloat(oldStyle.height),
                  newWidth: parseFloat(newStyle.width), newHeight: parseFloat(newStyle.height),
                };
              });
              for (const animation of animations) animation.finish();
              resolve({ incomingWidth: content.getBoundingClientRect().width, snapshots });
            }).catch(reject);
            return transition;
          };
        });
        try {
          button.click();
          return { outgoingWidth, ...await observed };
        } finally {
          document.startViewTransition = original;
        }
      });
    for (const snapshot of sample.snapshots) {
      expect(snapshot.oldWidth).toBeCloseTo(sample.outgoingWidth, 1);
      expect(snapshot.newWidth).toBeCloseTo(sample.incomingWidth, 1);
    }
    expect(sample.snapshots[1].oldHeight).toBeCloseTo(sample.snapshots[0].oldHeight, 1);
    expect(sample.snapshots[1].newHeight).toBeCloseTo(sample.snapshots[0].newHeight, 1);
    if (destination === 'Standards Review') expect(sample.incomingWidth).toBeGreaterThan(sample.outgoingWidth);
    const heading = destination === 'Standards Review' ? 'Standards review' : destination;
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
  }
});

for (const viewport of [
  { name: 'wide', width: 1280, height: 800 },
  { name: 'narrow', width: 620, height: 800 },
  { name: 'short', width: 1280, height: 380 },
  { name: 'narrow and short', width: 620, height: 260 },
]) {
  test(`portfolio navigation stays anchored and independently reachable in a ${viewport.name} window`, async () => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.getByRole('button', { name: 'I understand' }).click();
    await page.evaluate(async () => {
      const created = await window.swcc.createYear(2024);
      if (!created.ok) throw new Error(created.error.message);
      let pkg = created.value;
      for (let index = 1; index <= 12; index++) {
        const result = await window.swcc.createGoal({
          packageId: pkg.id, expectedRevision: pkg.contentRevision,
          title: `Learning goal ${index}`, description: 'Develop reflective practice through regular consultation.',
        });
        if (!result.ok) throw new Error(result.error.message);
        pkg = result.value;
      }
      for (let year = 2023; year >= 2012; year--) {
        const result = await window.swcc.createYear(year);
        if (!result.ok) throw new Error(result.error.message);
      }
      const opened = await window.swcc.openYear(pkg.id);
      if (!opened.ok) throw new Error(opened.error.message);
    });
    await page.reload();
    await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
    await expect(page.getByLabel('Goal title G12')).toHaveValue('Learning goal 12');
    await page.evaluate(() => window.scrollTo(0, 0));
    const rail = page.getByRole('complementary', { name: 'Portfolio navigation' });
    const initialRail = await rail.boundingBox();
    expect(initialRail).not.toBeNull();
    const main = await page.getByRole('main').boundingBox();
    expect(main).not.toBeNull();
    if (viewport.width < 700) {
      expect(main!.y).toBeGreaterThanOrEqual(initialRail!.y + initialRail!.height);
      const first = await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).boundingBox();
      const third = await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).boundingBox();
      const fourth = await page.getByRole('navigation').getByRole('button', { name: 'Development plan', exact: true }).boundingBox();
      expect(third!.y).toBeCloseTo(first!.y, 0);
      expect(fourth!.y).toBeGreaterThan(first!.y);
    } else {
      expect(main!.x).toBeGreaterThanOrEqual(initialRail!.x + initialRail!.width);
      if (viewport.height >= 400) {
        const allYears = await page.getByRole('navigation').getByRole('button', { name: 'All years', exact: true }).boundingBox();
        const settings = await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).boundingBox();
        expect(settings!.y + settings!.height).toBeGreaterThan(viewport.height - 40);
        expect(settings!.y - (allYears!.y + allYears!.height)).toBeLessThanOrEqual(20);
      }
    }
    await page.mouse.move(viewport.width - 100, viewport.height - 30);
    await page.mouse.wheel(0, 1200);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(1000);
    const scrolledRail = await rail.boundingBox();
    expect(scrolledRail).not.toBeNull();
    expect(scrolledRail!.y).toBeCloseTo(initialRail!.y, 0);
    expect(scrolledRail!.height).toBeLessThanOrEqual(viewport.height);
    if (process.platform === 'darwin' || process.platform === 'win32') {
      await expect(page.getByRole('banner')).toBeInViewport({ ratio: 1 });
    } else {
      await expect(page.getByRole('banner')).not.toBeInViewport();
    }
    const destinations = [
      { name: 'Year overview', heading: 'Year overview' },
      { name: 'Standards Review', heading: 'Standards review' },
      { name: 'Self-assessment', heading: 'Self-assessment' },
      { name: 'Development plan', heading: 'Development plan' },
      { name: 'All years', heading: 'Your year packages' },
      { name: 'Settings', heading: 'Settings' },
    ];
    const documentScroll = await page.evaluate(() => window.scrollY);
    if (viewport.height < 400) {
      await page.mouse.move(scrolledRail!.x + scrolledRail!.width / 2, scrolledRail!.y + scrolledRail!.height / 2);
      await page.mouse.wheel(0, 1200);
      await expect(page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true })).toBeInViewport({ ratio: 1 });
      expect(await rail.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(documentScroll);
    }
    await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).focus();
    for (let index = 0; index < destinations.length; index++) {
      if (index > 0) await page.keyboard.press('Tab');
      const action = page.getByRole('navigation').getByRole('button', { name: destinations[index].name, exact: true });
      await expect(action).toBeFocused();
      await expect(action).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(documentScroll);
    }
    await page.keyboard.press('Tab');
    const yearPicker = page.getByRole('combobox', { name: 'Year package', exact: true });
    await expect(yearPicker).toBeFocused();
    await expect(yearPicker).toBeInViewport({ ratio: 1 });
    const focused = await yearPicker.boundingBox();
    if (viewport.width < 700 && (process.platform === 'darwin' || process.platform === 'win32')) {
      expect(focused!.y + focused!.height).toBeLessThanOrEqual(scrolledRail!.y);
    } else if (viewport.width < 700) expect(focused!.y).toBeGreaterThanOrEqual(scrolledRail!.y + scrolledRail!.height);
    else expect(focused!.x).toBeGreaterThanOrEqual(scrolledRail!.width);
    const narratives = ['Strengths', 'Peer feedback', 'Learning needs and interests'];
    for (let index = 0; index < narratives.length; index++) {
      const narrative = page.getByRole('textbox', { name: narratives[index], exact: true });
      if (index === 0) await narrative.focus();
      else await page.keyboard.press('Tab');
      await expect(narrative).toBeFocused();
      await expect(narrative).toBeInViewport();
      if (viewport.width < 700 && viewport.height < 400) {
        await page.keyboard.insertText('Reflect on learning and its application to practice.\n'.repeat(8));
        await expect(narrative).toBeInViewport({ ratio: 1 });
      }
      const focusedNarrative = await narrative.boundingBox();
      if (viewport.width < 700) expect(focusedNarrative!.y).toBeGreaterThanOrEqual(scrolledRail!.y + scrolledRail!.height);
      else expect(focusedNarrative!.x).toBeGreaterThanOrEqual(scrolledRail!.width);
    }
    const standard = page.getByRole('checkbox', { name: 'Code of Ethics', exact: true });
    await standard.focus();
    await expect(standard).toBeInViewport({ ratio: 1 });
    const focusedStandard = await standard.boundingBox();
    if (viewport.width < 700) expect(focusedStandard!.y).toBeGreaterThanOrEqual(scrolledRail!.y + scrolledRail!.height);
    else expect(focusedStandard!.x).toBeGreaterThanOrEqual(scrolledRail!.width);
    for (const destination of destinations) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      const beforeNavigation = await page.evaluate(() => window.scrollY);
      const action = page.getByRole('navigation').getByRole('button', { name: destination.name, exact: true });
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(beforeNavigation);
      await action.click();
      await expect(action).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: destination.heading, exact: true })).toBeVisible();
      const currentRail = await rail.boundingBox();
      expect(currentRail!.y).toBeCloseTo(initialRail!.y, 0);
      expect(currentRail!.height).toBeLessThanOrEqual(viewport.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.getByRole('navigation').getByRole('button', { name: 'Self-assessment', exact: true }).click();
    await expect(page.getByLabel('Goal title G12')).toHaveValue('Learning goal 12');
  });
}
