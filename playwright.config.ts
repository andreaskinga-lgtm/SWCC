import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/desktop',
  outputDir: 'test-results/desktop',
  workers: 1,
  timeout: 30_000,
  reporter: [['list'], ['json', { outputFile: 'test-results/desktop-results.json' }]],
  reportSlowTests: { max: 5, threshold: 10_000 },
  use: { trace: 'retain-on-failure' },
});
