import { afterEach, expect, test } from 'vitest';
import { MacUpdater } from 'electron-updater';
import { dump, load } from 'js-yaml';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { version }: { version: string } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const contractScript = resolve('scripts/release-contract.mjs');
const releaseNotesScript = resolve('scripts/release-notes.mjs');
const fixtureRoots: string[] = [];

const windowsInstaller = {
  name: `SWCC-${version}-win-x64.exe`,
  data: 'fixture: SWCC Windows NSIS payload v0.2.0\n',
  size: 42,
  sha512: 'dw3lNon6aBVxFcVxHa8hpnNaCQTgNSmfKTHpsnbiFf2/afpqhkUvFsRb6ieNRbRb5HkRRYvpzaEh9eyTeCpllA==',
  blockmap: {
    data: 'fixture: Windows blockmap\n',
    size: 26,
  },
};

const macInstallers = {
  x64: {
    name: `SWCC-${version}-mac-x64.zip`,
    data: 'fixture: SWCC Intel ZIP payload v0.2.0\n',
    size: 39,
    sha512: 'UQfYcUGLxCpgot2iOGSfLM23shfAETG1Dgfl62XoBdORMKvsilX1G68dDakq4BJ81rBKIBCNGL+iTHxZsLQnHQ==',
    blockmap: {
      data: 'fixture: Intel blockmap\n',
      size: 24,
    },
  },
  arm64: {
    name: `SWCC-${version}-mac-arm64.zip`,
    data: 'fixture: SWCC Apple Silicon ZIP payload v0.2.0\n',
    size: 47,
    sha512: 'i0JH2hiNsw6iVuJmaXxMyeyVdWjo8zwsu0XNy7Mu4hqG2R3SUlxz1tWAMJtLNS1ACGmdI3bRS1nMjt4Dsa8DaA==',
    blockmap: {
      data: 'fixture: Apple Silicon blockmap\n',
      size: 32,
    },
  },
};

interface UpdateFile {
  url: string;
  sha512: string;
  size: number;
  blockMapSize?: number;
}

interface UpdateManifest {
  version: string;
  path: string;
  sha512: string;
  releaseDate: string;
  files: UpdateFile[];
}

class MacUpdaterWithArchitectureSelection extends MacUpdater {
  static filesForArchitecture(files: never[], isArm64Mac: boolean) {
    return this.filterFilesForArch(files, isArm64Mac);
  }
}

afterEach(() => {
  for (const root of fixtureRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixtureDirectory() {
  const directory = resolve('.work', `release-contract-${randomUUID()}`);
  mkdirSync(directory, { recursive: true });
  fixtureRoots.push(directory);
  return directory;
}

function writeMacArtifact(directory: string, arch: 'x64' | 'arm64', manifestVersion = version) {
  const artifact = macInstallers[arch];
  writeFileSync(join(directory, artifact.name), artifact.data);
  writeFileSync(join(directory, `${artifact.name}.blockmap`), artifact.blockmap.data);
  writeFileSync(join(directory, `SWCC-${version}-mac-${arch}.dmg`), `fixture: ${arch} manual installer\n`);
  writeFileSync(join(directory, `latest-mac-${arch}.yml`), `version: ${manifestVersion}
files:
  - url: ${artifact.name}
    sha512: ${artifact.sha512}
    size: ${artifact.size}
    blockMapSize: ${artifact.blockmap.size}
path: ${artifact.name}
sha512: ${artifact.sha512}
releaseDate: '${arch === 'x64' ? '2026-11-28T16:00:00.000Z' : '2026-11-28T16:00:10.000Z'}'
releaseNotes: Release contract fixture
`);
}

function writeWindowsArtifacts(directory: string) {
  writeFileSync(join(directory, windowsInstaller.name), windowsInstaller.data);
  writeFileSync(join(directory, `${windowsInstaller.name}.blockmap`), windowsInstaller.blockmap.data);
  writeFileSync(join(directory, 'latest.yml'), `version: ${version}
files:
  - url: ${windowsInstaller.name}
    sha512: ${windowsInstaller.sha512}
    size: ${windowsInstaller.size}
    blockMapSize: ${windowsInstaller.blockmap.size}
path: ${windowsInstaller.name}
sha512: ${windowsInstaller.sha512}
`);
}

function createWindowsFixture() {
  const directory = fixtureDirectory();
  writeWindowsArtifacts(directory);
  return directory;
}

function createMacFixture(arm64Version = version) {
  const directory = fixtureDirectory();
  writeMacArtifact(directory, 'x64');
  writeMacArtifact(directory, 'arm64', arm64Version);
  return directory;
}

function runContract(...args: string[]) {
  return spawnSync(process.execPath, [contractScript, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
}

function releaseNotesFixture(releaseVersion: string, highlights?: string) {
  const directory = fixtureDirectory();
  mkdirSync(join(directory, 'docs', 'releases'), { recursive: true });
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    version: '1.2.3',
    productName: 'SWCC',
    build: { publish: { provider: 'github', owner: 'example', repo: 'swcc' } },
  }));
  if (highlights !== undefined) writeFileSync(join(directory, 'docs', 'releases', `${releaseVersion}.md`), highlights);
  return directory;
}

test.each(['1.2.3', '2.0.0-beta.1'])('release notes for %s put curated highlights before three matching installer links', releaseVersion => {
  const highlights = "## What's new\n\n- A clearer annual workflow.\n";
  const directory = releaseNotesFixture(releaseVersion, highlights);
  const args = releaseVersion === '1.2.3' ? [] : ['--version', releaseVersion];
  const result = spawnSync(process.execPath, [releaseNotesScript, ...args], { cwd: directory, encoding: 'utf8' });

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.startsWith(highlights)).toBe(true);
  const links = [...result.stdout.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map(match => match[1]);
  expect(links).toEqual(['win-x64.exe', 'mac-arm64.dmg', 'mac-x64.dmg']
    .map(suffix => `https://github.com/example/swcc/releases/download/v${releaseVersion}/SWCC-${releaseVersion}-${suffix}`));
  expect(result.stdout).toContain(`## Download SWCC ${releaseVersion}`);
  expect(result.stdout).toContain('## Install on a Mac\n\n1.');
  expect(result.stdout).toContain('## Install on Windows\n\n1.');
  expect(result.stdout).toContain('## Already using SWCC?');
  expect(result.stdout).toContain('<details>');
});

test.each([undefined, '', "## What's new\n\n"])('release notes reject missing or empty version-specific highlights (%s)', highlights => {
  const directory = releaseNotesFixture('1.2.3', highlights);
  const result = spawnSync(process.execPath, [releaseNotesScript], { cwd: directory, encoding: 'utf8' });

  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('Could not generate release notes:');
  expect(result.stderr).toContain(join('docs', 'releases', '1.2.3.md'));
});

test('release notes reject a version that could escape the highlights directory', () => {
  const directory = releaseNotesFixture('1.2.3');
  const result = spawnSync(process.execPath, [releaseNotesScript, '--version', '../1.2.3'], { cwd: directory, encoding: 'utf8' });

  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('Expected a release version');
});

test.skipIf(process.platform !== 'darwin')('native ICNS small representations render the sprout rather than corrupt pixels', () => {
  const iconset = join(fixtureDirectory(), 'small.iconset');
  const conversion = spawnSync('/usr/bin/iconutil', ['-c', 'iconset', resolve('build/icons/app.icns'), '-o', iconset], {
    encoding: 'utf8', timeout: 15_000,
  });
  if (conversion.error) throw conversion.error;
  expect(conversion.status, conversion.stderr).toBe(0);
  const result = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `
    ObjC.import('AppKit');
    const measurements = [16, 32].map(size => {
      const path = ${JSON.stringify(iconset)} + '/icon_' + size + 'x' + size + '.png';
      const pixels = $.NSBitmapImageRep.imageRepWithContentsOfFile($(path));
      const width = Number(pixels.pixelsWide), height = Number(pixels.pixelsHigh);
      let olive = 0, white = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const color = pixels.colorAtXY(x, y).colorUsingColorSpace($.NSColorSpace.deviceRGBColorSpace);
        const red = color.redComponent * 255, green = color.greenComponent * 255, blue = color.blueComponent * 255;
        if (color.alphaComponent > 240 / 255 && red > 55 && red < 125 && green > red + 8 && green < 145 && blue < red - 20) olive++;
        if (color.alphaComponent > 240 / 255 && red > 190 && green > 190 && blue > 190 && Math.max(red, green, blue) - Math.min(red, green, blue) < 30) white++;
      }
      return { size, olive: olive / (width * height), white: white / (width * height) };
    });
    JSON.stringify(measurements);
  `], { encoding: 'utf8', timeout: 15_000 });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const measurements: { size: number; olive: number; white: number }[] = JSON.parse(result.stdout);
  for (const { size, olive, white } of measurements) {
    expect(olive, `${size}px native ICNS olive background`).toBeGreaterThan(0.35);
    expect(white, `${size}px native ICNS white sprout`).toBeGreaterThan(0.025);
  }
});

test('Windows update metadata verifies the NSIS payload, size, checksum, and blockmap', () => {
  const directory = createWindowsFixture();
  const result = runContract('validate', '--platform', 'win', '--architecture', 'x64', '--version', version, '--directory', directory);

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('Windows x64');
});

test('macOS assembly keeps both updater payloads and selects only the matching architecture', () => {
  const directory = createMacFixture();
  writeWindowsArtifacts(directory);
  const result = runContract('assemble', '--version', version, '--directory', directory);

  expect(result.status, result.stderr).toBe(0);
  const manifestPath = join(directory, 'latest-mac.yml');
  const manifest = load(readFileSync(manifestPath, 'utf8')) as UpdateManifest;
  expect(manifest.version).toBe(version);
  expect(manifest.files.map(file => file.url)).toEqual([macInstallers.x64.name, macInstallers.arm64.name]);
  expect(manifest.path).toBe(macInstallers.x64.name);
  expect(manifest.sha512).toBe(macInstallers.x64.sha512);
  expect(existsSync(join(directory, 'latest-mac-x64.yml'))).toBe(false);
  expect(existsSync(join(directory, 'latest-mac-arm64.yml'))).toBe(false);

  const resolvedFiles = manifest.files.map(info => ({
    url: new URL(info.url, `https://github.com/andreaskinga-lgtm/SWCC/releases/download/v${version}/`),
    info,
  }));
  const intelFiles = MacUpdaterWithArchitectureSelection.filesForArchitecture(resolvedFiles as never[], false);
  const appleSiliconFiles = MacUpdaterWithArchitectureSelection.filesForArchitecture(resolvedFiles as never[], true);
  expect(intelFiles.map(file => file.info.url)).toEqual([macInstallers.x64.name]);
  expect(appleSiliconFiles.map(file => file.info.url)).toEqual([macInstallers.arm64.name]);

  const releaseResult = runContract('validate-release', '--version', version, '--directory', directory);
  expect(releaseResult.status, releaseResult.stderr).toBe(0);
});

test('release assembly rejects macOS metadata from a different version before creating a channel manifest', () => {
  const directory = createMacFixture(`${version}-mismatch`);
  const result = runContract('assemble', '--version', version, '--directory', directory);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('version');
  expect(existsSync(join(directory, 'latest-mac.yml'))).toBe(false);
});

test('macOS builder metadata verifies matching DMGs and assembles a ZIP-only updater feed', () => {
  const directory = createMacFixture();
  for (const arch of ['x64', 'arm64'] as const) {
    const manifestPath = join(directory, `latest-mac-${arch}.yml`);
    const manifest = load(readFileSync(manifestPath, 'utf8')) as UpdateManifest;
    const name = `SWCC-${version}-mac-${arch}.dmg`;
    const data = readFileSync(join(directory, name));
    manifest.files.push({ url: name, sha512: createHash('sha512').update(data).digest('base64'), size: data.length });
    writeFileSync(manifestPath, dump(manifest));
    writeFileSync(join(directory, 'latest-mac.yml'), dump(manifest));
    const validated = runContract('validate', '--platform', 'mac', '--architecture', arch, '--directory', directory);
    expect(validated.status, validated.stderr).toBe(0);
  }

  const result = runContract('assemble', '--directory', directory);
  expect(result.status, result.stderr).toBe(0);
  const combined = load(readFileSync(join(directory, 'latest-mac.yml'), 'utf8')) as UpdateManifest;
  expect(combined.files.map(file => file.url)).toEqual([macInstallers.x64.name, macInstallers.arm64.name]);
});

test('macOS assembly rejects a matching DMG with invalid integrity metadata', () => {
  const directory = createMacFixture();
  const manifestPath = join(directory, 'latest-mac-x64.yml');
  const manifest = load(readFileSync(manifestPath, 'utf8')) as UpdateManifest;
  const name = `SWCC-${version}-mac-x64.dmg`;
  const data = readFileSync(join(directory, name));
  manifest.files.push({ url: name, sha512: macInstallers.x64.sha512, size: data.length });
  writeFileSync(manifestPath, dump(manifest));

  const result = runContract('assemble', '--directory', directory);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(`SHA-512 does not match ${name}`);
  expect(existsSync(join(directory, 'latest-mac.yml'))).toBe(false);
});

test('Windows metadata cannot use an absolute URL or a stale checksum', () => {
  const directory = createWindowsFixture();
  const manifestPath = join(directory, 'latest.yml');
  const manifest = readFileSync(manifestPath, 'utf8');
  writeFileSync(manifestPath, manifest.replace(windowsInstaller.name, `https://example.test/${windowsInstaller.name}`));

  const result = runContract('validate', '--platform', 'win', '--architecture', 'x64', '--version', version, '--directory', directory);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('portable asset name');

  writeFileSync(manifestPath, manifest.replace(windowsInstaller.sha512, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='));
  const checksumResult = runContract('validate', '--platform', 'win', '--architecture', 'x64', '--version', version, '--directory', directory);
  expect(checksumResult.status).not.toBe(0);
  expect(checksumResult.stderr).toContain('SHA-512');
});
