import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { load } from 'js-yaml';
import type { UpdateInfo } from 'electron-updater';
import { isArm64Mac, selectSupportedUpdateFile } from '../../src/main/updates.js';
import { closeDesktop, desktopEnvironment } from './environment.js';
import { dismissInstalledUpdateNotice, serveInstalledUpdatePayload } from './installed-update-helpers.js';
import { nativeApplicationIcon } from './native-application-icon.js';

interface Fixture {
  architecture: string;
  versions: string[];
  bootstrap: string;
  first: string;
  next: string;
  artifact: string;
  artifacts: Record<string, string>;
  manifest: string;
  port: number;
  storage: string;
  home: string;
  install: string;
  bundleId: string;
  assembled: boolean;
  iconMigration: boolean;
}

for (const route of ['builtin', 'manual'] as const) {
  test(`owned installed ${route} upgrade replaces the default icon and preserves the dataset`, async ({}, testInfo) => {
    test.skip(!process.env.SWCC_INSTALLED_UPDATE_FIXTURE, 'Opt-in signed installed acceptance; see docs/installed-updates.md.');
    test.setTimeout(240_000);
    const fixture = JSON.parse(readFileSync(resolve(process.env.SWCC_INSTALLED_UPDATE_FIXTURE!), 'utf8')) as Fixture;
    expect(['x64', 'arm64']).toContain(fixture.architecture);
    const owned = resolve('.work/installed-updates', fixture.architecture);
    expect(fixture.storage).toBe(join(owned, 'data'));
    expect(fixture.home).toBe(join(owned, 'home'));
    expect(fixture.install).toBe(join(owned, 'Applications/SWCC.app'));
    const outputDirectory = fixture.architecture === 'arm64' ? 'mac-arm64' : 'mac';
    expect(fixture.bootstrap).toBe(join(owned, 'release-0.2.0', outputDirectory, 'SWCC.app'));
    expect(fixture.first).toBe(join(owned, 'release-0.2.1', outputDirectory, 'SWCC.app'));
    expect(fixture.next).toBe(join(owned, 'release-0.2.2'));
    expect(fixture.artifact).toBe(join(fixture.next, `SWCC-0.2.2-mac-${fixture.architecture}.zip`));
    expect(fixture.assembled).toBe(true);
    expect(fixture.iconMigration, 'Regenerate fixtures to include an old-icon → sprout transition.').toBe(true);
    expect(fixture.artifacts).toEqual({
      'SWCC-0.2.2-mac-x64.zip': join(fixture.next, 'SWCC-0.2.2-mac-x64.zip'),
      'SWCC-0.2.2-mac-arm64.zip': join(fixture.next, 'SWCC-0.2.2-mac-arm64.zip'),
    });
    const selected = selectSupportedUpdateFile(load(fixture.manifest) as UpdateInfo);
    expect(selected).toBeTruthy();
    const selectedName = selected!.url.pathname.slice(1);
    expect(Object.keys(fixture.artifacts)).toContain(selectedName);
    const updatedArchitecture = route === 'manual' ? fixture.architecture : selectedName.endsWith('-arm64.zip') ? 'arm64' : 'x64';
    expect(fixture.port).toBe(fixture.architecture === 'arm64' ? 39871 : 39872);
    expect(fixture.bundleId).toBe('org.swcc.desktop.installed-acceptance');
    const executable = join(fixture.install, 'Contents/MacOS/SWCC');
    const report: Record<string, unknown> = {
      platform: process.platform, architecture: fixture.architecture, updatedArchitecture,
      rosettaTransition: route === 'builtin' && fixture.architecture === 'x64' && isArm64Mac(), notarized: false,
      route, bundleId: fixture.bundleId, installation: fixture.install, versions: fixture.versions,
      launcherAcceptance: 'Not measured: requires existing Dock items in an isolated OS account.',
    };
    const requests: string[] = [];
    const transport: { mode: 'valid' | 'network-error' | 'invalid' | 'slow' } = { mode: 'valid' };
    let desktop: ElectronApplication | undefined;
    let page!: Page;
    let server: Server | undefined;
    let volume: string | undefined;
    const output = join(owned, 'output');
    const evidenceBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/YQAAAABJRU5ErkJggg==', 'base64');
    const created: string[] = [];

    function command(program: string, args: string[]) {
      const result = spawnSync(program, args, { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(`${program} failed: ${result.stderr}`);
      return result.stdout.trim();
    }
    function installedVersion() {
      return command('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(fixture.install, 'Contents/Info.plist')]);
    }
    async function launch(path = executable, expectedArchitecture = fixture.architecture) {
      desktop = await electron.launch({
        executablePath: path, args: [`--user-data-dir=${fixture.storage}`],
        env: desktopEnvironment({ HOME: fixture.home }),
        timeout: 30_000,
      });
      page = await desktop.firstWindow();
      const identity = await desktop.evaluate(({ app }) => ({
        version: app.getVersion(), name: app.getName(), storage: app.getPath('userData'), packaged: app.isPackaged, architecture: process.arch,
      }));
      expect(identity.storage).toBe(fixture.storage);
      expect(identity.packaged).toBe(true);
      expect(identity.architecture).toBe(expectedArchitecture);
      expect(identity.name).toBe('SWCC');
      expect(command('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier',
        join(path, '../../Info.plist')])).toBe(fixture.bundleId);
      const acknowledge = page.getByRole('button', { name: 'I understand', exact: true });
      if (await acknowledge.isVisible()) await acknowledge.click();
      return identity;
    }
    async function ordinaryExit() {
    // Not closeDesktop: these exits must exercise the production guards and native updater.
      await desktop!.close();
      desktop = undefined;
      await new Promise(resolveWait => setTimeout(resolveWait, 1500));
    }
    async function settings() {
      await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    }
    async function dataset() {
      return page.evaluate(async () => {
        const result = await window.swcc.getState();
        if (!result.ok) throw new Error(result.error.message);
        const evidence = [];
        for (const year of result.value.years) {
          const details = await window.swcc.openYear(year.id);
          const files = await window.swcc.getEvidence(year.id);
          if (!details.ok || !files.ok) throw new Error('Dataset read failed.');
          evidence.push({ year: details.value, files: files.value });
        }
        if (result.value.selectedPackage) await window.swcc.openYear(result.value.selectedPackage.id);
        return { years: evidence, selected: result.value.selectedPackage?.id,
          lastBackupAt: result.value.lastBackupAt, lastBackupRevision: result.value.lastBackupRevision,
          recoveryNotice: result.value.recoveryNotice };
      });
    }
    async function observeIcon(phase: string, branded: boolean) {
      const icon = await nativeApplicationIcon(desktop, fixture.install);
      await testInfo.attach(`native-icon-${phase}`, { body: Buffer.from(icon.png, 'base64'), contentType: 'image/png' });
      report[`icon-${phase}`] = icon.sizes;
      for (const size of icon.sizes) {
        if (branded) {
          expect(size.olive, `${phase}: ${size.size}px olive background`).toBeGreaterThan(0.35);
          expect(size.white, `${phase}: ${size.size}px white artwork`).toBeGreaterThan(0.025);
        } else expect(size.olive, `${phase}: prior installation uses the old default icon`).toBeLessThan(0.05);
      }
    }

    try {
      for (const path of [fixture.storage, fixture.home, dirname(fixture.install), output]) {
        if (existsSync(path)) throw new Error(`Acceptance requires clean owned storage: ${path}`);
        mkdirSync(path, { recursive: true });
        created.push(path);
      }
      cpSync(fixture.bootstrap, fixture.install, { recursive: true, verbatimSymlinks: true });
      command('/usr/bin/codesign', ['--verify', '--deep', '--strict', fixture.install]);
      report.bootstrapSignatureVerified = true;
      expect(statSync(fixture.install).uid).toBe(process.getuid!());
      expect(installedVersion()).toBe('0.2.0');
      const legacy = await launch();
      expect(legacy.version).toBe('0.2.0');
      await observeIcon('bootstrap', false);
      expect(await page.evaluate(() => typeof window.swcc.getUpdateState)).toBe('undefined');
      await page.getByLabel('New package year').fill('2024');
      await page.getByLabel('New package year').press('Enter');
      await page.getByRole('navigation').getByRole('button', { name: 'Development plan', exact: true }).click();
      await page.getByRole('button', { name: 'Add activity', exact: true }).click();
      const activity = page.getByRole('dialog', { name: 'Record an activity' });
      await activity.getByLabel('Activity title').fill('Installed rollout evidence');
      await activity.getByRole('button', { name: 'Save activity', exact: true }).click();
      const evidencePath = join(output, 'owned-evidence.png');
      writeFileSync(evidencePath, evidenceBytes);
      await desktop!.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, evidencePath);
      await page.getByRole('button', { name: 'Import evidence file', exact: true }).click();
      await expect(page.getByRole('article', { name: 'Evidence E1' })).toContainText('owned-evidence.png');
      await page.evaluate(async () => {
        const year = await window.swcc.createYear(2025);
        if (!year.ok) throw new Error(year.error.message);
      });
      const before = await dataset();
      await ordinaryExit();
      rmSync(evidencePath);
      rmSync(fixture.install, { recursive: true });
      cpSync(fixture.first, fixture.install, { recursive: true, verbatimSymlinks: true });
      expect(installedVersion()).toBe('0.2.1');
      const first = await launch();
      expect(first.version).toBe('0.2.1');
      await observeIcon('before-upgrade', false);
      expect(await dataset()).toEqual(before);
      await settings();
      await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).toBeChecked();
      await page.getByText('Automatically check for and download updates', { exact: true }).click();
      report.bootstrap = '0.2.0 (historical no-updater source) → manual replacement → 0.2.1';

      server = createServer((request, response) => {
        const path = new URL(request.url!, 'http://127.0.0.1').pathname;
        requests.push(path);
        if (transport.mode === 'network-error') {
          response.writeHead(503).end('Controlled main-process transport failure');
        } else if (path === '/latest-mac.yml') {
          response.writeHead(200, { 'Content-Type': 'text/yaml' }).end(fixture.manifest);
        } else if (!serveInstalledUpdatePayload(fixture, path, transport.mode, response)) response.writeHead(404).end();
      });
      server.listen(fixture.port, '127.0.0.1');
      await once(server, 'listening');
      transport.mode = 'network-error';
      await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('failed');
      transport.mode = 'valid';
      await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeVisible();
      expect(requests.some(path => path.endsWith('.zip'))).toBe(false);
      transport.mode = 'invalid';
      await page.getByRole('button', { name: 'Download update', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('sha512 checksum mismatch');
      transport.mode = 'slow';
      await page.getByRole('button', { name: 'Retry download', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Downloading');
      await page.getByText('Automatically check for and download updates', { exact: true }).click();
      await page.getByText('Automatically check for and download updates', { exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Download cancelled');
      transport.mode = 'valid';
      await page.getByText('Automatically check for and download updates', { exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('Version 0.2.2 is ready', { timeout: 30_000 });
      expect(requests).toContain(`/${selectedName}`);
      await page.getByText('Automatically check for and download updates', { exact: true }).click();
      await dismissInstalledUpdateNotice(page);
      const downloads = requests.length;
      await ordinaryExit();
      expect(installedVersion()).toBe('0.2.1');
      const reopened = await launch();
      expect(reopened.version).toBe('0.2.1');
      await settings();
      await expect(page.getByRole('checkbox', { name: 'Automatically check for and download updates' })).not.toBeChecked();
      await expect(page.getByRole('status', { name: 'Update ready notice' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();
      expect(requests).toHaveLength(downloads);
      report.ordinaryExitAndReopen = '0.2.1 unchanged; cache retained offline; opt-out and dismissal retained';
      report.transport = 'Main-process 503, SHA-512 rejection, cancellation, manual check-only, automatic discovery/download';

      // Real generated read-only volume, not a mocked filesystem access result.
      const dmg = join(owned, 'release-0.2.1', `SWCC-0.2.1-mac-${fixture.architecture}.dmg`);
      const mount = join(owned, 'readonly-volume');
      if (existsSync(mount)) throw new Error(`Acceptance requires a clean owned mountpoint: ${mount}`);
      mkdirSync(mount);
      created.push(mount);
      command('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg]);
      volume = mount;
      await ordinaryExit();
      await launch(join(mount, 'SWCC.app/Contents/MacOS/SWCC'));
      await settings();
      await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Update status' })).toContainText('read-only');
      await expect(page.getByRole('button', { name: 'Open matching release installer', exact: true })).toBeVisible();
      const guidance = await page.evaluate(() => window.swcc.getUpdateState());
      expect(guidance.ok && guidance.value.installerUrl)
        .toBe(`https://github.com/andreaskinga-lgtm/SWCC/releases/download/v0.2.2/SWCC-0.2.2-mac-${fixture.architecture}.dmg`);
      expect(desktop!.windows()).toHaveLength(1);
      await ordinaryExit();
      command('/usr/bin/hdiutil', ['detach', mount]);
      volume = undefined;
      expect(installedVersion()).toBe('0.2.1');
      report.readonly = 'Real read-only DMG refused replacement, matching manual installer offered; no queued restart';

      expect((await launch()).version).toBe('0.2.1');
      expect(installedVersion()).toBe('0.2.1');
      await settings();
      const start = Date.now();
      if (route === 'builtin') {
        await page.getByRole('button', { name: 'Restart to update', exact: true }).click();
      } else {
        await ordinaryExit();
        rmSync(fixture.install, { recursive: true });
        cpSync(join(fixture.next, fixture.architecture === 'arm64' ? 'mac-arm64' : 'mac', 'SWCC.app'),
          fixture.install, { recursive: true, verbatimSymlinks: true });
      }
      await expect.poll(installedVersion, { timeout: 60_000, intervals: [500, 1000] }).toBe('0.2.2');
      report.installMilliseconds = Date.now() - start;
      report.nativeVersion = installedVersion();
      if (route === 'builtin') {
        desktop = undefined;
        // The signed test entry writes only the owned process marker; never terminate
        // an application by name, or target a user's installed SWCC.
        const markerPath = join(fixture.storage, 'installed-process.json');
        await expect.poll(() => existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, 'utf8')).version : null)
          .toBe('0.2.2');
        const marker = JSON.parse(readFileSync(markerPath, 'utf8')) as { pid: number; executable: string };
        expect(marker.executable).toBe(executable);
        expect(Number.isSafeInteger(marker.pid) && marker.pid > 0).toBe(true);
        expect(command('/bin/ps', ['-p', String(marker.pid), '-o', 'comm='])).toBe(executable);
        report.nativeRelaunchVerified = true;
        process.kill(marker.pid, 'SIGKILL');
        await expect.poll(() => spawnSync('/bin/ps', ['-p', String(marker.pid), '-o', 'comm=']).status,
          { timeout: 10_000 }).toBe(1);
      }
      command('/usr/bin/codesign', ['--verify', '--deep', '--strict', fixture.install]);
      const updated = await launch(executable, updatedArchitecture);
      expect(updated.version).toBe('0.2.2');
      await observeIcon('after-upgrade', true);
      expect(await dataset()).toEqual(before);
      const files = before.years.flatMap(year => year.files);
      expect(files).toHaveLength(1);
      await page.getByRole('navigation').getByRole('button', { name: 'Development plan', exact: true }).click();
      // Dataset metadata and evidence bytes are exercised through SWCC's public preview.
      const originalYear = before.years.find(year => year.year.year === 2024)!;
      await page.evaluate(id => window.swcc.openYear(id), originalYear.year.id);
      const preview = await page.evaluate(async selection => window.swcc.previewEvidence(selection),
        { packageId: originalYear.year.id, activityId: files[0].activityId, evidenceId: files[0].id });
      expect(preview).toMatchObject({ ok: true, value: { type: 'image/png' } });
      if (preview.ok) expect(Buffer.from(preview.value.data)).toEqual(evidenceBytes);
      report.dataset = 'Two years, selected year, stable IDs/records and managed evidence preserved; source evidence removed';
      report.requests = requests;
    } finally {
      try {
        if (desktop) await closeDesktop(desktop);
        const markerPath = join(fixture.storage, 'installed-process.json');
        if (created.includes(fixture.storage) && existsSync(markerPath)) {
          const marker = JSON.parse(readFileSync(markerPath, 'utf8')) as { pid: number; executable: string };
          const current = spawnSync('/bin/ps', ['-p', String(marker.pid), '-o', 'comm='], { encoding: 'utf8' }).stdout.trim();
          if (Number.isSafeInteger(marker.pid) && marker.pid > 0
          && (marker.executable === executable || marker.executable === join(owned, 'readonly-volume/SWCC.app/Contents/MacOS/SWCC'))
          && current === marker.executable) {
            try { process.kill(marker.pid, 'SIGKILL'); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
            await expect.poll(() => spawnSync('/bin/ps', ['-p', String(marker.pid), '-o', 'comm=']).status,
              { timeout: 10_000 }).toBe(1);
          }
        }
      } finally {
        if (volume) command('/usr/bin/hdiutil', ['detach', volume]);
        if (server) {
          server.closeAllConnections();
          await new Promise<void>(resolveClose => server!.close(() => resolveClose()));
        }
        await testInfo.attach('installed-evidence', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
        for (const path of created)
          rmSync(path, { recursive: true, force: true });
      }
    }
  });
}
