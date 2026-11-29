# Isolated installed-update acceptance

Ticket 08 is **not complete**. Local packaging and simulated/native-provider handoff tests are not evidence of an installed version change.

## Repeating the macOS test

Use an unlocked macOS desktop with an already usable Developer ID Application keychain identity. This does not provision keys, change keychain access controls, or configure release credentials. A bounded, timestamp-free signing probe must succeed before packaging starts. A present certificate alone does not establish usable signing access.

From the repository root:

```sh
npm ci --no-audit --no-fund # only if dependencies are missing
node scripts/prepare-installed-updates.mjs arm64
node scripts/prepare-installed-updates.mjs x64
SWCC_INSTALLED_UPDATE_FIXTURE="$PWD/.work/installed-updates/arm64/fixture.json" \
  ./node_modules/.bin/playwright test tests/desktop/installed-updates.spec.ts --reporter=line
SWCC_INSTALLED_UPDATE_FIXTURE="$PWD/.work/installed-updates/x64/fixture.json" \
  ./node_modules/.bin/playwright test tests/desktop/installed-updates.spec.ts --reporter=line
```

Run sequentially across worktrees on an unlocked desktop, never alongside focus-sensitive Electron tests. On Apple Silicon the x64 run begins under Rosetta and the combined manifest selects an ARM64 update; the scenario asserts that architecture transition. This is **not native Intel acceptance**. On a physical Intel host, the x64 update remains x64. Each builder invocation has a 180-second bound and terminates its owned subprocess tree on timeout; the signing probe has a 30-second bound. The installed scenario has a four-minute bound. If a build fails, remove only its owned incomplete fixture directory before retrying.

Each scenario prepares its requested bootstrap/first architecture and **both** next-version architectures. The existing `release-contract.mjs` assembler validates one manifest containing both generated ZIPs and matching DMGs in that scenario's `release-0.2.2` directory. The fixture server serves every manifest-selected ZIP, leaving selection to the actual upstream updater. Both next-version apps pin the **same scenario's** storage, HOME and port; do not reuse the other scenario's signed ZIP, whose isolation entry point targets a different dataset. Rebuild older fixtures: they lack the complete payload map and same-scenario cross-architecture isolation. No sibling build or public GitHub fixture release is required.

Generated projects contain local dependency-tree copies so npm can enumerate transitive packages and architecture rebuilds remain isolated. Architecture staging metadata may include its matching DMG; the assembler verifies that entry before emitting a ZIP-only combined feed. Manual bundle copies preserve framework symlinks verbatim so native signature verification remains valid.

### Isolation and verification

- All installers, copied applications, datasets, output files and updater download caches are under `.work/installed-updates/`. Never point the harness at `/Applications/SWCC.app` or existing user storage.
- Only generated test applications use a signed isolation entry point. It pins `--user-data-dir`, app-data and HOME paths even after a native relaunch loses command-line arguments, and blocks non-loopback HTTP requests. Production source, feed and storage rules are unchanged.
- The test bundle identifier is `org.swcc.desktop.installed-acceptance`, constant across the three versions, avoiding production Squirrel identity/state. This is not proof of the production bundle-identity contract.
- Versions `0.2.0`, `0.2.1` and `0.2.2`, local feed configuration, disabled notarization and disabled timestamping exist only in generated test build inputs. No production version/signing setting is edited. Native signature checks and upstream payload/cache integrity verification remain enabled.
- Bootstrap uses the historical no-updater source commit `7310911494293e81f628669332d45b00e8451418`, locally packaged with the isolation entry point. It is not an official downloaded previous-release acceptance result.
- Native relaunch process markers are confined to owned storage and used for specific-PID teardown. Ordinary exit/reopen assertions use the real application close guards, never `closeDesktop`.

### What the scenario measures

The opt-in test creates two years and managed evidence in the no-updater application, manually replaces that owned installation with the first updater build, and exercises two independently initialized routes to the next version: a real native update after explicit consent, and manual in-place bundle replacement after ordinary exit. It checks the installed bundle version before/after ordinary exits, running version/architecture/storage, preserved records/selection, original evidence bytes after deleting their source, native post-install launch on the built-in route and code-signature verification.

Regenerate fixtures after the application-icon change. Bootstrap and first-version fixtures deliberately retain Electron's old default icon; only the next version receives the sprout. Each route observes the prior and upgraded application's icon through `NSWorkspace`, attaches native PNGs and verifies small-size olive/white rendering. These observations do not inspect Dock pins or prove their cached appearance refreshed. The manual route retains the selected installer architecture; the built-in route leaves architecture selection to the upstream updater.

It also exercises main-process HTTP failures, invalid payloads, cancellation, manual check-only behavior, automatic discovery/download, retained readiness/opt-out/dismissal across reopening, and refusal to update a genuinely read-only mounted DMG with matching manual-install guidance. Dismissal navigates from Settings Updates to All years, dismisses the notice there (it is intentionally hidden in Updates), then returns to Settings. The existing deterministic dismissal test exercises this exact shared path. Evidence is attached as `installed-evidence` in the Playwright result. A missing fixture skips the test; **a skip is not installed acceptance**.

Shared `closeDesktop` is teardown only. The test cleans its owned running installation/data/home/output and mounts; prepared build inputs/installers remain reusable until explicitly removed:

```sh
rm -rf .work/installed-updates
```

## Application-icon upgrade acceptance

The icon feature is **not accepted** until every production scenario below passes.
Use actual previous-release artifacts with `org.swcc.desktop` and a genuinely newer
release built from this change. Do not publish a release solely to run these checks.
Historical-source fixtures, local signing, package smoke checks, and translated x64
runs are development evidence only.

| Supported target | Fresh install | Built-in update from updater-enabled release | Manual in-place upgrade |
| --- | --- | --- | --- |
| macOS 14+ Apple Silicon | Pending | Pending | Pending |
| macOS 14+ native Intel | Pending | Pending | Pending |
| Windows 11 x64 | Pending | Pending | Pending |

### Native checklist (each target and route)

1. Use a disposable OS account or isolated machine with owned application data.
   Record OS version, native/running architecture, prior/new versions, artifact
   hashes, signing/notarization status, application identity, installer scope,
   installation path and upgrade route. Never replace a shared/live SWCC install.
2. For an upgrade, install and launch the **prior release first**, confirm its old
   Electron icon, create two years plus managed evidence, then remove the evidence's
   original source. Retain the selected year and record evidence contents. Keep
   automatic-update preferences and usual startup acknowledgement behavior.
3. Before upgrading, retain/create the default macOS Dock item or Windows taskbar
   pin. Retain the Windows Start-menu entry and default desktop link if present.
   Also retain a separately customized shortcut (on macOS, a custom-icon Finder
   alias; on Windows, a copied SWCC shortcut with an explicitly chosen nondefault
   icon). Capture baseline screenshots, target locations and custom-icon choices.
4. Built-in route: use Settings' normal check/download and explicit **Restart to
   update** sequence. Manual route: close normally, then replace the same macOS
   app via the signed/notarized DMG, or run the newer per-user Windows NSIS installer
   over the existing installation. Cover manual upgrading from a no-updater prior
   release as well. Do not clear caches, reboot, repin, recreate links, or reinstall
   as a remediation step.
5. After ordinary relaunch, capture the installed application's visible icon in
   Finder/system app launcher or Explorer/Start, the running Dock/taskbar icon,
   and the **same pre-existing** Dock/taskbar pin and desktop/Start-menu links.
   Verify each launcher opens the one upgraded installation and displays its new
   version. Record any duplicate app/group. Check both small and high-density
   representations; the centered white sprout must remain recognizable.
6. Confirm the deliberate custom icon is unchanged, and saved years, selection,
   records and exact managed evidence bytes survive. Confirm startup, consent,
   backup/restore behavior and document associations are unchanged.
7. Attach before/after OS screenshots and native observations with explicit
   pass/fail/unavailable for every surface. Any stale default icon after normal
   update/relaunch is a **failed scenario**, even if the embedded resource is right.
   Investigate that exact scenario; do not resolve this feature on package evidence.

For a fresh install, use clean owned storage and capture the installed/default
launcher/running icons before any older version or custom icon is introduced.

### Windows evidence capture

Windows coverage is at the same installed OS seam, with the checklist above
providing the visible assertions. The read-only
[inspection script](../scripts/inspect-windows-icon-upgrade.ps1) snapshots installed
version, installation path, default/pinned/custom shortcut targets, icon choices
and AUMIDs, and saves the OS-extracted executable icon. It never writes shortcuts,
recreates pins, installs anything, or touches icon caches.

In the isolated Windows 11 x64 account, after preparing the prior install/pin/custom
shortcut, run (replace example paths/versions with the owned real installation):

```powershell
.\scripts\inspect-windows-icon-upgrade.ps1 -Phase before -Route manual `
  -InstallationPath 'C:\Users\Test\AppData\Local\Programs\swcc-desktop' `
  -ExpectedVersion '0.3.0' -OutputDirectory '.work\icon-manual' `
  -CustomShortcutPath 'C:\Users\Test\Desktop\Custom SWCC.lnk' -IsolatedTestAccount
# Perform the ordinary in-place upgrade, then relaunch from each EXISTING launcher.
.\scripts\inspect-windows-icon-upgrade.ps1 -Phase after -Route manual `
  -InstallationPath 'C:\Users\Test\AppData\Local\Programs\swcc-desktop' `
  -ExpectedVersion '<new release version>' -OutputDirectory '.work\icon-manual' `
  -CustomShortcutPath 'C:\Users\Test\Desktop\Custom SWCC.lnk' -IsolatedTestAccount
```

Repeat from a clean prior installation using `-Route builtin` and a separate
output directory. For fresh installs use `-Phase fresh -Route fresh`; no prior pin
or customized shortcut is required. The after snapshot refuses a changed install
path, non-newer version, lost launcher or changed shortcut target/arguments/icon/AUMID.
The script does **not** establish cached icon refresh or dataset preservation:
attach screenshots and complete those checklist assertions. Its Windows execution
remains unverified until a Windows target is available.

### Development evidence — November 29, 2026

On unlocked macOS **26.6.2 arm64**, both isolated installed routes passed with the
test identity `org.swcc.desktop.installed-acceptance`, locally signed/unnotarized
artifacts, and historical-source bootstrap. The owned installation was
`.work/installed-updates/arm64/Applications/SWCC.app`: old-icon versions **0.2.0**
and **0.2.1**, then sprout version **0.2.2**. Built-in replacement took **2,888 ms**;
manual replacement took **2,142 ms**. Both verified the same installation path,
version, signatures, preserved years/selection/managed evidence and native
small-size icon observations. Native PNGs and route reports are saved under
`.work/installed-updates/arm64/icon-evidence/`; the full desktop report is
`.work/icon-desktop-validation.json`. Existing Dock items and custom aliases were
**not measured** in this shared OS account.

Focused checks: **53 desktop passes** (both installed routes plus all 51 updater
regressions), **208 unit passes**, typecheck and lint. Final Retina-enabled macOS
package/signature/native-icon checks passed, including explicit @2x ICNS
representations. Windows x64 cross-packaging compiled the NSIS installer and
targeted shell-notification include; release metadata, bundled runtime ICO and
license checks passed. This is not Windows execution or launcher acceptance.

The full desktop integration run reported **148 passed, 2 skipped, 2 failed**.
The packaged-icon opt-in test (run separately and passed) and Windows-only caption
test were skipped in that run. The unchanged year-overview navigation test timed
out once and passed on isolated rerun. The unchanged narrow reader overflow check
failed again in isolation and reproduced at the untouched starting commit
`513bed3`; no unrelated renderer/focus changes were made. Its diagnostic trace is
retained in `.work/icon-baseline-results/`.

Two-axis review found no significant Standards issues; the Spec axis confirmed
the production matrix and existing/customized-launcher observations remain
acceptance blockers. No production release was published, no shared installation
or pins were modified, and no icon cache was purged. All production matrix cells
above remain Pending.

## Unmet platform acceptance

On November 28, 2026, macOS 26.6.2 arm64 packaging reached electron-builder's real codesign step, which stalled for approximately four minutes and was stopped with its process tree. A separate timestamp-free `/usr/bin/codesign` probe timed out after 30 seconds. Both architecture-specific preparation commands subsequently failed the same bounded preflight with `ETIMEDOUT`. One Developer ID Application identity was enumerated, but signing usability was not established; no identity/private-key details were printed. No signed installer completed and no installed application was launched.

The host successfully executed `arch -x86_64 /usr/bin/true`, but this does not demonstrate an x64 app installation or update. No Windows/Wine/QEMU environment or notarization credentials were available. Native arm64, native/translated x64, official previous-release bootstrap, notarized/Gatekeeper acceptance, physical Intel and Windows installed upgrades remain unperformed.

Unlock the interactive console and manually authorize existing local keychain signing, then repeat the commands above. Separately run the actual release-signed/notarized artifacts, preserving isolation, and use an available Windows 11 x64 environment with owned per-user NSIS installs. Do not introduce verification bypasses, production alternate feeds, credentials, or public test releases to work around these gaps.

Before resolving ticket 08, also record installed save-failure/unfinished-input/active-operation guards with fresh consent, full Settings backup/restore regression and preference/dismissal preservation through real restore, absence of new automatic backup/recovery behavior, and production identity/storage preservation. Existing deterministic tests cover these application boundaries but cannot substitute for missing installed evidence.

The parent integration checkpoint reported 197 unit tests passing and 132 desktop passes, 13 real-reader failures on the locked console, and two environment-specific skips. All updater cases passed, including upstream offline-cache tests. The locked-console reader failures are not updater evidence; neither focus guards nor production recovery behavior were changed.

### Review correction evidence — November 28, 2026

On `agents/auto-updates-review-fixes-be148a21`, based on integration `2144251` and merged with docs-only `8b263b1`, all four fixable review findings were corrected. Focused regressions first reproduced falsely available Intel/ARM64 metadata, invalid integrity metadata, Windows close approval before denied launch, the hidden-notice dismissal path, and the Rosetta payload HTTP 404. Final focused unit/release checks: **13 passed**. Types, lint, production build, script syntax and whitespace checks passed; the existing Vite large-chunk advisory remains. Directly affected desktop selectors: **17 passed, 1 installed test skipped**, using one Electron worker without a broad suite.

The checks include actual upstream macOS combined-manifest and x64-fallback downloads over Electron HTTP, offline cache/native loopback handoff, SHA-512 rejection, ordinary-exit consent, and the shared Settings → All years → dismiss → Settings path. Fixture HTTP routing returns the expected ARM64 bytes under simulated Rosetta. The Windows denial check uses a real rejected executable spawn on this macOS host; `UNKNOWN` and successful launch/quit ordering use controlled native transport. Neither those checks nor the newly complete fixture generator establish Windows NSIS execution or a signed installed macOS upgrade.

The reported console remains `IOConsoleLocked:true`; focus-sensitive reader acceptance was not rerun and production focus checks are unchanged. Earlier bounded signing probes timed out, no Windows VM is available, and signing/notarization/native installed acceptance remains blocked. No signing retry or verification bypass was performed for this correction. Ticket 08 remains `ready-for-human`, with all true installed criteria unestablished.

### Unlocked-console signing recheck — November 28, 2026

A later check reported `IOConsoleLocked:No`. Two fresh, timestamp-free Developer ID Application signing probes passed in 13.27 and 10.79 seconds, each followed by successful strict signature verification. Both used the preparation script's signing arguments and 30-second bound. Temporary probes were removed; no credentials, keychain access controls or production signing settings were changed.

The earlier signing timeout was not reproduced on the unlocked console. Local signing preflight is now demonstrated, so the next step is ARM64 fixture preparation and installed acceptance, followed sequentially by x64. No installer build, installed update, notarization or Gatekeeper acceptance was attempted during this recheck; ticket 08's installed criteria remain unestablished.

### Locally signed ARM64 installed acceptance — November 28, 2026

On the unlocked Apple Silicon desktop, `node scripts/prepare-installed-updates.mjs arm64` completed with signed ZIP/DMG artifacts and verified signatures. The opt-in installed scenario then **passed in 39.4 seconds**, using one worker and the generated ARM64 fixture. The actual native replacement from **0.2.1 to 0.2.2 took 3,898 ms**; the native post-install process was observed at the owned executable path, and controlled reopening verified version 0.2.2, ARM64 architecture and strict bundle signatures.

The passing scenario also verified historical-source 0.2.0 manual replacement with 0.2.1; two years, selected year, stable records and exact managed PNG bytes after deleting the original source; ordinary exit/reopen without installation; retained offline readiness, opt-out and dismissal; main-process HTTP 503/checksum failures and cancellation; manual check-only and automatic download; and refusal to replace the genuinely read-only DMG installation with matching manual-install guidance.

Actual execution exposed and corrected five harness/release-boundary defects:

- Builder-generated metadata includes a matching DMG as well as its ZIP. The shared release validator now verifies optional matching DMGs, rejects duplicate/unrelated assets, preserves the ZIP legacy path, and assembles a ZIP-only feed. Two focused regressions failed before this correction; all **six release-contract tests passed** afterward, as did validation against the actual signed artifacts.
- Symlinked generated-project dependency roots caused incomplete npm metadata and omitted transitive PDF dependencies from packaged apps. Local dependency-tree copies restored complete enumeration and successful startup without installing new dependencies.
- Default Node bundle copying rewrote framework symlinks and invalidated signatures. Verbatim symlink copying passed strict verification.
- The original text fixture could not use SWCC's deliberately PDF/image-only preview API. A valid PNG fixture now verifies exact preserved bytes through that API.
- `SIGTERM` could encounter real application close guards during native-process teardown. The scenario now terminates only an identity-checked owned native PID and waits for its exit before controlled reopening; ordinary consent/close assertions remain real.

Typecheck, lint, production build, script syntax and whitespace checks passed; the existing Vite large-chunk advisory remains. Saved evidence is in `.work/installed-updates/arm64/results.json` as the `installed-evidence` attachment. No owned process remained after teardown, and installation/data/HOME/output/mountpoint paths were removed; signed build fixtures remain reusable.

**This supersedes the earlier ARM64 signing/installed-scenario blocker, not the remaining release gates.** The artifacts are locally signed, unnotarized, use the test bundle identity and historical-source bootstrap, and have not established official previous-release, production identity/storage, notarized/Gatekeeper, native Intel or Windows acceptance. Installed save-failure/unfinished-input/active-operation guards and full Settings backup/restore preference preservation also remain outstanding. Ticket 08 stays `ready-for-human`; the next local step is sequential x64/Rosetta fixture preparation and installed acceptance.
