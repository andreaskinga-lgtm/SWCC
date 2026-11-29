import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { closeDesktop, desktopEnvironment } from './environment.js';
import { nativeApplicationIcon } from './native-application-icon.js';

test('packaged application exposes the olive and white sprout through the OS icon service', async ({}, testInfo) => {
  test.skip(!process.env.SWCC_PACKAGED_EXECUTABLE, 'Requires a packaged SWCC application; not installed-upgrade acceptance.');
  const executable = resolve(process.env.SWCC_PACKAGED_EXECUTABLE!);
  mkdirSync(resolve('.work'), { recursive: true });
  const storage = mkdtempSync(join(resolve('.work'), 'application-icon-'));
  let desktop: ElectronApplication | undefined;
  try {
    if (process.platform !== 'darwin') {
      desktop = await electron.launch({
        args: ['.', `--user-data-dir=${storage}`], env: desktopEnvironment(),
      });
      await desktop.firstWindow();
    }
    const icon = await nativeApplicationIcon(desktop,
      process.platform === 'darwin' ? resolve(executable, '../../..') : executable);
    await testInfo.attach('native-application-icon', { body: Buffer.from(icon.png, 'base64'), contentType: 'image/png' });
    for (const size of icon.sizes) {
      expect(size.olive, `${size.size}px OS icon has the sidebar olive background`).toBeGreaterThan(0.35);
      expect(size.white, `${size.size}px OS icon includes the white artwork`).toBeGreaterThan(0.025);
    }
  } finally {
    if (desktop) await closeDesktop(desktop);
    rmSync(storage, { recursive: true });
  }
});
