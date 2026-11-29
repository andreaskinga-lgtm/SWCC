import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dump, load } from 'js-yaml';
import { join, resolve } from 'node:path';

async function readManifest(filePath) {
  let manifest;
  try {
    manifest = load(await readFile(filePath, 'utf8'));
  } catch (failure) {
    throw new Error(`Could not read update metadata ${filePath}: ${failure instanceof Error ? failure.message : String(failure)}`);
  }
  assert.ok(manifest && typeof manifest === 'object' && !Array.isArray(manifest), `${filePath} must contain a YAML object`);
  return manifest;
}

async function requireFile(directory, name, description) {
  const filePath = join(directory, name);
  let details;
  try {
    details = await stat(filePath);
  } catch {
    throw new Error(`${description} is missing: ${name}`);
  }
  assert.ok(details.isFile(), `${description} is not a file: ${name}`);
  return { filePath, details };
}

async function sha512(filePath) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('base64');
}

async function verifyFileEntry(directory, manifestName, file) {
  assert.ok(file && typeof file === 'object', `${manifestName} contains an invalid file entry`);
  assert.ok(typeof file.url === 'string' && /^[A-Za-z0-9._-]+$/.test(file.url), `${manifestName} must reference a portable asset name`);
  assert.match(file.sha512, /^[A-Za-z0-9+/]{86}==$/, `${manifestName} must contain a base64 SHA-512 checksum for ${file.url}`);
  assert.ok(Number.isSafeInteger(file.size) && file.size > 0, `${manifestName} must contain a positive size for ${file.url}`);

  const { filePath, details } = await requireFile(directory, file.url, `${manifestName} update asset`);
  assert.equal(file.size, details.size, `${manifestName} size does not match ${file.url}`);
  assert.equal(await sha512(filePath), file.sha512, `${manifestName} SHA-512 does not match ${file.url}`);

  if (file.blockMapSize != null) {
    assert.ok(Number.isSafeInteger(file.blockMapSize) && file.blockMapSize > 0, `${manifestName} has an invalid block map size for ${file.url}`);
    const blockMap = await requireFile(directory, `${file.url}.blockmap`, `${manifestName} block map`);
    assert.equal(file.blockMapSize, blockMap.details.size, `${manifestName} block map size does not match ${file.url}.blockmap`);
  }
}

async function validateMetadata(directory, fileName, version, expectedAssets, optionalAssets = []) {
  const manifest = await readManifest(join(directory, fileName));
  assert.equal(manifest.version, version, `${fileName} version does not match ${version}`);
  assert.ok(Array.isArray(manifest.files), `${fileName} must contain updater file metadata`);
  for (const file of manifest.files) {
    assert.ok(file && typeof file.url === 'string' && /^[A-Za-z0-9._-]+$/.test(file.url), `${fileName} must reference a portable asset name`);
  }
  assert.equal(new Set(manifest.files.map(file => file.url)).size, manifest.files.length, `${fileName} must not contain duplicate assets`);
  assert.deepEqual(
    manifest.files.filter(file => !optionalAssets.includes(file.url)).map(file => file.url),
    expectedAssets,
    `${fileName} must reference exactly these updater assets: ${expectedAssets.join(', ')}`,
  );

  for (const file of manifest.files) await verifyFileEntry(directory, fileName, file);

  const legacyFile = manifest.files.find(file => file.url === manifest.path && expectedAssets.includes(file.url));
  assert.ok(legacyFile, `${fileName} legacy path must match an updater asset`);
  assert.equal(manifest.sha512, legacyFile.sha512, `${fileName} legacy SHA-512 must match its path`);
  return manifest;
}

function macAssetName(productName, version, architecture) {
  return `${productName}-${version}-mac-${architecture}.zip`;
}

async function validateWindows(directory, productName, version) {
  const name = `${productName}-${version}-win-x64.exe`;
  await requireFile(directory, name, 'Windows manual NSIS installer');
  await validateMetadata(directory, 'latest.yml', version, [name]);
}

async function validateMac(directory, productName, version, architecture, metadataName = 'latest-mac.yml') {
  const architectures = architecture === 'both' ? ['x64', 'arm64'] : [architecture];
  const expectedAssets = architectures.map(arch => macAssetName(productName, version, arch));
  const installers = architectures.map(arch => `${productName}-${version}-mac-${arch}.dmg`);
  const manifest = await validateMetadata(directory, metadataName, version, expectedAssets, architecture === 'both' ? [] : installers);
  for (let index = 0; index < architectures.length; index++) {
    await requireFile(directory, installers[index], `macOS ${architectures[index]} manual installer`);
  }
  return manifest;
}

function comparableMacMetadata(manifest) {
  const metadata = { ...manifest };
  delete metadata.files;
  delete metadata.path;
  delete metadata.sha512;
  delete metadata.releaseDate;
  return metadata;
}

async function assembleMac(directory, productName, version) {
  const x64File = 'latest-mac-x64.yml';
  const arm64File = 'latest-mac-arm64.yml';
  const x64 = await validateMac(directory, productName, version, 'x64', x64File);
  const arm64 = await validateMac(directory, productName, version, 'arm64', arm64File);
  assert.deepEqual(comparableMacMetadata(x64), comparableMacMetadata(arm64), 'macOS architecture metadata must describe the same release');

  const x64Entry = x64.files.find(file => file.url === macAssetName(productName, version, 'x64'));
  const arm64Entry = arm64.files.find(file => file.url === macAssetName(productName, version, 'arm64'));
  const combined = {
    ...x64,
    files: [x64Entry, arm64Entry],
    path: x64Entry.url,
    sha512: x64Entry.sha512,
  };
  const output = join(directory, 'latest-mac.yml');

  await writeFile(output, dump(combined, { lineWidth: -1, noRefs: true }));
  try {
    await validateMac(directory, productName, version, 'both');
  } catch (failure) {
    await unlink(output).catch(() => undefined);
    throw failure;
  }
  await unlink(join(directory, x64File));
  await unlink(join(directory, arm64File));
}

async function validateRelease(directory, productName, version) {
  await validateWindows(directory, productName, version);
  await validateMac(directory, productName, version, 'both');
  for (const architecture of ['x64', 'arm64']) {
    const stagingManifest = join(directory, `latest-mac-${architecture}.yml`);
    try {
      await stat(stagingManifest);
    } catch (failure) {
      if (failure?.code === 'ENOENT') continue;
      throw failure;
    }
    throw new Error(`Architecture staging metadata must not be published: ${stagingManifest}`);
  }
}

function parseOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    assert.ok(name?.startsWith('--') && value != null && !value.startsWith('--'), 'Options must be provided as --name value pairs');
    options[name.slice(2)] = value;
  }
  return options;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = parseOptions(args);
  const project = JSON.parse(await readFile(resolve('package.json'), 'utf8'));
  const productName = project.productName;
  const version = options.version ?? project.version;
  const directory = resolve(options.directory ?? 'release');

  assert.equal(version, project.version, 'Release metadata version must match package.json');
  assert.ok(typeof productName === 'string' && productName.length > 0, 'package.json must define productName');

  if (command === 'validate') {
    if (options.platform === 'win') {
      assert.ok(options.architecture == null || options.architecture === 'x64', 'Windows release metadata supports x64 only');
      await validateWindows(directory, productName, version);
      console.log(`Validated Windows x64 update metadata for ${productName} ${version}.`);
    } else if (options.platform === 'mac') {
      assert.ok(options.architecture === 'x64' || options.architecture === 'arm64' || options.architecture === 'both', 'macOS validation requires --architecture x64, arm64, or both');
      await validateMac(directory, productName, version, options.architecture);
      console.log(`Validated macOS ${options.architecture} update metadata for ${productName} ${version}.`);
    } else {
      throw new Error('Validation requires --platform win or --platform mac.');
    }
  } else if (command === 'assemble') {
    await assembleMac(directory, productName, version);
    console.log(`Assembled and validated the dual-architecture macOS feed for ${productName} ${version}.`);
  } else if (command === 'validate-release') {
    await validateRelease(directory, productName, version);
    console.log(`Validated the complete Windows and macOS release contract for ${productName} ${version}.`);
  } else {
    throw new Error('Usage: release-contract.mjs validate|assemble|validate-release [--platform win|mac] [--architecture x64|arm64] [--version VERSION] [--directory PATH]');
  }
}

main().catch(failure => {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exitCode = 1;
});
