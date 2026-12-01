# SWCC maintainer notes

Development, release publishing, storage contracts and historical verification notes. Run commands from the repository root. For the project overview and basic build instructions, see the [README](../README.md).

The offline Electron app includes durable annual assessment drafts, independent annual standards, shared learning goals and activities, managed evidence files with integrity checks and repair, activity evidence notes and reflections, per-year standards review, automatic annual section completion, annual Forms PDF export with readable continuations, complete annual portfolio ZIP, full-app backup and recoverable whole-dataset restore. The production shell follows approved C / Learning map reference at commit `5477044`; prototype samples and simulated operations are not shipped.

## Run and check

Use npm and a compatible Node release (22.12+, or 24+). Dependencies are pinned in `package-lock.json`.

Development does not require installer builds. The [Release workflow](../.github/workflows/release.yml) builds Windows and macOS downloads; see [Publishing releases](#publishing-releases). Installed-target acceptance and cross-platform transfer checks are still separate from automated packaged-app smoke tests.

```sh
npm ci
npm run dev           # Vite renderer + Electron; restart for main/preload changes
npm run typecheck
npm run lint
npm test             # public application operations, real SQLite
npm run test:renderer # presentation and interaction checks in headless Chromium
npm run test:smoke    # five representative real-Electron journeys, builds first
npm run test:desktop # production file:// renderer in real Electron, no Vite server
npm run test:all     # all public-operation, browser-renderer and desktop checks
npm run build
npm start            # production assets; build first
npm run package:dir
npm run package:mac  # DMG and updater ZIP for the current Mac architecture; signing credentials below
npm run package:win  # unsigned x64 NSIS installer on Windows
```

`postinstall` rebuilds better-sqlite3 for the locked Electron version. `npm test` runs Vitest under Electron's Node runtime, using the **same SQLite native ABI as the application**. Do not alternate Node/Electron native rebuilds. Desktop tests launch actual windows; a usable graphical macOS/Windows session is required. Test datasets and failure fixtures are isolated in ignored `.work/`, not system temporary directories.

For isolated manual checks, `npm run dev -- --user-data-dir="/absolute/path"` or `npm start -- --user-data-dir="/absolute/path"` chooses a separate storage root. This is a launch option, never an operation exposed to renderer content.

Run desktop checks from an unlocked, interactive macOS session. Native focus gates
reader progress, so a locked session can fail reader checks even when DOM focus
appears active. Native full-screen transitions also require an interactive desktop.
Do not bypass the native focus guard to make those checks pass.

### Choosing tests without running everything

During implementation, run the affected tests plus typecheck and lint. Expand to
directly affected regressions when needed. Use the complete desktop suite at an
integration checkpoint or final validation, not after each edit.

```sh
npm test -- tests/updates.test.ts
npm run test:renderer -- tests/renderer/assessment-action.spec.ts
npm run test:desktop -- tests/desktop/updates.spec.ts
npm run test:smoke
```

`test:desktop` builds production assets before running the selection. After a
successful build, use `npm run test:desktop:run -- <files or --grep selector>` to
repeat tests without rebuilding unchanged assets. Rebuild after production source
changes; the browser suite uses Vite and does not require this build.

Install the browser once after `npm ci` with `npx playwright install chromium`.
`test:renderer` starts and stops its own isolated Vite server on loopback port 5186;
it refuses to reuse another worktree's server. Browser contexts and fixture records
are isolated per test, and two headless workers can run concurrently without
stealing OS focus. Desktop tests retain a single worker, fresh storage roots and
real native close guards.

Annual progress uses the approved Action cards direction from
`prototype/annual-overview-navigation-2026-11-30` at `50f32fc`, without shipping its
fictional records or runtime. Focused coverage:

```sh
npm run test:renderer -- tests/renderer/annual-workflow.spec.ts tests/renderer/navigation.spec.ts tests/renderer/assessment-action.spec.ts --workers=1
npm run test:desktop -- tests/desktop/completion.spec.ts --workers=1
```

Ticket 06 validation on 2026-12-01 did not run focus-dependent Electron cases:
the macOS console reported `CGSSessionScreenIsLocked=Yes`. The new whole-card
pointer and keyboard cases retain the real native-focus check and `closeDesktop`
teardown. Retry them serially on an unlocked desktop at the ticket 07 integration
checkpoint; renderer checks do not establish native-focus acceptance.

The test layers have different responsibilities:

- **Public operations / coordinator:** use real SQLite, files, PDFs and archives
  without opening windows. Put detailed validation, continuation-page layout,
  integrity/corruption combinations, scheduling and concurrency matrices here.
  Updater coordinator tests use controlled providers and fake time, including
  reopening real cache files; real upstream/native transport remains a desktop check.
- **Browser renderer:** exercise production React components and CSS with a typed,
  test-owned desktop bridge. Keep spacing, responsive navigation, pointer gestures
  and presentation transitions here. Unconfigured fixture operations fail explicitly.
  These checks do not prove disk persistence, preload/IPC, native focus or installation.
- **Desktop:** retain representative end-to-end UI journeys and actual native
  integration, including failed saves, guarded close/restart, real PDF loading,
  evidence, backup and restore. Seed unrelated prerequisites through existing public
  operations rather than replaying creation dialogs. Do not share a mutable app
  between tests or add production test-only shortcuts.
- **Packaged / installed:** `SWCC_PACKAGED_EXECUTABLE="/absolute/path/to/SWCC" npm run test:packaged`
  runs the six `@packaged` smoke cases used by
  release CI, without rebuilding the packaged executable. The five `@smoke` cases
  are the small source-build desktop check. Neither selection replaces the opt-in
  installed-upgrade acceptance described in [installed updates](installed-updates.md).

Keep detailed PDF assertions in `tests/forms-export.test.ts` and
`tests/portfolio-export.test.ts`; desktop exports still verify actual output,
latest-edit consumption, failure feedback and retry. The full real-reader
completion journey and backup/restore safety checks remain in the desktop suite.

Both Playwright configurations report slow files and retain failure traces.
Per-case durations and outcomes are written to `test-results/desktop-results.json`
and `test-results/renderer-results.json`; traces use separate `desktop/` and
`renderer/` subdirectories so one runner does not erase the other's diagnostics.
Inspect timing reports before adding sleeps, retries, broader selections or more
desktop workers. Preserve event/race checks; prefer explicit release signals or
fake time for logic tests over arbitrary delays.

Initial macOS arm64 measurements on December 1, 2026: 23 updater coordinator checks
took about 0.3 seconds, and 14 browser checks took 10.6 seconds. Three serial
repetitions of the five desktop smoke cases passed in 32.9 seconds total (about
11 seconds per selection, excluding the build). These are observations, not hard
timeouts or installed-platform acceptance.

## Window chrome

The learning-map workspace now uses the approved sidebar-led integrated header. Its 96px
sidebar and existing canvas colors continue to the window edge. macOS retains native
traffic lights at 12px top/left, with the sidebar icon at 48px. Windows uses custom
caption controls with the approved 6px rounding and 4px inset.

The [desktop window shell](../src/renderer/desktop-window.tsx) keeps caption controls
separate from portfolio operations. The [window bridge contract](../src/shared/window-chrome.ts)
is exposed through the sandboxed preload. Custom close requests use the same native
close path and renderer draft-flush acknowledgement as the OS close button; they must
not destroy the window or bypass pending saves.

The integrated header stays visible while scrolling, including above compact navigation
on narrow windows. Header text, including the year label and save status, and empty
header areas are draggable; the year dropdown and other interactive controls,
including caption buttons, are explicitly non-draggable.
The sidebar leaf icon is also draggable; sidebar navigation buttons remain interactive.

The primary-source prototype is archived on `prototype/seamless-topbar-956abf98`,
commit `0d9a5ee`; only the approved production design remains on this branch. Exact
Windows appearance was preferred over native caption-button styling. Windows-specific
Snap Layouts hover behavior remains an installed-Windows acceptance check, not a
guarantee established by macOS tests.

## Application icon

SWCC ships the sidebar's Lucide Sprout, white on `#526332`; the sidebar and document
icons are unchanged. Committed assets in [build/icons](../build/icons/) include
native ICNS (16–1024px), ICO (16–256px, including common Windows scaling sizes),
SVG sources and 1024px previews. macOS uses an inset rounded tile; Windows uses a
larger rounded tile. Both retain the same centered artwork and stroke proportions.

Run `npm run icons` on macOS after restoring the locked dependencies to regenerate
all assets from the actual `lucide-react` Sprout component. The generator uses
Electron's canvas renderer and Apple's built-in `iconutil` for ICNS encoding;
no third-party conversion service or added dependency is needed. Native ICNS
conversion keeps the small 16px/32px representations in Apple's ARGB format,
not PNG data in incompatible `icp4`/`icp5` chunks.
Review both previews and small native representations before committing regenerated
assets. The bundled Lucide license is retained with the assets and distributed in
the application's `licenses/lucide-icons.txt` resource.

The macOS bundle icon is included in DMG and ZIP builds. Windows embeds its ICO
in the executable/NSIS installer and bundles it for the running window. Packaged
Windows windows use the existing installer AUMID `org.swcc.desktop`. NSIS retains
its existing `KeepShortcuts` upgrade behavior; a small include sends targeted
`SHCNE_UPDATEITEM` notifications for the replaced executable and existing default
Start-menu/desktop links without editing their icon choices or taskbar pins.
No application ID, installer scope, data path, signing policy or update-consent
rule changes. The development Electron host is not rebranded.

Release smoke checks resolve the packaged icon through the OS icon service and
attach an image, including small-size color/legibility guards. These are supplemental
checks, **not proof that existing cached launchers refresh**. macOS 26 adds its own
lighting to legacy icons. Native observations use `NSWorkspace` on macOS and
Windows shell extraction through .NET `Icon.ExtractAssociatedIcon`, matching the
installed Windows inspection script. Electron 38's `getFileIcon` crashed on the
development macOS host and returned a generic executable icon on Windows CI even
when independent native extraction verified the embedded sprout. Smoke traces
include the actual small-size PNGs and color measurements; Windows failure
diagnostics also retain the packaged executable.

See [installed icon acceptance](installed-updates.md#application-icon-upgrade-acceptance)
for the production-target matrix, custom-shortcut case and outstanding acceptance.

## Publishing releases

Commit and push `.github/workflows/release.yml` and the packaging changes to `main` first. GitHub Actions must be enabled in the repository's **Settings → Actions → General**. Only the release job uses GitHub's automatic token with `contents: write`; no personal access token is needed by the workflow.

Before building releases, configure these **SWCC repository secrets** at **Settings → Secrets and variables → Actions → New repository secret**, using the same names as POTool. GitHub cannot reveal or copy another repository's secret values; reuse the original certificate/password from your secure storage or export it again.

| Secret | Value |
| --- | --- |
| `CSC_LINK` | Base64-encoded `.p12` export of your **Developer ID Application** certificate, including its private key |
| `CSC_KEY_PASSWORD` | Password protecting that `.p12` export |
| `APPLE_ID` | Apple Account login used for the developer membership |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password generated at [account.apple.com](https://account.apple.com), not your normal account password |
| `APPLE_TEAM_ID` | Team ID shown in your [Apple Developer account](https://developer.apple.com/account/) membership details |

The Developer ID Application certificate can sign both apps; SWCC keeps its own stable app ID. In Keychain Access, find the certificate under **My Certificates**, expand it to check that its private key is present, then export it as a password-protected `.p12`. Encode the export with `base64 -i "/absolute/path/certificate.p12"` and paste its output into `CSC_LINK`. Do not commit the certificate, passwords or base64 data, or paste them into issues/chat. Use a separate app-specific password labeled SWCC so it can be revoked independently of POTool.

For a build without publishing, open **Actions → Release → Run workflow** on `main`. The workflow checks types, lint and real-SQLite operations, then builds Windows x64, Intel Mac and Apple Silicon Mac on their native runners with publication disabled. Missing macOS credentials fail the build instead of silently producing unsigned downloads. macOS builds use hardened runtime, a Developer ID signature and Apple notarization; signature, stapled ticket and Gatekeeper assessments must pass. Each packaged executable must also pass offline creation/restart, PDF review, forms export and full-backup smoke tests. The assembly job combines the two builder-generated macOS manifests, verifies updater payload names, versions, sizes and hashes against local artifacts, and generates `SHA256SUMS.txt` for the three manual installers. Download the assembled `release-assets` artifact to inspect the complete draft payload; it expires after 14 days. Failure traces appear in `diagnostics-*` artifacts. A workflow-dispatch build does not create or publish a GitHub release.

Architecture-specific electron-builder macOS metadata may list the matching manual DMG alongside its updater ZIP. The release validator verifies both entries when present, rejects unrelated or duplicate assets, and keeps the assembled updater feed ZIP-only.

Update the package versions with `npm version patch --no-git-tag-version` (or `minor` / `major`), and complete the release notes checklist below. Commit and push both `package.json` and `package-lock.json` together with the version-specific highlights before tagging. For example, once 1.0.0 is ready on `main`:

```sh
git switch main
git pull --ff-only
git tag -a v1.0.0 -m "SWCC 1.0.0"
git push origin v1.0.0
```

Always create the matching `v<version>` tag. The workflow rejects mismatched versions/tags. Tags containing a prerelease version, such as `v1.0.0-beta.1`, create prerelease drafts.

### Release notes checklist

Before tagging each version:

1. Add `docs/releases/<version>.md`, starting with `## What's new` and a short bulleted list of user-facing improvements. Explain benefits in plain language rather than copying commit subjects. Include any version-specific migration instructions or known limitations after the highlights; see the [1.0.0 highlights](releases/1.0.0.md) for an example. Release notes are not a declaration that installed acceptance is complete.
2. Preview the complete standard notes from the repository root:

   ```sh
   node scripts/release-notes.mjs
   # Preview a planned version before changing package.json:
   node scripts/release-notes.mjs --version 1.0.0
   ```

3. Review the highlights, supported systems, signing information, upgrade caveats, and the directly affected [installed acceptance](installed-updates.md) before publishing. Keep the shared download/install guidance in [the release-notes generator](../scripts/release-notes.mjs); do not copy it into every version's highlights.

Tag builds fail in verification if that version's highlights are missing or empty. Build-only workflow dispatches do not require a release-notes file. The generator uses the package's product name, GitHub publishing destination, and version to produce three direct installer links, separate numbered Mac/Windows instructions, backup/update guidance, and a collapsed explanation of the other assets. Preview links for an unreleased version will not work until its release is published.

A successful tag build creates a **draft**, not an immediately public release, with the three manual installers, updater ZIPs and metadata, applicable blockmaps, `SHA256SUMS.txt`, and the standard notes. GitHub's generated technical change notes are appended after the user-facing guide. Open **Releases**, review the complete draft (including the download links) and publish it deliberately. Only a published stable release is eligible for in-app updates; drafts and prereleases remain unavailable to stable clients. Previously published release descriptions are not changed automatically.

| Download | Target |
| --- | --- |
| `SWCC-<version>-win-x64.exe` | Windows 11, x64, per-user NSIS installer |
| `SWCC-<version>-mac-arm64.dmg` | Apple Silicon Mac, macOS 14+ |
| `SWCC-<version>-mac-x64.dmg` | Intel Mac, macOS 14+ |
| `SWCC-<version>-mac-arm64.zip` | Apple Silicon in-app updater payload |
| `SWCC-<version>-mac-x64.zip` | Intel in-app updater payload |
| `latest.yml`, `latest-mac.yml` | Required update feeds with versions, payload names, SHA-512 hashes and sizes |
| `*.zip.blockmap`, `*.exe.blockmap` | Differential-download data to reduce update bandwidth; preserve for current and older supported releases. Updaters fall back to full downloads if unavailable |
| `*.dmg.blockmap` | Generated by the Mac builder, but unused by the assembled ZIP-only update feed; currently uploaded with the other builder outputs |
| `SHA256SUMS.txt` | Optional integrity checks for the three manual installers, not needed to install or run the updater |
| Source code (zip / tar.gz) | GitHub-generated source archives, not installers; not uploaded by the release workflow |

The three installers are the only user-facing downloads. The two Mac ZIPs and two feeds are required for the existing in-app updater. ZIP/EXE blockmaps are useful optimizations rather than full-update prerequisites; DMG blockmaps could be omitted from future releases without changing the current updater feed. No asset filtering is changed by the notes format: the direct installer links avoid making users choose from the full asset list.

The first updater-enabled release must be installed manually because earlier SWCC installations do not contain updater code. Download the matching DMG or Windows installer from the release and install it once; later published stable releases can be acquired by the app. If an in-app update cannot replace an installation because it is on a read-only volume or lacks write permission, use the matching manual installer from that release and install it in a writable location. Do not bypass OS permissions or protections. `SHA256SUMS.txt` covers the three manual installers; updater manifests carry their own per-payload SHA-512 hashes and sizes.

If a job fails, fix the reported cause and rerun it, or release a new version for code changes. An existing release is never overwritten: if creation failed after leaving an incomplete draft, delete only that draft before rerunning the release job. Keep published tags immutable. Checksum verification uses `shasum -a 256 <download>` on macOS or `Get-FileHash <download> -Algorithm SHA256` in Windows PowerShell and the corresponding value in `SHA256SUMS.txt`.

macOS release apps are **Developer ID signed and Apple-notarized**, not Mac App Store submissions. The entitlement file grants Electron JIT support without the legacy unsigned-executable-memory permission. The Apple Developer account does not sign Windows applications: Windows downloads remain **unsigned** and may show SmartScreen warnings or managed-policy blocks. Windows publisher signing requires a separate trusted code-signing certificate or signing service.

Automatic checks and downloads default on after usable startup and repeat every six hours while SWCC remains open. Users can switch to manual-only mode in **Settings → Updates**; **Check for updates** then checks without downloading, and **Download update** remains a separate explicit action. The installation-wide preference is stored in `<storage root>/updates/preferences.json`, outside the dataset and full-backup/restore payload. Disabling automatic updates cancels an active download but retains a verified ready update. A quiet, non-modal notice and Settings badge surface verified updates; dismissals are remembered per version in `<storage root>/updates/notice-dismissals.json`, outside backup contents. The notice's **Restart to update** action uses the same guarded path and never installs without explicit consent.

Only a completed, published stable release supplies the generated manifests and all payloads the updater references; drafts and prereleases are not offered to stable clients. The first updater-enabled release must be installed manually because earlier SWCC installations do not contain updater code. If an in-app update cannot replace an installation because it is on a read-only volume or lacks write permission, use the matching manual installer and install it in a writable location. Keep `org.swcc.desktop` and the `SWCC` storage directory unchanged, and create a full-app backup before upgrading.

The main-process updater coordinator uses electron-updater's download/integrity checks and verifies the returned artifact against its SHA-512 metadata before recording readiness. Its receipt lives in `<storage root>/updates/ready.json`, outside `dataset/` and full-backup/restore contents; payloads remain in the upstream updater cache. Reopening validates the receipt's version, platform, architecture, file size, and checksum offline, without repeating download traffic or staging native installation. Invalid or missing cache data requires an explicit new check/download. Checksums do not authenticate the unsigned Windows publisher or an unsigned release manifest. Install-on-quit is disabled before checking or downloading; on macOS this prevents upstream Squirrel fetching/staging until explicit installation consent.

Discovery validates the actual supported payload before offering it or starting an automatic download. macOS uses upstream 6.8.12's architecture filter and file selector: Intel excludes ARM64-only metadata, while Apple Silicon (including Rosetta) prefers ARM64 and permits an x64-only fallback. The same selected metadata binds download/cache verification. Windows accepts only the existing `SWCC-<version>-win-x64.exe` full NSIS release contract, not web installers or other architectures. Missing/invalid integrity metadata is a check error, not an offered download.

**Restart to update** is the only application-controlled installer handoff. It uses the existing renderer draft/review flush and main close guards, drains the application's tracked mutations, and refuses active backup, Forms PDF/portfolio export, or restore work. Open dialogs are left intact; the user must finish or deliberately dismiss them. Failed saves retain input and block installation. Resolving a blocker never queues installation: request restart again. During a successful handoff, edits/new operations remain disabled.

Windows handoff deliberately does **not** call `NsisUpdater.quitAndInstall`: upstream 6.8.12 has no public no-elevation option and retries executable-launch `EACCES`/`UNKNOWN` failures with `elevate.exe`, even without administrator-required metadata. SWCC retains upstream downloads, cache/integrity and configured publisher verification, revalidates the receipt/bytes, rejects administrator-required metadata, then directly launches only the verified existing per-user NSIS executable, non-silently, with `--updated --force-run /currentuser` and no shell. This is a thin handoff deviation, not a new installer or vendor patch. A rejected launch leaves SWCC open with manual guidance and requires fresh consent. Quit approval and the upstream-compatible quit notification occur only after the OS accepts the launch. Installed NSIS completion/relaunch and Windows policy behavior still require real Windows acceptance; a successful process launch alone does not prove installation.

The version-2 readiness receipt also retains the original release metadata, bound to the verified payload's version, size, and checksum. Reopening verifies the receipt and bytes, then prepares the real updater through its supported custom-provider seam and public check/download APIs **without release traffic**. This temporary provider supplies only the saved metadata and a local artifact URI; a missing upstream cache cannot silently fetch new bytes. Normal discovery/download remains on the fixed public GitHub source. Readiness is shown only after the upstream cache is successfully prepared. Metadata-less legacy receipts and invalid/unpreparable cache state require an explicit new check/download, not a success-shaped ready state.

On macOS, preparation sets up upstream's authenticated loopback artifact feed but leaves native staging disabled; only **Restart to update** starts native fetching and installation. The real-upstream desktop regression recreates the app/provider, blocks release transport, and verifies the native adapter receives the existing cached payload through that loopback feed after consent. Reopened, verified/prepared readiness therefore does not require another GitHub metadata request or release download.

Installed copies are checked for writable application/parent locations before handoff. Pre-handoff checks, executable-launch denials and reported native staging errors keep SWCC usable and offer the matching version/platform/architecture installer on the public release source. A read-only disk-image copy should be closed and installed in a writable application location; managed installations require administrator assistance, not a permission bypass. These checks and controlled native staging tests are not installed acceptance: ticket 08 must verify real upgrades and permission behavior on Windows x64 and both supported macOS architectures. No update-triggered backup, restore, schema change, or rollback is introduced.

The release-contract validator and packaged smoke tests verify metadata and app packaging, not installed version-to-version upgrades. Real installed acceptance on Windows x64, macOS x64, and macOS arm64 remains deferred to ticket 08; do not report those upgrades as passed until tested on the supported systems.

See [isolated installed-update acceptance](installed-updates.md) for the bounded, opt-in owned macOS installation harness, signing prerequisites, cleanup, and outstanding acceptance. The locally signed, unnotarized ARM64 installed scenario has passed on the unlocked host; x64/Rosetta, native Intel, Windows, official previous-release and production signed/notarized acceptance remain outstanding.

## Storage and upgrades

### 0.4.1 application-icon rollout

Version 0.4.1 introduces the sidebar sprout as the native macOS and Windows
application icon. The maintainer requested this minor release for the existing
beta-tester rollout. Application identity, installation scope and stored data are
unchanged; published 0.3.0 clients can acquire this version through the updater.

Production installed-upgrade and existing/customized-launcher acceptance remains
pending; see [application-icon acceptance](installed-updates.md#application-icon-upgrade-acceptance)
for the target matrix, development evidence and known baseline reader-layout
failure. Successful release builds do not close these acceptance gaps. Create a
full backup before upgrading.

The 0.4.0 tag build was not published: native icon smoke checks found corrupt
small macOS representations and an Electron Windows lookup returning a generic
icon despite correct executable resources. Version 0.4.1 corrects the ICNS
encoding with Apple's native converter and uses independent Windows shell
extraction. The small-icon regression reproduces the original macOS failure
before the correction; color/legibility thresholds remain unchanged. The
failed 0.4.0 tag is retained unchanged.

Corrected non-publishing workflow `46322012703` passed Windows x64, Intel macOS
and Apple Silicon packaging, all six packaged smoke tests per target (including
both small icon sizes), macOS Developer ID signature/notarization checks and
release asset assembly. Local focused tests, updater desktop regressions,
typecheck, lint and build also passed. This verifies the release-build correction,
not the outstanding installed-upgrade or existing-launcher acceptance.

### 0.3.0 beta-tester rollout

Version 0.3.0 introduces automatic updates, Settings and the updated desktop top bar. The maintainer approved publishing this beta-tester rollout before all installed acceptance targets are available. Release builds and the isolated locally signed ARM64 update passed; remaining native Intel/Windows, production installed-upgrade and guard/restore acceptance stays open in ticket 08.

Version preparation passed 15 focused unit/release tests, all 51 updater desktop tests, typecheck, lint and build. Release fixtures now follow the package version, and controlled updater candidates remain newer than the running app across future version bumps.

Existing 0.2.0 installations have no updater and require one manual installation of 0.3.0. Later published stable versions can be acquired in-app. Create a full backup before upgrading, retain the manual installers, and report beta issues rather than treating successful packaging as completed installed acceptance.

Normal storage is **always** `<Electron appData>/SWCC`, independent of npm package names, app version, architecture, or executable location:

- macOS: `~/Library/Application Support/SWCC`
- Windows: `%APPDATA%\SWCC`

Keep the `SWCC` directory name and `org.swcc.desktop` application identity stable across replacement installers.

```text
SWCC/
  dataset/                  # replaceable dataset, all years
    database.sqlite         # WAL + FULL synchronous writes
    database.sqlite-wal     # may exist while running
    database.sqlite-shm
    evidence/               # managed evidence copies, organized by year
  runtime/                  # regenerable Chromium cache/session/logs
  restore-staging/          # operation-owned, validated backup inspection
  restore-recovery/         # operation-scoped protective full backups
    restore-<id>/
      protective.swcc-backup.zip # retained prior dataset, not encrypted
      prior-manifest.json
      incoming-manifest.json
      prior/                # retained until replacement is fully verified
      protective-dataset/   # verified fallback during recovery
  recovery.json            # durable journal, processed before ordinary DB open
```

The storage location is visible in the app. A persisted, non-blocking acknowledgement explains OS-user-local storage and explicit backups. There is no account or network storage. One active instance per storage root protects the normal OS-user dataset.

Open **Backup and restore → Create full backup**, then choose a location outside SWCC storage, preferably on another device or external drive. Keep the complete `.swcc-backup.zip` file safe: it contains all years and original evidence and is **not encrypted**. There is no automatic cloud sync. The quiet status shows the last successful full backup and subsequent recorded data changes.

The separate **Restore all years → Preview full backup** action opens an OS archive chooser, validates the archive, and compares its creation date, years and record/file counts with the current dataset. **Cancel, keep current data** leaves live data untouched. **Replace all years** explicitly confirms replacement, never merging. SWCC first creates and independently validates a protective full backup of current data, then closes SQLite, moves whole directories and fully validates the opened replacement. Failure recovers prior usable records and explains the exact error. Startup processes an interrupted recovery journal before opening ordinary records. Keep the protective archive path reported in the outcome; it remains under local storage and is not a substitute for an external backup. Annual forms and portfolio exports are not restorable full-app backups. Never manually copy only an open SQLite database file.

Startup refuses corrupt, empty, missing-from-an-existing-dataset, future-schema, or relationship-invalid databases. Migration/read/write/IPC errors are surfaced; SWCC never resets records as a recovery shortcut.

## Extension pointers and contracts

| Module / seam | Current responsibility |
| --- | --- |
| `src/shared/application.ts` | Typed operations/results, assessment/goal/activity/evidence records, annual standard choices, date-only validation, fixed source identity |
| `src/shared/assessment.ts` | Step 2 readiness rules and missing-item descriptions |
| `src/shared/plan.ts` | Single Step 3 readiness implementation, completion-date and HTTP/HTTPS evidence-link validation |
| `src/shared/workflow.ts` | Automatic content-based step feedback and annual package status |
| `src/main/data/application.ts` | Public SQLite operations used by IPC and integration tests |
| `src/main/data/activities.ts` | Activity persistence, stable A references, same-year unique links, Step 3 revisions |
| `src/main/data/evidence.ts` | Main-owned file chooser/open actions, managed copies, stable E references, SHA-256 integrity and repair |
| `src/main/data/backup.ts` | Full-dataset SQLite backup, confined evidence inventory, main-owned save dialog, complete-file publication and successful status |
| `src/main/archive.ts` | Maintained `yazl` streaming ZIP writer; hashes the exact archived bytes, propagates read/write failures and cancellation |
| `src/main/export/destination.ts` | Shared forms/portfolio/backup destination confinement, protecting app storage and rejecting symbolic-linked output |
| `src/shared/backup.ts` | Versioned full-backup manifest, typed outcome and honest operation progress |
| `src/shared/restore.ts`, `src/main/data/restore.ts` | Typed inspection/preview, maintained `yauzl` ZIP reader, bounded confined extraction and strict read-only dataset validation |
| `src/main/data/restore-recovery.ts` | Verified protective full backup, durable scoped journal, whole-directory replacement and restart-safe recovery before database opening |
| `src/main/data/migrations.ts` | Ordered transactional migrations; SQLite `user_version` is schema version |
| `src/main/data/storage.ts` | Stable dataset/evidence/runtime/staging/journal paths |
| `src/main/index.ts`, `preload.cts` | Single instance, restricted typed IPC, isolated/sandboxed renderer, navigation/new-window constraints, protected close |
| `src/renderer/draft-session.ts` | Retained draft, goal and activity edits/creation, serialized autosave, shared flush/failure contract |
| `src/renderer/operation-progress.tsx` | Shared progress monitoring with explicit failed IPC feedback and retry without restarting the operation |
| `src/renderer/assessment-screen.tsx` | C-style assessment writing, annual standards, shared goal editors and Step 2 readiness |
| `src/renderer/plan-screen.tsx` | C goal-connection strip, activity index, one selected shared editor and Step 3 readiness |
| `src/renderer/EvidencePreview.tsx`, `pdfjs-worker.ts` | Local PDF.js previews and safe raster-image previews from verified bytes |
| `src/shared/review.ts` | Fixed physical-page mappings and shared Step 1 readiness/missing items |
| `src/main/data/review.ts` | Durable per-year review operations and the fixed resources browser action |
| `src/renderer/Review.tsx`, `PdfReader.tsx`, `review-session.ts` | C checklist, real local PDF.js worker/viewport tracking, serialized review writes and flush |
| `src/renderer/App.tsx` | C shell, years, navigation, local storage acknowledgement, honest later-feature destinations |
| `src/renderer/annual-workflow.tsx` | C's adjacent annual checklist, declaration entry/warnings and explicit forms draft export |
| `src/shared/forms.ts`, `src/main/export/forms.ts` | Draft-export warnings, measured source-template projection, local font appearances, flattening and complete PDF publication |
| `src/shared/portfolio.ts`, `src/main/export/portfolio.ts`, `src/renderer/portfolio-dialog.tsx` | Distinct annual portfolio ZIP, original evidence inventory/hashes, portable names, draft warnings and cancellable progress |
| `src/renderer/backup-screen.tsx` | C's full-backup action, quiet status, inspection/cancel, explicit whole-dataset confirmation and replacement/recovery progress |

Export/backup implementations belong in **main-process modules**, not renderer/file-system bridges. The dashboard has separate **Export Forms PDF** and **Export Complete Portfolio ZIP** actions, invoking narrowly typed `exportForms` and `exportPortfolio` operations. Record deletion, managed evidence and repair, readiness, manual completion, external declaration recording, full-app backup and recoverable replacement are implemented. Ready never means manually Completed.

Public operations return `Result<T>`, not success-shaped failures. `createYear` returns a stable package and persists selection. A duplicate returns `DUPLICATE_YEAR` with `existingPackageId` for actionable opening. `openYear` persists selection without advancing content/data revisions. `saveDraft` accepts a **complete `Draft`** plus package ID and expected content revision; unknown draft fields, malformed dates, and stale revisions are rejected without overwriting the saved record.

Dates are `YYYY-MM-DD` strings, never converted through local instants. Blank dates remain saveable drafts; nonblank malformed dates fail. Assessment and plan dates initialize separately to today's local date. Out-of-year dates warn but persist. Operational timestamps are UTC ISO instants.

Meaningful draft changes advance package `contentRevision` and app `dataRevision` once, with independent `assessmentRevision` / `planRevision`. No-op saves and year navigation do not advance them. Completion commands compare their relevant revisions; adding goals affects both assessment and plan revisions. Add fields/tables through a new migration, never edit the shipped migration in place.

The integrated schema is version 7: foundation (1), annual standards (2), goals (3), review (4), activities and unique same-package links (5), managed evidence metadata (6), and manual completions/declaration fields (7). Existing datasets upgrade transactionally without changing their records or revisions or inferring completion from readiness. The parallel ticket 06 review-only version-2 layout is explicitly recognized and gains the missing standards/goals/activity/evidence/completion tables while preserving review visits, position, launch timestamps and revisions. Ambiguous version-2 layouts fail rather than silently losing progress or inventing a replacement dataset.

Each package owns `reference_counters` for `G`, `A`, and `E`, initialized at 1. Allocate and advance the counter **in the same immediate transaction** as insertion. Never derive references from record counts or decrement/recycle them after deletion. Keep record foreign keys and same-package relationship ownership enforced. No premature reference-allocation operation is exposed.

### Flush / failure / close contract

`DraftSession.edit()` retains text immediately. Autosave debounces 400 ms and serializes writes. Keystrokes during a save remain visible; returned revisions advance underneath them, and the newest draft is saved next.

**Every renderer action that consumes or leaves edited records must first flush both `DraftSession` and `ReviewSession`**: navigation/activity selection, goal/activity/evidence operations, completion, declaration entry, exports, and full backup. The shell supplies the same both-session flush to assessment and plan consumers. Resolution means all edits present during the flush have committed. Rejection means pending changes remain visible, status is **Not saved**, and the consuming action must not continue. Never swallow a rejected flush and report Saved/success. Retrying saves the retained changes; revision conflicts must not silently overwrite newer saved data.

Evidence import/replacement leaves text editing enabled while the OS chooser and managed copy run. `DraftSession.withSavedRecord()` serializes that operation with autosave and navigation. The returned saved package is adopted only for the same package ID, beneath retained draft/goal/activity edits; those edits then save against the returned revision. Invalid or failed edits remain visible and retryable rather than being discarded by reopening the package.

Normal window close, app Quit, Windows session-end query, and macOS shutdown notification request that same renderer flush. Main permits termination only after a successful renderer acknowledgement. Failed flush keeps the window open with actionable status and Retry save. A retry after a failed close saves without silently closing; the worker can then close deliberately.

OS Force Quit, power loss, renderer process failure, or an OS overriding a shutdown delay cannot be guaranteed to flush in-memory edits. Do not imply otherwise. Saved SQLite records remain durable; preserve/copy visible unsaved text before forced recovery.

## Full-app backup contract

`createFullBackup()` is the same narrowly typed operation used by preload, renderer and real-SQLite integration tests. Only main chooses a path via the OS save dialog; renderer content cannot supply filesystem paths. The renderer flushes **both** editing sessions before invoking it. `getBackupProgress()` reports choosing/waiting/snapshot/archiving/publishing phases and actual file/byte progress; `cancelFullBackup()` cancels collection, but not an already-started publication. Cancellation of an OS dialog uses its ordinary Cancel action.

Main reserves the backup operation immediately, rejects new mutations and forms exports with actionable `BUSY` results, and drains already-admitted asynchronous imports/browser-state writes and forms exports before collecting the snapshot. The gate covers record/review/completion/declaration writes, selection, acknowledgement and all evidence imports/replacements/removals/deletions. Reads remain available. Protected close waits for an in-flight forms export and refuses termination during backup; after backup cancellation/completion the worker closes deliberately rather than triggering an unexpected deferred quit.

The archive uses this portable contract:

```text
SWCC-<UTC-timestamp-without-colons>.swcc-backup.zip
  manifest.json
  database.sqlite
  evidence/<year>/E<reference>-<unique-id>.<type>
```

`manifest.json` has `kind: "full-backup"` (never `"portfolio"`), `archiveVersion: 1`, the snapshot's schema version, `appId: "org.swcc.desktop"`, `sourceSetId`, UTC `createdAt`, snapshot `dataRevision`, and `files` entries with portable `path`, `byteCount` and lowercase SHA-256. The inventory covers the database and every referenced evidence file; the manifest does not inventory itself. Original filenames, relationships, stable reference counters, all years/drafts/standards/review state/manual completions/declarations and relevant app metadata are preserved in the database. Bundled read-only source PDFs and regenerable caches are excluded.

SQLite's **backup API**, not a live-file copy, creates the standalone database including WAL-resident records. Snapshot integrity/relationships/source identities are checked. Inventory comes from that snapshot, and original evidence is streamed unchanged while checking saved byte counts/hashes. Missing, changed, unreadable, symbolic-link or unsafe-path evidence fails visibly, with no silent omission.

The ZIP is streamed into a private partial file beside the destination, flushed to disk, then published by a same-directory rename only after the whole archive succeeds. Failed/cancelled output is removed and an existing archive remains untouched until complete publication. Only publication followed by a successful metadata write advances `lastBackupAt` / `lastBackupRevision`; that update does **not** advance `dataRevision`. Subsequent user-data changes do. The snapshot contains metadata as it existed before this publication. No schema migration was needed: backup metadata already exists in the shipped foundation schema.

Focused tests use the public operation with real multi-year SQLite/WAL records, managed bytes, independent ZIP inspection and reopening the archived database through normal operations. Controlled substitutes are limited to actual OS dialogs, time and failing/paused filesystem output. Real Electron renderer checks exercise keyboard backup, both-session flush protection, busy/close/cancel behavior, status across restart and narrow-window reflow.

## Validated restore preview contract

`inspectFullBackup()`, `getRestoreProgress()` and `cancelRestorePreview()` are the same narrow typed operations used by the production renderer/preload and integration tests. Only main chooses an archive path. The renderer flushes both editing sessions before inspection; a failed flush retains edits and blocks inspection. Preview cancellation does not flush or discard edits. Inspection reserves the operation, exposes choosing/reading/extracting/validating progress and rejects new conflicting mutations; live reads remain available.

Detection uses ZIP contents and the manifest, never the filename extension. This build accepts archive version 1 and schemas 7 through 12, with exact application/source-set identity and strict manifest fields. Other schemas require a compatible build, not a repaired substitute. The database is first opened read-only in private `restore-staging/inspection-<id>/`, outside `dataset/`. Its version-specific schema, SQLite integrity, foreign keys, stored types, unique ownership, dates/statuses, completion/declaration/backup revisions and stable reference counters must be valid. Every managed evidence record must match exactly one inventoried, streamed, hash-verified file. A validated schema-7 snapshot receives the same transactional evidence-name migration as local upgrade; schema-7 through schema-9 snapshots receive the expanded review-zoom minimum, schema-7 through schema-10 receive automatic/manual sizing, and schema-7 through schema-11 receive whole-percentage manual zoom, only in staging. Its new schema/revision and database size/hash are captured and revalidated before preview; confirmation and recovery verify those upgraded bytes. The original archive is unchanged. Schema-8 and newer snapshots must already contain safe, year-unique assigned names.

Absolute/parent-traversal/backslash paths, duplicate entries/properties, symlinks/special files, encrypted ZIPs and missing/undeclared files fail visibly. Actual inflated evidence bytes are stopped at 52,428,800 bytes (50 MiB), regardless of declared sizes. Defensive inspection ceilings are 4 MiB for the manifest, 512 MiB for the standalone database and 50,000 inventoried files. The full-backup writer uses those same shared limits, checks the actual serialized inventory before archiving and again before publication, and refuses unsupported output without replacing an existing backup or recording success. Larger datasets require a compatible backup/inspection implementation; their records and evidence remain editable. These are archive compatibility bounds, not a yearly evidence quota.

Inspection never modifies live records, evidence or successful-backup metadata. Failure/cancellation removes only the operation-owned staging directory, leaving other staging artifacts alone. Cleanup errors remain failures with a retry action rather than claiming cancellation succeeded. Normal close cancels an open preview after the shared successful flush; close during inspection is blocked until it finishes or is cancelled. Use the native dialog’s Cancel action while choosing. Forced termination may leave its private staging artifacts, but cannot replace the live dataset.

The C comparison is a **preview**, not completed restoration. Only **Replace all years** explicitly confirms that preview.

## Recoverable whole-dataset replacement

`replaceFullDataset({ previewId, confirmed: true })` is the same narrow typed operation used by preload, renderer and real-SQLite checks. It accepts no archive or filesystem path. Only the successfully validated current preview can be confirmed. Both editing sessions flush again before confirmation; failed saves retain visible edits and block replacement. Main immediately reserves replacement, drains admitted asynchronous mutations/exports and refuses a stale preview if those writes changed current data. Conflicting writes, deletion, exports, backups, new inspection and normal close remain blocked through verification or recovery. Cancellation is available before confirmation, not during moves.

The protective archive uses the actual full-backup writer and SQLite backup API, then the actual strict archive inspector verifies its ZIP, standalone database and original evidence. Its private location is outside `dataset/`. A failed protective backup or changed staged bytes aborts before moving live data. The safety copy does not advance successful external-backup metadata or data revisions.

Extracted files, directories and journal writes are flushed before moves. A durable, versioned `recovery.json` names only confined operation-owned copies outside the replaceable directory. Invalid or symbolic-link journals, including dangling links, refuse ordinary dataset initialization. SQLite is closed before the entire current `dataset/` becomes `prior/` and the validated staging directory becomes `dataset/`. Main reopens normal records and runs the shared full schema/database/source-set, ownership/reference/revision/date/completion and actual evidence size/hash validation. All records, IDs, counters (including deleted-reference gaps), original filenames, date-only strings, relevant/manual completions, declarations and snapshot metadata are preserved.

Until full validation is durably recorded, failure or restart restores the prior directory, or its independently verified protective snapshot if that directory is unusable. Recovery itself is journaled and retryable across another interruption. If recovery cannot complete, SWCC refuses ordinary database initialization, preserves the journal/copies and explicitly reports records unavailable—not an empty success. A durably verified replacement is revalidated on restart before finishing the commit. Only after the outcome is durable are redundant operation-owned directories removed; cleanup failures identify retained copies without undoing verified usable records. The protective ZIP remains.

Success refreshes the selected year, editing/review sessions, evidence and workflow views. Backup status reflects the **restored snapshot's recorded metadata**, not a fictitious new backup of incoming data. Create a new full backup outside this device after restoring. Force quit cannot flush unsaved renderer text; recovery tests verify already saved data, not preservation of uncommitted in-memory edits.

`tests/restore.test.ts` uses actual public operations, multi-year SQLite/WAL, original evidence and independently read protective ZIPs. `tests/restore-process.mjs` runs those production operations in fresh Electron-Node processes; SIGKILL at journal/move/reopen/validation boundaries and during recovery is followed by actual restarted-process readback. `tests/desktop/restore.spec.ts` uses real offline Electron main/preload/renderer actions for confirmation, cancellation, protective-write progress/failure, busy/close protection, both-session failed flushes, retry and startup recovery. Pauses/errors are injected only at internal transaction or filesystem/OS boundaries, never through a competing renderer interface.

Ticket 13 development verification, October 31, 2026, available macOS / arm64 host: merged the latest integration including complete portfolio ticket 10 (`3a9a96f`), preserving both typed operations and archive/restore gates. **176 public-operation tests**, typecheck, lint and production-asset build passed. **33 targeted real offline Electron checks** passed across restore, backup, forms, portfolio, drafts and completion, including **11 restore renderer checks**. Restarts use actual killed/new processes, not in-process exception recovery alone. Fresh/populated replacement readback preserves all records, original evidence, G/A/E counter gaps, dates, review/manual completion revisions and declarations; protective archives are independently inspected. No dependency manifests changed. No installers, installed-target or Windows/Intel/cross-platform-transfer checks were run; deployment remains deferred. The existing Vite large-chunk advisory remains.

The final journal-link safety fix (`5f5f918`) was reverified with all **176 operations**, typecheck, lint, build and a complete passing **33-check desktop run**. One earlier run recorded a roughly six-minute filesystem-backed stall and two timeout failures; those exact cases passed three isolated repeats and the subsequent full operation run. An existing busy-write desktop check once observed an extra trailing space; it likewise passed three isolated repeats and the complete final desktop run. No assertions, timeouts or unrelated production behavior were relaxed. The stall's underlying host/I/O cause was not established; no reproducible functional failure remains.

## Shared and supplementary activities

The dashboard leads with **Record an activity**, shows goals beside activities, and displays each activity once with all linked G references. Development plan uses a goal-connection strip, an activity index (including supplementary work), and one selected record editor. A references in either goal's row open the same record. Selecting another activity flushes edits first; failed edits remain visible.

`createActivity` and `updateActivity` accept an expected package content revision. Titles are required; evidence notes and application-to-practice reflection can be incomplete drafts. The editor labels the title **Learning Activity/Experience**, immediately followed by **Application to practice**; the Activities section and PDF headings are unchanged. `goalIds` can be empty or contain several unique IDs from that package. Evidence notes and reflection live on the activity, not its links. `createGoal` accepts an optional same-package `activityId` to create and link a new shared goal atomically, with one increment to Steps 2 and 3. Deleting a goal removes its links but preserves activities/evidence; references are not reused.

Activities have no description, status, completion date or separate evidence-links field. Existing application-to-practice reflections, evidence notes, attachments and goal links are retained without rewriting them. The legacy SQLite columns remain for schema/Full backup compatibility but are ignored by activity reads, writes and PDF output; separate evidence links are not migrated into notes. The annual Plan date remains independently editable, with valid out-of-year dates warning rather than rejecting.

`evaluatePlanReadiness` is the single domain implementation, also exposed by `getPlanReadiness` for section feedback and completion/export callers. It requires a valid annual Plan date and at least one learning goal. Every goal needs a linked activity; every goal-linked activity needs a nonblank title, nonblank Application to practice and evidence. One activity can support several goals, while an additional incomplete linked activity blocks readiness even if another supports the same goal. Unlinked supplementary activities do not block it. Main-process SHA-256 and readability checks supply verified file-backed activity IDs; nonblank evidence notes are the alternative, and missing, corrupt or unreadable files alone never qualify.

Evidence notes may contain URLs as ordinary text. Notes and attached evidence files remain distinct evidence mechanisms; there is no separate link editor or evidence-link browser action.

Activity title/goal-link/evidence-note/reflection edits and managed evidence import/replacement/removal advance only Step 3's relevant revision. Preview and open actions do not invalidate completion. Plan-date edits do the same; inline goal creation advances Steps 2 and 3. No-op activity updates, including reordered goal IDs, do not invalidate readiness-related revisions.

Activity-simplification validation (December 1, 2026): focused unit coverage exercises shared readiness, retained legacy content, both evidence mechanisms, missing/unreadable/corrupt attachments, persistence/Restore and PDF output. Targeted renderer and desktop cases cover the new wording, field order, URL notes and removed controls; those UI cases were updated but deliberately not executed in this concurrent worktree. Integration ticket 07 must run them serially on an unlocked desktop, using `closeDesktop` for teardown. No desktop-focus acceptance is claimed here.

## Managed evidence files

The renderer requests import or replacement for a package/activity/evidence ID; only main opens the OS file chooser and chooses the source path. Supported extensions are PDF, PNG, JPG/JPEG, WEBP, GIF, BMP, DOC/DOCX, XLS/XLSX, PPT/PPTX, RTF, TXT, and CSV. Each actual input is limited to 52,428,800 bytes (exactly 50 MiB); there is no yearly quota. Managed paths continue to use unique, year-local E references.

`evidence-names.ts` owns the shared export-compatibility policy. Import and replacement assign NFC names with unsafe/control/format characters replaced, leading/trailing dots/spaces removed, reserved Windows device names prefixed (including superscript forms), lowercase extensions, and a 180 UTF-8 byte limit without splitting graphemes. Names are checked case-insensitively across every activity in the year after normalization. Conflicts receive numeric suffixes before the extension, starting at `(2)` and skipping occupied names; the suffix shares the byte budget. Replacement excludes only its own attachment ID. Different years do not conflict, and identical contents are not deduplicated. Source files are never renamed or modified.

Schema 8 performs a data-only naming migration in one SQLite transaction, ordered by package and stable E reference. All normalized existing names are reserved first so later occupied suffixes are not stolen. IDs, associations, managed paths, hashes and bytes remain unchanged. Changed years advance content/plan revisions and the application data revision, making their backup status out of date. Reopening does not rename again. Naming/migration errors fail explicitly and roll back metadata; no attachment is dropped. The existing `original_filename` / `originalName` fields now hold the assigned name, used unchanged in the attachment list, PDF, portfolio index/manifest and exported filename. Export and backup validation refuse invalid assigned names rather than silently repairing them.

Imports are streamed into a private partial file, hashed, flushed, and published with attachment metadata in a SQLite transaction. Failed/cancelled imports do not allocate E references or present success. The app reports unreadable inputs, unsupported types, size limits, managed-folder permission failures, and insufficient disk space. Integrity checks compare actual byte count and SHA-256. Missing, unreadable, or changed files are visible and can be replaced without changing their E reference or removed without reusing it.

Replacement uses the existing durable deletion stage for the previous bytes. A failed metadata commit restores those bytes. If old-byte cleanup fails **after** the replacement commits, the new evidence stays usable under its original E reference; the operation reports `committed: true` and the retained recovery path, and the renderer adopts the committed revision. Check permissions and restart SWCC to retry the journaled cleanup, rather than repeating the replacement. The existing schema is unchanged.

PDFs and raster images are previewed internally from verified bytes with the locally bundled PDF.js worker/assets; PDF scripting and annotation layers are not enabled. DOC/DOCX, XLS/XLSX, PPT/PPTX, RTF, TXT, and CSV open only on explicit action through main-process `shell.openPath` resolved from the managed evidence ID. The renderer receives no filesystem path or general shell/filesystem bridge. OS association errors are shown to the worker.

## Offline standards review

Review renders the original **48-page** ethics PDF using PDF.js and a local dedicated worker. CMaps, standard fonts and WASM assets are bundled in `dist/renderer/pdf-assets/` and served locally in development. No CDN, embedded remote viewer, thumbnail claims, or browser PDF plugin is used. The reader receives only the fixed document's bytes through trusted IPC, never filesystem access or a caller-chosen path.

The shared `reviewReadiness()` is the sole Step 1 section/missing-item implementation. Mappings use physical PDF pages (cover = 1): 2, 4, 7, 8, 9–10, 11–15, 16–18, 19–26, 27–31, 32–33, 34–37, and 38–40. Every mapped page must qualify; other pages do not add categories.

A page qualifies only **after its actual canvas render finishes**, in a visible/focused OS window and visible/active document, with visible height at least half the smaller of the page height and reader `clientHeight`. Window clipping is included. Fetching the whole document, offscreen renders, incidental slivers and page jumps do not count. No dwell timer or comprehension claim is made.

`getReview`, `recordReviewVisits`, `saveReviewPosition`, `resetReviewSection`, `launchReviewResources`, and `resetReviewResources` persist state per package and the fixed `ethics-2018` document. Reader position is the physical page, scroll offset divided by rendered page height, whole-percentage manual zoom (25–200%), and `zoomMode` (`auto` or `manual`). Schema 10 expands the saved zoom constraint to 25%; schema 11 adds the constrained `zoom_mode` column without changing reading positions, visits or resource launches. On upgrade to schema 11, default 100% positions become automatic and nondefault percentages remain manual document-relative settings. Their old pixel size cannot be reconstructed because the old fitted viewport width was not stored. Schema 12 permits whole-percentage manual zoom, preserving existing percentages and modes, including explicit manual 100%. This supports 10-point changes from any displayed automatic percentage or legacy setting without snapping away the user's choice. New positions default to automatic sizing. Pending writes are serialized and participate in navigation/close flush; storage failures retain the pending visits/position and expose Retry review save.

Standards review alone can exceed the shell's normal content-width limit. The checklist retains its existing widths and 850px stacking breakpoint; remaining width belongs to the reader. **Auto** fits each page to the viewport's measured inner width after padding and any reserved scrollbar gutter, capped at 100% of document scale (96 CSS pixels per PDF inch). The displayed percentage is the actual document zoom, not a fit-relative multiplier. Zoom buttons add or subtract 10 points from the displayed percentage, clamped to 25–200%; manual sizing is independent of window width and can exceed the automatic ceiling. **Auto** restores capped fitting, and its pressed state identifies automatic mode. PDF.js renders the actual PDF at the selected scale with device-pixel-ratio backing, not a resized prototype image. Disabled PDF toolbar controls show an unavailable cursor rather than implying pending work; other busy-button styling is unchanged. Width and scale changes retain the page and reading passage, accounting for both scaled page height and the fixed top gutter, with necessary scroll-boundary clamping. Horizontal overflow at higher zoom stays inside the reader. Evidence previews and other screens retain their existing sizing.

Reader height uses the review layout's normal-flow position and actual toolbar/note heights, leaving a 24px bottom gutter rather than a viewport fraction or an 830px cap. It remeasures on shell/layout and window changes without following the reader's sticky screen position. The existing 420px reading-area minimum (340px when stacked) keeps compact windows usable through ordinary screen scrolling; PDF scrolling remains inside the viewport and does not move its toolbar. Height-only changes retain the passage unless the document's new scroll boundary requires clamping. No persistence or review-qualification rules change.

Ticket 02 verification on December 1, 2026, macOS 26.6.2, after incorporating width integration `b28c9f5`: the initial available-height desktop tracer failed against the prior sizing (28px bottom-position error at 1500×1200), then passed after measured sizing. Actual controlled viewports 1500×1200 and 1500×1600 produced 858px and 1258px reading areas beneath the actual heading/toolbar. Compact control/checklist reachability passed at 1200×480, 620×800, 620×300 and 500×300. Physical page 19 at 175% retained its passage within 0.003 of page height across repeated 1440px-wide height changes (480–1600px) and stacked 620px-wide heights (300, 800 and 1200px), with explicit scroll-boundary clamping checked at 1440×2300. Classic scrollbars settled with visible canvases. The three height cases passed nine repeated runs, followed by three additional expanded stacked-transition runs; all **17 desktop review tests**, typecheck, lint and build passed on the combined implementation. Existing cleanup uses `closeDesktop`; production focus/visibility checks remain intact.

Native maximize/restore exercised actual focused viewports 1280×900 → 2560×1410 → 1280×900 on the active macOS console, without a locked-console limitation during these runs. The physical display work area was 2560×1410: controlled heights of 1600/2300 and the suite's 3200px ultrawide viewport were renderer-emulated, not native windows on larger displays. This does not establish taller physical-display, Windows, Intel macOS, macOS 14 or installed-app acceptance. The existing Vite large-chunk advisory remains.

`reviewRevision` advances only when a reset actually removes mapped visits or a recorded resources launch. Rereading, new automatic checks, page/position/zoom changes and year navigation do not invalidate Step 1. Review writes do not advance assessment/plan/content revisions; durable review changes advance app `dataRevision` for future backup tracking. Step 1 completes automatically when every mapped page and the required resources launch satisfy readiness.

Only actually displaying physical page 48 exposes Other required resources. Explicit action invokes main-process `shell.openExternal` with the fixed plain College URL, and checks the item only after OS launch succeeds and the timestamp commits. Browser failures report the OS error and leave an unchecked item unchecked. Internet is needed to view the website; launch success proves neither loading nor reading. An explicit reset clears the timestamp.

Failed reader-activation queries show **Retry review tracking** without hiding the PDF or claiming a visit. Failed backup/portfolio/restore progress queries show an operation-specific monitoring retry; the operation may still be running, and retry does not launch another archive operation.

## Annual completion

`getWorkflow(packageId)` returns independent readiness/missing-item lists and Draft/In Progress or Completed feedback from current content. Overview, section feedback, annual status and both export types consume the same shared review, assessment and Learning Plan readiness policies, including managed evidence readability. There is no manual completion operation or override. Section screens display Complete or Incomplete immediately as content changes.

Removing required content reopens only sections whose readiness is no longer satisfied. Optional feedback, valid corrections, supplementary activities, navigation and rereading do not reopen otherwise complete sections. Step 1 retains all twelve mapped sections and successful resources launch; Step 2 retains a valid assessment date, strengths, learning needs, at least one standard and goal. Step 3 delegates entirely to `evaluatePlanReadiness`; no parallel list of activity requirements is maintained in completion or export logic. Legacy confirmation records remain readable for backup compatibility but their revisions and timestamps do not determine current completion, including after restore.

Year overview no longer displays the external renewal declaration, recorded submission date or entry timestamp, and offers no date-entry action or dialog. Existing declaration fields and the legacy `recordDeclaration` operation remain compatible with stored years and full backup/restore; this UI removal does not erase historical data or change annual readiness or export requirements.

A year is Complete whenever all three sections satisfy current readiness, with or without an external submission date. Dashboard and year-list status refresh after actions and survive restart. Both exports are non-draft when all three sections are complete. Incomplete years require explicit draft acknowledgement; warning reasons identify missing content only, never historical confirmations or external submission.

Ticket 02 updates focused desktop completion, feedback, forms, portfolio and goal cases without executing Electron or shared-port Playwright in its worktree. Their execution is deferred to integration ticket 07, serially on an unlocked desktop; no desktop-focus or installed acceptance is claimed here.

## Annual Forms PDF — original layouts and readable continuations

Choose **Export Forms PDF** beside the annual workflow, review any unmet content requirements, then explicitly choose **Export draft PDF** when incomplete. Complete content offers **Export PDF** without draft confirmation or an external submission date. Empty drafts still emit the checklist, one SAT and one PDP; missing fields remain blank. An OS save dialog chooses the destination. Cancellation is not success; generation and storage errors remain visible and retryable.

The renderer flushes both draft and review sessions before opening export and again before generation. A failed flush retains edits and prevents consuming stale records. Main captures the package, review, evidence metadata/integrity and warning state **synchronously in one SQLite read transaction, before any asynchronous work**. Later edits, resets or evidence deletions do not mix revisions into that forms snapshot. Forms only reference evidence metadata; they do not collect attachment bytes. The full-backup gate rejects new forms exports while collecting a backup and drains an already-admitted export before snapshotting. Main prevents overlapping Forms PDF requests and waits for an active forms write before approving normal close.

`pdf-lib` and `@pdf-lib/fontkit` use the dedicated three-page `resources/templates/annual-forms.pdf` for both Forms PDF and Complete Portfolio ZIP exports. It contains only checklist physical page 1, SAT assessment-tool page 8, and PDP page 11, in that order, with their original layouts and required editable fields preserved. Unused assessment pages and field scripting are excluded. The original checklist and full assessment-tool PDFs are no longer stored or packaged; the standalone template is the maintained export resource. The checklist's thirteen checkbox centers were measured on the actual 612 × 792 pt image background; generated X glyphs are centered using local font glyph bounds, independent of Step 1 confirmation. Annual standards use the twelve SAT checkboxes independently of review progress and goals. SAT/PDP dates remain separate date-only strings.

Each selected page is filled in an isolated template document, its appearances updated, and the form flattened **before** page copying/merging. Output has no interactive form widgets or scripting. Each annual narrative and goal occurs once within its logical form. SAT/PDP contain authored goal/activity titles, evidence notes (including authored URLs), attachment filenames and reflections, without descriptions, separate evidence links, generated G/A/E labels, statuses, activity dates, goal-link annotations or record-association headings. Reference-like user text is retained unchanged. Shared and supplementary activities each appear once. Stable references and relationships remain in the application and technical portfolio index/manifest. Missing or corrupt evidence raises an explicit repair error before PDF publication, not a printed repair annotation.

Noto Sans Regular is bundled under `resources/fonts/`, unmodified, with its SIL Open Font License and pinned upstream revision. No font fetch occurs at runtime. Actual field rectangles, 1–2 pt padding, font metrics and fixed 8 pt field text drive line wrapping, including long unbroken words/URLs; only the generated field content uses this size, and the source template text is unchanged. Unsupported glyphs fail explicitly rather than disappear.

The same Forms PDF operation paginates all SAT/PDP narratives at **8 pt**, without adaptive shrinking or a narrative-length cutoff. Each continuation is another isolated, filled and flattened copy of the same source page. A quiet footer identifies year, SAT/PDP and logical page/continuation number. Dates and selected annual standards appear on the first page only; continuation checkboxes are blank. Missing or already-emitted narratives remain blank.

Every SAT/PDP field wraps and paginates independently. Entries use modest paragraph spacing rather than inserted blank lines or drawn separators; meaningful formatting within authored text is retained. Missing evidence/reflections and whitespace-only optional content create no placeholders or alignment slots. Split narratives continue directly without repeating titles or adding object labels. Exhausted fields remain blank while longer fields finish on subsequent copies of the original form.

Wrapping uses bundled-font widths and grapheme boundaries, including unbroken words and HTTP/HTTPS URLs. Paragraph/newline breaks, composed and decomposed accents, and supported punctuation are retained; CRLF/CR become line breaks and tabs become four spaces. Unsupported glyphs fail explicitly without changing saved text or publishing output. A grapheme that cannot physically fit the field at 8 pt still produces an actionable `OVERFLOW`, never clipping. For original evidence bytes, use the separate Complete Portfolio ZIP action.

The chosen Forms PDF destination is checked before generation: it must be outside SWCC storage, including resolved symbolic-linked directories, and must not be a symbolic-linked output file. The entire PDF is generated before writing a unique private partial file beside that validated destination. The file is completely written, flushed and closed before rename publishes it. Errors preserve any previous complete destination, and success is reported only after publication. A forms export is **not** a restorable full-app backup.

`tests/forms-export.test.ts` exercises public operations with real SQLite, managed evidence and actual templates. It checks complete extracted column narratives (ignoring extraction whitespace), generated-decoration absence, reference-like authored text/URLs/filenames, independent unequal-length field flow, missing-content spacing, synchronous snapshot consistency, explicit integrity/generation/write failures, raster checklist/standard alignment, and text inside measured fields at 8 pt. Every stress SAT/PDP page is rendered and pixel-compared with its source outside the measured fields/footer and inside fields outside narrative ink; this verifies intact backgrounds, no added separators or marks in gaps/exhausted fields, and no repeated SAT selections on continuations. Portfolio tests compare direct and ZIP-contained PDF text/placement and retain index/manifest/attachment-byte assertions. To retain generated inspection examples locally:

```sh
SWCC_EXPORT_INSPECT=1 npm test -- tests/forms-export.test.ts
# .work/forms-inspection/{annual.pdf,checklist.png,sat.png,pdp.png}
# .work/forms-continuation-inspection/{sat-stress.pdf,pdp-stress.pdf,sat-*.png,pdp-*.png}
```

`tests/desktop/forms.spec.ts` exercises the production offline Electron renderer, keyboard draft confirmation, destination cancellation, busy/error feedback, and failed-save retention followed by exporting the latest text. OS chooser responses and injected disk errors are controlled system-boundary fixtures; generated PDFs and renderer actions are real.

Ticket 09 verification on October 31, 2026, macOS 26.6.2 / arm64: all **87 public-operation tests**, typecheck, lint and build passed. **18 targeted real Electron desktop checks** (forms, backup, drafts and completion) passed against production offline `file://` assets, including a new long-content export with shared goals, both-session flush consumption, an explicit unsupported-glyph failure with retained edits, correction and successful complete PDF retry. SAT stress emitted 8 logical SAT pages; PDP stress emitted 20 logical PDP pages. All 28 stress form pages passed raster fidelity / bounds / readable-size checks; first, split-transition and final renders were visually inspected alongside the retained ticket 08 examples. No dependencies or backup/restore contracts changed. This is available-host desktop verification, not installer, Windows/Intel macOS/macOS 14 acceptance. Vite retains its existing large-chunk advisory; npm reports existing locked dependency advisories.

Ticket 08 verification on October 31, 2026, macOS 26.6.2 / arm64: `npm ci`, all 75 public-operation tests, typecheck, lint, build, and 13 targeted desktop forms/completion/draft checks passed. The actual checklist/SAT/PDP sources and generated raster layouts were visually inspected. `package:dir` also passed, and all four forms renderer checks passed offline against the resulting unsigned app bundle with its bundled PDFs/font, including normal-close protection during export. This was an app-bundle smoke, not a DMG installation or Windows/macOS Intel acceptance; those targets were not exercised for this slice. Vite retains its existing large-chunk advisory.

Tickets 08/11 integration verification on October 31, 2026, macOS / arm64: merged npm lock refreshed with npm, `npm ci`, all **86 public-operation tests**, typecheck, lint, build, and the **full 37-test real Electron desktop suite** passed (one GUI worker, production offline renderer). Combined coverage checks that backup rejects new forms exports, drains an admitted real PDF export before snapshotting, and does not treat forms output as a backup or advance its successful-backup status. Forms close protection, both-session flush failures, backup progress/errors/cancellation, and unavailable restore passed unchanged. Integrated installers and Windows/macOS Intel behavior were not exercised; the existing Vite large-chunk advisory remains.

## Fixed read-only source set

All years retain source identity `swcc-supplied-2018-2026-v1` for existing dataset and backup compatibility. Packaged PDF resources are:

| Packaged path | Repository resource |
| --- | --- |
| `sources/ethics-2018.pdf` | `resources/sources/Code-of-Ethics-and-Standards-of-Practice-September-7-2018.pdf` |
| `templates/annual-forms.pdf` | `resources/templates/annual-forms.pdf` |

The ethics PDF remains unchanged for the in-app review reader. The export-only template preserves the selected checklist and assessment layouts without retaining the full originals.

Treat these as data, never executable content or editable dataset files. The supplied ethics document is **Second Edition / September 2018**; the assessment tool references **Third Edition / 2023**. This fixed baseline is not a guarantee of current-year College regulatory compliance.

## Unsigned installation and recorded smoke

macOS: open the DMG and copy SWCC to Applications. Launch only a trusted build. If Gatekeeper blocks an unsigned app, use **System Settings → Privacy & Security → Open Anyway** when offered, then confirm. Managed policy may prohibit that override. Do not disable Gatekeeper globally.

Windows: the NSIS installer is per-user. SmartScreen may offer **More info → Run anyway** for trusted unsigned builds, but Smart App Control or managed policy can block installation/launch without that option. Windows installed behavior has **not** been exercised here.

Initial foundation verification on **macOS 26.6.2 / arm64**, October 31, 2026:

- `npm test`: 9 public-operation checks passed with real SQLite (durability, revisions, duplicate years, acknowledgement, failure/retry, corruption/future schema, missing/empty dataset, migration/ownership recovery, and complete long narratives).
- `npm run typecheck`, `npm run lint`, and `npm run build`: passed.
- Development command: isolated Vite/Electron launch, HTTP readiness, and a real draft autosave passed; the helper was stopped afterward.
- Real production Electron launch: 5 desktop checks passed (keyboard/duplicate/restart/date-only timezone change, failure-protected navigation/close, immediate close flush, typing during a real busy SQLite write, and single instance).
- `npm run package:mac`: unsigned `release/SWCC-0.1.0-arm64.dmg` produced. DMG was mounted read-only, the app copied to an isolated install directory, and the same 5 checks passed against the **packaged arm64 executable** with Chromium networking disabled, `app.isPackaged === true`, and a `file://` renderer. No development server was listening on port 5173.
- Original/bundled source SHA-256 hashes matched for all three PDFs.

This is initial **ticket 01** packaged/offline verification, not later full-feature target acceptance. macOS 14, Intel macOS, Windows 11, Gatekeeper's quarantined-download flow, cross-version installer upgrades, and OS-initiated machine shutdown have not been exercised. No platform restriction blocked the available macOS arm64 smoke.

Ticket 06 review verification on the same macOS arm64 host, October 31, 2026:

- Typecheck, lint and production build passed; 11 real-SQLite public-operation checks and all 12 real Electron desktop checks (5 foundation + 7 review) passed.
- The review checks exercise an actual local dedicated PDF.js worker and rendered PDF pixels, both exact half-smaller-height boundaries, partial/multi-page sections, jumps, hidden/inactive/offscreen exclusion, per-year restart/position/zoom, keyboard reflow, and failure-protected review navigation/close.
- `npm run package:dir` produced an unsigned arm64 `.app`; all 7 review checks passed against `release/mac-arm64/SWCC.app/Contents/MacOS/SWCC` offline, using packaged read-only PDF resources and local worker/assets, without a development server.
- Browser success/failure is injected **only at the OS `shell.openExternal` boundary** in automated checks. The real main-process action persists the actual successful launch result; these checks do not claim that an external website loaded or was read.
- This is an available-host packaged application smoke, not a newly mounted DMG installation or Windows/Intel/macOS 14 certification. Manual step completion remains ticket 07.

Tickets 02 + 06 integration verification on **macOS 26.6.2 (25G83) / arm64**, October 31, 2026:

- No-ff ticket06 merge: `9ee16ae42a6d0fde66bca389e3f244505afe4dfb`, preserving the already merged assessment/goal contracts.
- `npm test`: **18** real SQLite checks passed, including foundation/assessment/goal/review behavior, four existing schema upgrade layouts and explicit ambiguous-schema rejection.
- `npm run typecheck`, `npm run lint`, `npm run build` and `npm run package:dir`: passed.
- `npx playwright test`: **15** passed (5 foundation, 3 assessment/goals, 7 review). The same **15** passed against the newly packaged `release/mac-arm64/SWCC.app/Contents/MacOS/SWCC` offline. All three bundled PDF hashes matched the originals.
- This integration did not produce/exercise a newly installed DMG or certify Windows 11, Intel macOS, macOS 14, quarantined-download Gatekeeper behavior, cross-platform transfer, installer upgrades or OS-initiated shutdown. Browser tests exercise the OS-call boundary, not successful website loading/reading.
- Tickets 02 and 06 were resolved at that checkpoint; implementation stopped before later tickets.

Ticket 03 verification on the same macOS arm64 host, October 31, 2026:

- `npm test`: **25** real SQLite public-operation checks passed, including six focused activity cases and five supported historical schema layouts.
- `npm run typecheck`, `npm run lint` and `npm run build`: passed. Build retains the existing large-bundle advisory.
- `npx playwright test`: **18** real Electron checks passed offline against production `file://` assets, including three activity checks for shared/inline/supplementary work, completion/date rules, 620px/520px keyboard reflow, timezone restart, protected failed edits/creation, activity-selection flush, and explicit browser failure reporting.
- This did not build or exercise a new installer, Windows/Intel macOS, or cross-platform transfer. Browser launch behavior is checked with a controlled substitute only at the OS action boundary, not by claiming an external website loaded. Managed-file evidence and manual completion remain later-ticket work.

Repeat packaged checks after building/installing:

```sh
SWCC_PACKAGED_EXECUTABLE="/absolute/path/SWCC.app/Contents/MacOS/SWCC" npx playwright test
```

Ticket 07 verification on the same macOS arm64 host, October 31, 2026:

- `npm test`: **68** real-SQLite public-operation checks passed, including **28** focused completion/declaration cases, the full invalidation table, evidence/deletion changes, repeated confirmation, historical entry, rollback and version-6 migration.
- `npm run typecheck`, `npm run lint` and `npm run build`: passed. The existing large-bundle advisory remains.
- `npm run test:desktop`: **29** real Electron checks passed offline using production `file://` assets, including **4** completion cases. These cover any-order keyboard confirmation, C's adjacent dashboard composition, readable blockers/warnings, declaration date/timezone restart, all actual mapped PDF displays and completed rereading, year isolation and status, and failed draft/review flushes.
- `npm run package:dir`: unsigned arm64 `.app` produced; all **4** completion renderer checks also passed against `release/mac-arm64/SWCC.app/Contents/MacOS/SWCC` offline. This is packaged-app smoke, not a newly installed DMG certification.
- These checks do not certify Windows/Intel macOS/macOS 14, installer upgrades or OS-initiated shutdown. OS browser launch is substituted only at `shell.openExternal`; no website loading/reading or regulatory verification is claimed.

Ticket 11 verification on the same macOS arm64 host, October 31, 2026:

- `npm test`: **78** real-SQLite public-operation checks passed, including **10** full-backup cases covering multiple years/WAL, complete inventory/hashes, original evidence, completion/declaration records, read-back through normal operations, admitted imports, conflicting changes/deletions, unsafe paths, disk/snapshot/publication failures, cancellation and later unbacked revisions.
- `npm run typecheck`, `npm run lint` and `npm run build`: passed; the existing large-bundle advisory remains.
- `npm run test:desktop -- tests/desktop/backup.spec.ts tests/desktop/drafts.spec.ts tests/desktop/completion.spec.ts`: **13** production `file://`, offline Electron checks passed, including **4** backup renderer cases. OS save dialogs are controlled at Electron's dialog boundary; archive generation, SQLite and managed bytes are real.
- Restore remains ticket 12. Windows/Intel macOS/macOS 14 installed backup behavior, installer upgrades, actual removable-drive exhaustion and power-loss durability have not been exercised by this ticket.

## Complete annual portfolio ZIP

From the year overview, choose **Export Complete Portfolio ZIP**, separately from Forms PDF and full-app backup. Review the same unmet-content warnings as Forms PDF, then explicitly choose **Export draft ZIP** if incomplete. Complete content offers **Export ZIP** without draft confirmation or an external submission date. Drafts are permitted; missing fields remain blank. Main owns the OS destination dialog and suggests:

```text
CCP-<year>-portfolio.zip
  CCP-<year>-forms.pdf
  evidence-index.txt
  manifest.json
  evidence/<assigned-filename>
  evidence/<another-assigned-filename>
```

This copy contains the complete checklist/SAT/PDP and their readable continuations, plus every annual attachment's original bytes once, including shared and supplementary activity evidence. The index connects A/E references, assigned filenames and archive paths without repeating reflections. Its legacy “Original filename” label and `originalName` metadata contain the assigned name, exactly as shown in the app and PDF.

The manifest has `kind: "portfolio"`, `archiveVersion: 1`, application/source identity, year, package/content/data revisions and UTC `createdAt`. `files` inventories forms, index and evidence with actual byte counts and SHA-256 of the exact archived bytes; `attachments` additionally retains stable IDs, A/E references, original names, types and import timestamps. The manifest does not inventory itself. A portfolio is **not a restorable full-app backup**, does not advance backup status, and is not encrypted.

Every attachment is directly inside `evidence/`, with no per-attachment directory. Export uses the already-assigned filename exactly, without another rename or collision-resolution step; ZIP entries, PDF evidence text, index and attachment metadata agree. Filename normalization and year-wide collision handling happen on import/replacement or upgrade, never only during export. Stable activity and evidence IDs/references in the index/manifest preserve associations, even for formerly colliding filenames across different activities. Internal managed-evidence storage and the Full backup/Restore archive layout are unchanged. Only newly generated portfolios use the flat layout; existing exports are not modified.

`exportPortfolio({ packageId, confirmDraft? })` is the public preload/application operation. The renderer flushes both draft and review sessions before opening the warning and again before generation. Main reserves collection immediately, drains admitted asynchronous evidence/review writes and Forms PDF exports, then captures one synchronous annual SQLite read transaction. The existing archive gate rejects conflicting new mutations, deletions, forms exports and full backups while records and original evidence are collected. Reads remain available; failed flushes retain visible edits and prevent stale export.

`getPortfolioProgress()` exposes waiting/choosing/snapshot/generating/archiving/publishing phases and actual file/byte counts. `cancelPortfolioExport()` cancels collection, not an already-started publication; use the OS dialog's ordinary Cancel while choosing a destination. Protected close refuses to quit during export and exposes the reason in the active dialog; cancellation/completion never triggers an unexpected deferred quit.

The existing streamed ZIP writer checks actual sizes and saved hashes. Missing, changed, unreadable, symbolic-linked or unsafe managed evidence fails explicitly, even for a supplementary activity. A private partial archive is completely written and flushed beside the destination, then renamed only after success. Failure/cancellation removes partial/staged output and leaves an existing complete destination unchanged. Destinations inside SWCC storage are rejected to protect the dataset.

`tests/portfolio-export.test.ts` inspects real ZIPs through the public operation with real SQLite, templates, long readable PDF narratives, shared/supplementary evidence, byte/hash inventories and awkward/duplicate/reserved/accented names. It asserts exact flat ZIP paths (no per-attachment directories), filename agreement across PDF/index/metadata, distinct bytes and activity associations for formerly colliding names, and unchanged assigned metadata after export. It covers missing/corrupt/late-changed/symbolic-linked evidence, PDF/disk failures, cancellation, admitted imports/forms and concurrent mutation/deletion attempts. `tests/desktop/portfolio.spec.ts` exercises the real production offline Electron UI, keyboard warnings/export, failed draft and actual reader flushes, retained edits, busy/close/cancel controls, narrow-window reflow and actual filesystem output failure/retry. Substitutes are limited to OS dialogs and paused/failing filesystem boundaries; there is no test-only application interface.

Ticket 10 verification on October 31, 2026, macOS 26.6.2 / arm64: after merging integration `5e9cfa8` (including ticket 12 preview), all **153 public-operation tests** (15 portfolio checks), typecheck, lint and build passed. All **26 targeted real Electron checks** passed against production offline `file://` assets: portfolio, forms, full backup, restore preview, drafts and completion. A generated real portfolio was also rejected by the existing restore-inspection operation with live records unchanged. No new dependencies or schema migrations were introduced by ticket 10; the merged manifest promotes the existing ZIP reader for ticket 12. This does not certify installers, Windows, Intel macOS, macOS 14, cross-platform extraction, removable-drive exhaustion or power-loss durability. The existing Vite large-chunk advisory and locked dependency advisories remain.
