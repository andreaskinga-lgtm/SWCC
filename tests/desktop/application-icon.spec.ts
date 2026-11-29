import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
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
    if (process.platform === 'win32') {
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Drawing
        $path = $env:SWCC_ICON_DIAGNOSTIC_PATH
        $icon = [Drawing.Icon]::ExtractAssociatedIcon($path)
        if (-not $icon) { throw 'Windows shell returned no executable icon.' }
        $bitmap = $icon.ToBitmap()
        $stream = New-Object IO.MemoryStream
        try {
          $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
          @{ png = [Convert]::ToBase64String($stream.ToArray())
             version = (Get-Item -LiteralPath $path).VersionInfo.ProductVersion
             path = $path } | ConvertTo-Json -Compress
        } finally { $stream.Dispose(); $bitmap.Dispose(); $icon.Dispose() }
      `], { encoding: 'utf8', timeout: 15_000, env: { ...process.env, SWCC_ICON_DIAGNOSTIC_PATH: executable } });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(`Windows shell icon diagnostics failed: ${result.stderr}`);
      const shell: { png: string; version: string; path: string } = JSON.parse(result.stdout);
      await testInfo.attach('windows-shell-icon', { body: Buffer.from(shell.png, 'base64'), contentType: 'image/png' });
      await testInfo.attach('windows-shell-details', {
        body: JSON.stringify({ version: shell.version, path: shell.path }), contentType: 'application/json',
      });
    }
    const icon = await nativeApplicationIcon(desktop,
      process.platform === 'darwin' ? resolve(executable, '../../..') : executable);
    await testInfo.attach('native-application-icon', { body: Buffer.from(icon.png, 'base64'), contentType: 'image/png' });
    await testInfo.attach('native-icon-measurements', {
      body: JSON.stringify(icon.sizes.map(({ size, olive, white }) => ({ size, olive, white }))),
      contentType: 'application/json',
    });
    for (const size of icon.sizes) {
      await testInfo.attach(`native-application-icon-${size.size}px`, {
        body: Buffer.from(size.png, 'base64'), contentType: 'image/png',
      });
    }
    for (const size of icon.sizes) {
      expect(size.olive, `${size.size}px OS icon has the sidebar olive background`).toBeGreaterThan(0.35);
      expect(size.white, `${size.size}px OS icon includes the white artwork`).toBeGreaterThan(0.025);
    }
  } finally {
    if (desktop) await closeDesktop(desktop);
    rmSync(storage, { recursive: true });
  }
});
