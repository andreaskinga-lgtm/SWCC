import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

async function main() {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--version'),
    'Usage: node scripts/release-notes.mjs [--version VERSION]');
  const project = JSON.parse(await readFile(resolve('package.json'), 'utf8'));
  const version = args[1] ?? project.version;
  assert.match(version, /^\d+\.\d+\.\d+(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$/, 'Expected a release version such as 1.0.0 or 1.0.0-beta.1');
  const { productName, build: { publish } } = project;
  assert.equal(publish.provider, 'github', 'Release notes require the GitHub publishing configuration');
  const highlightsPath = resolve('docs', 'releases', `${version}.md`);
  const highlights = await readFile(highlightsPath, 'utf8');
  assert.match(highlights, /^## What's new\r?\n\s*-\s+\S/, `${highlightsPath} must start with "## What's new" and include release highlights as bullets`);

  const downloads = `https://github.com/${publish.owner}/${publish.repo}/releases/download/v${version}`;
  const asset = suffix => `${downloads}/${productName}-${version}-${suffix}`;

  process.stdout.write(`${highlights.trim()}

## Download ${productName} ${version}

**You only need one installer.** Click the download link for your computer below. You do not need a GitHub account, Node.js, or any of the other files under Assets.

| Your computer | Download |
| --- | --- |
| Windows 11, 64-bit (x64) | [Download for Windows](${asset('win-x64.exe')}) |
| Mac with Apple Silicon (M1, M2, M3, or newer), macOS 14 or later | [Download for Apple Silicon Mac](${asset('mac-arm64.dmg')}) |
| Mac with an Intel processor, macOS 14 or later | [Download for Intel Mac](${asset('mac-x64.dmg')}) |

**Not sure which Mac you have?** Open **Apple menu > About This Mac**. If it says **Chip: Apple M...**, choose Apple Silicon. If it says **Processor: Intel...**, choose Intel.

## Already using SWCC?

**Create a full backup before upgrading:** open **Settings > Backup & Restore > Create full backup**, and save it outside the app's storage, preferably on another device. Annual PDF and portfolio exports are not restorable full backups.

For an in-app update, open **Settings > Updates > Check for updates**. If offered, choose **Download update**, then **Restart to update** when you are ready. Automatic downloads may already have completed. Simply closing SWCC does not install an update.

In-app updates are available only for published stable releases. If you have SWCC 0.2.0 or earlier, are installing a prerelease, or cannot use the updater, use the manual steps below. Close SWCC first and install over the existing application in the same location. Do not uninstall SWCC or delete its app data.

## Install on a Mac

1. Click the matching Mac download link above. Your browser saves a file ending in **.dmg**, usually in **Downloads**.
2. Close SWCC if it is running, then double-click the downloaded **.dmg** file.
3. In the window that opens, drag **SWCC** onto **Applications**. If you are upgrading, choose **Replace** when asked.
4. Eject the SWCC disk image in Finder, then open **SWCC from Applications**, not from the disk image.

The Mac app is Developer ID signed and Apple-notarized. If macOS blocks it or says it is damaged, stop and report the message rather than disabling security checks.

## Install on Windows

1. Click **Download for Windows** above. Your browser saves a file ending in **.exe**, usually in **Downloads**.
2. Close SWCC if it is running, then double-click the downloaded **.exe** file and follow the installer prompts. It installs for your Windows user account.
3. Open **SWCC** from the Start menu.

**Windows security warning:** the Windows installer is currently unsigned, so SmartScreen may show **Windows protected your PC**. Only if you downloaded it from this official release and trust it, choose **More info > Run anyway**, if offered. If you are unsure, stop and ask for help. On a work-managed computer, ask your administrator if installation is blocked; do not disable Windows security protections or bypass organizational policy.

## If installation or updating is blocked

If SWCC is running from a read-only Mac disk image, close it and follow the Mac installation steps above. If an update cannot replace the installed app because of permissions, use the matching manual installer in a writable application location, or ask your administrator on a managed computer. Do not bypass OS permissions.

## What are the other files under Assets?

**You can ignore them when installing SWCC.** GitHub lists the installers together with files used by the updater and developers.

<details>
<summary>File details (optional)</summary>

- **.zip files named SWCC-...-mac-...**: the Mac in-app updater downloads these automatically. Use the **.dmg** link above for a manual installation.
- **latest.yml and latest-mac.yml**: tell the Windows and Mac updaters which version and files are available, including sizes and integrity checksums. These must stay attached to the release.
- **.zip.blockmap and .exe.blockmap**: help the updater download only changed portions of a file. If differential downloading is unavailable, it falls back to the full update.
- **.dmg.blockmap**, if present: generated alongside Mac disk images, but not used by SWCC's current ZIP-based updater feed.
- **SHA256SUMS.txt**: optional checksums for verifying the three manual installers. Most users do not need this file. A matching checksum checks file integrity, not the identity of the unsigned Windows publisher.
- **Source code (zip) and Source code (tar.gz)**: GitHub's automatically generated source archives for developers. They are not installable apps.

</details>
`);
}

main().catch(failure => {
  console.error(`Could not generate release notes: ${failure instanceof Error ? failure.message : String(failure)}`);
  process.exitCode = 1;
});
