import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/renderer',
  outputDir: 'test-results/renderer',
  fullyParallel: true,
  workers: 2,
  timeout: 15_000,
  reporter: [['list'], ['json', { outputFile: 'test-results/renderer-results.json' }]],
  reportSlowTests: { max: 5, threshold: 10_000 },
  use: {
    baseURL: 'http://127.0.0.1:5186',
    browserName: 'chromium',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --config vite.renderer.config.ts --clearScreen false',
    url: 'http://127.0.0.1:5186/tests/renderer/',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
