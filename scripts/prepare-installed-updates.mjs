import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { dump, load } from 'js-yaml';

// These artifacts are deliberately not release artifacts: the signed entry point
// pins isolation even when Squirrel relaunches without command-line arguments.
const root = resolve('.work/installed-updates');
const architecture = process.argv[2];
if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(architecture))
  throw new Error('Usage on macOS: node scripts/prepare-installed-updates.mjs arm64|x64');
const directory = join(root, architecture);
if (existsSync(directory)) throw new Error(`Remove the owned fixture directory before rebuilding: ${directory}`);
mkdirSync(root, { recursive: true });
const identities = spawnSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
const identity = (identities.stdout ?? '').split('\n').find(line => line.includes('Developer ID Application'))?.match(/\b[A-F0-9]{40}\b/)?.[0];
if (!identity) throw new Error('No local Developer ID Application identity is available; no credentials will be provisioned.');
const probe = join(root, `signing-probe-${architecture}`);
try {
  copyFileSync('/usr/bin/true', probe);
  const signed = spawnSync('/usr/bin/codesign', ['--force', '--sign', identity, '--timestamp=none', probe],
    { encoding: 'utf8', timeout: 30_000 });
  if (signed.status !== 0)
    throw new Error(`Local signing is unavailable (${signed.error?.code ?? signed.status}); unlock/authorize the local keychain manually, then retry. Identity and signer output withheld.`);
} finally {
  rmSync(probe, { force: true });
  rmSync(`${probe}.cstemp`, { force: true });
}
mkdirSync(directory, { recursive: true });
const bootstrapCommit = '7310911494293e81f628669332d45b00e8451418';
const versions = ['0.2.0', '0.2.1', '0.2.2'];
const port = architecture === 'arm64' ? 39871 : 39872;
const storage = join(directory, 'data');
const home = join(directory, 'home');
const install = join(directory, 'Applications/SWCC.app');
const bundleId = 'org.swcc.desktop.installed-acceptance';

async function run(command, args, cwd = process.cwd()) {
  await new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
    let output = '';
    let timedOut = false;
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => {
      timedOut = true;
      const processes = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' }).stdout
        .trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
      const owned = [child.pid];
      for (let index = 0; index < owned.length; index++)
        for (const [pid, parent] of processes) if (parent === owned[index]) owned.push(pid);
      for (const pid of owned.reverse()) {
        try { process.kill(pid, 'SIGKILL'); } catch { /* A child may already have exited. */ }
      }
    }, 180_000);
    child.once('error', error => { clearTimeout(timer); rejectRun(error); });
    child.once('close', status => {
      clearTimeout(timer);
      // Local keychain selection must never print the signing identity.
      console.log(output.split('\n').filter(line => !/identity|certificate|signing|notariz/i.test(line)).join('\n'));
      if (status === 0 && !timedOut) resolveRun();
      else rejectRun(new Error(`${command} failed (${timedOut ? '180-second timeout' : status}); sensitive signing lines omitted.`));
    });
  });
}

await run('npm', ['run', 'build']);
for (const version of versions) {
  const source = join(directory, `source-${version}`);
  mkdirSync(source);
  if (version === versions[0]) {
    const archive = join(directory, 'bootstrap.tar');
    await run('git', ['archive', '--format=tar', '--output', archive, bootstrapCommit]);
    await run('tar', ['-xf', archive, '-C', source]);
    rmSync(archive);
    symlinkSync(resolve('node_modules'), join(source, 'node_modules'), 'dir');
    await run('npm', ['run', 'build'], source);
  } else {
    for (const name of ['dist', 'resources', 'build', 'package.json']) cpSync(resolve(name), join(source, name), { recursive: true });
    symlinkSync(resolve('node_modules'), join(source, 'node_modules'), 'dir');
  }
  const project = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  delete project.build;
  project.version = version;
  project.main = 'dist/installed-isolation.cjs';
  writeFileSync(join(source, 'package.json'), JSON.stringify(project, null, 2));
  writeFileSync(join(source, 'dist/installed-isolation.cjs'), `
const { app, session } = require('electron');
const fs = require('node:fs');
process.env.HOME = ${JSON.stringify(home)};
fs.mkdirSync(${JSON.stringify(home)}, { recursive: true });
fs.mkdirSync(${JSON.stringify(join(home, 'Library/Application Support'))}, { recursive: true });
app.setPath('appData', ${JSON.stringify(join(home, 'Library/Application Support'))});
app.commandLine.appendSwitch('user-data-dir', ${JSON.stringify(storage)});
fs.mkdirSync(${JSON.stringify(storage)}, { recursive: true });
fs.writeFileSync(${JSON.stringify(join(storage, 'installed-process.json'))}, JSON.stringify({
  pid: process.pid, executable: process.execPath, version: app.getVersion()
}));
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    callback({ cancel: new URL(details.url).hostname !== '127.0.0.1' });
  });
  return import('./main/index.js');
});
`);
  const output = join(directory, `release-${version}`);
  const config = join(directory, `builder-${version}.json`);
  writeFileSync(config, JSON.stringify({
    ...JSON.parse(readFileSync('package.json', 'utf8')).build,
    appId: bundleId,
    directories: { app: source, output },
    files: ['dist/**/*', 'package.json'],
    forceCodeSigning: true,
    mac: { ...JSON.parse(readFileSync('package.json', 'utf8')).build.mac, notarize: false, timestamp: 'none' },
    publish: { provider: 'generic', url: `http://127.0.0.1:${port}/`, updaterCacheDirName: `swcc-acceptance-${architecture}` },
  }));
  await run(resolve('node_modules/.bin/electron-builder'), [
    '--mac', 'zip', 'dmg', `--${architecture}`, '--publish', 'never', '--config', config,
  ]);
  const app = join(output, architecture === 'arm64' ? 'mac-arm64/SWCC.app' : 'mac/SWCC.app');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
}
const next = join(directory, 'release-0.2.2');
const manifest = load(readFileSync(join(next, 'latest-mac.yml'), 'utf8'));
const artifact = join(next, manifest.files[0].url);
const bytes = readFileSync(artifact);
if (createHash('sha512').update(bytes).digest('base64') !== manifest.files[0].sha512)
  throw new Error('Builder payload does not match updater manifest.');
writeFileSync(join(directory, 'fixture.json'), JSON.stringify({
  architecture, versions, bootstrapCommit, port, storage, home, install, bundleId,
  sourceCommit: spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
  bootstrap: join(directory, 'release-0.2.0', architecture === 'arm64' ? 'mac-arm64/SWCC.app' : 'mac/SWCC.app'),
  first: join(directory, 'release-0.2.1', architecture === 'arm64' ? 'mac-arm64/SWCC.app' : 'mac/SWCC.app'),
  next, manifest: dump(manifest), artifact,
}, null, 2));
console.log(`Prepared signed, unnotarized ${architecture} fixtures; no app was launched. ${directory}`);
const sibling = join(root, architecture === 'arm64' ? 'x64' : 'arm64', 'fixture.json');
if (existsSync(sibling)) {
  const feed = join(root, 'assembled-feed');
  mkdirSync(feed, { recursive: true });
  for (const arch of ['x64', 'arm64']) {
    const release = join(root, arch, 'release-0.2.2');
    copyFileSync(join(release, 'latest-mac.yml'), join(feed, `latest-mac-${arch}.yml`));
    for (const extension of ['zip', 'dmg'])
      copyFileSync(join(release, `SWCC-0.2.2-mac-${arch}.${extension}`), join(feed, `SWCC-0.2.2-mac-${arch}.${extension}`));
  }
  await run(process.execPath, [resolve('scripts/release-contract.mjs'), 'assemble', '--directory', feed],
    join(directory, 'source-0.2.2'));
  for (const arch of ['x64', 'arm64']) {
    const path = join(root, arch, 'fixture.json');
    const fixture = JSON.parse(readFileSync(path, 'utf8'));
    fixture.manifest = readFileSync(join(feed, 'latest-mac.yml'), 'utf8');
    fixture.assembled = true;
    writeFileSync(path, JSON.stringify(fixture, null, 2));
  }
  console.log('Both architectures now use the existing release-contract assembler output.');
} else {
  console.log('Build the other architecture before installed acceptance; a single-architecture feed is not accepted.');
}
