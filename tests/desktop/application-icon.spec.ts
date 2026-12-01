import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { nativeApplicationIcon } from './native-application-icon.js';

test('packaged application exposes the olive and white sprout through the OS icon service', { tag: '@packaged' }, async ({}, testInfo) => {
  test.skip(!process.env.SWCC_PACKAGED_EXECUTABLE, 'Requires a packaged SWCC application; not installed-upgrade acceptance.');
  const executable = resolve(process.env.SWCC_PACKAGED_EXECUTABLE!);
  const icon = nativeApplicationIcon(process.platform === 'darwin' ? resolve(executable, '../../..') : executable);
  await testInfo.attach('native-application-icon', { body: Buffer.from(icon.png, 'base64'), contentType: 'image/png' });
  await testInfo.attach('native-icon-measurements', {
    body: JSON.stringify(icon.sizes.map(({ size, olive, white }) => ({ size, olive, white }))),
    contentType: 'application/json',
  });
  for (const size of icon.sizes) {
    await testInfo.attach(`native-application-icon-${size.size}px`, {
      body: Buffer.from(size.png, 'base64'), contentType: 'image/png',
    });
    expect(size.olive, `${size.size}px OS icon has the sidebar olive background`).toBeGreaterThan(0.35);
    expect(size.white, `${size.size}px OS icon includes the white artwork`).toBeGreaterThan(0.025);
  }
});
