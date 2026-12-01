import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', failure => errors.push(failure.message));
    await page.addInitScript(platform => { window.rendererPlatform = platform; }, process.platform);
    await page.goto('/tests/renderer/');
    await expect(page.getByRole('heading', { name: 'Your year packages', exact: true })).toBeVisible();
    await use(page);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => window.rendererFixture.unexpectedCalls)).toEqual([]);
  },
});
