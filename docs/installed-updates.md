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

Run sequentially, never alongside focus-sensitive desktop tests. On Apple Silicon the x64 run exercises Rosetta; record that distinction rather than claiming physical Intel-machine acceptance. Each build command has a 180-second bound and terminates its owned subprocess tree on timeout; the signing probe has a 30-second bound. The installed scenario has a four-minute bound. If a build fails, remove only its owned incomplete fixture directory before retrying.

Both architectures must be prepared before testing. The existing `release-contract.mjs` assembler validates one manifest containing the two generated ZIP payloads and matching DMGs. The actual upstream updater must choose the compatible payload; the fixture server will not serve the other architecture's ZIP. No public GitHub fixture release is created.

### Isolation and verification

- All installers, copied applications, datasets, output files and updater download caches are under `.work/installed-updates/`. Never point the harness at `/Applications/SWCC.app` or existing user storage.
- Only generated test applications use a signed isolation entry point. It pins `--user-data-dir`, app-data and HOME paths even after a native relaunch loses command-line arguments, and blocks non-loopback HTTP requests. Production source, feed and storage rules are unchanged.
- The test bundle identifier is `org.swcc.desktop.installed-acceptance`, constant across the three versions, avoiding production Squirrel identity/state. This is not proof of the production bundle-identity contract.
- Versions `0.2.0`, `0.2.1` and `0.2.2`, local feed configuration, disabled notarization and disabled timestamping exist only in generated test build inputs. No production version/signing setting is edited. Native signature checks and upstream payload/cache integrity verification remain enabled.
- Bootstrap uses the historical no-updater source commit `7310911494293e81f628669332d45b00e8451418`, locally packaged with the isolation entry point. It is not an official downloaded previous-release acceptance result.
- Native relaunch process markers are confined to owned storage and used for specific-PID teardown. Ordinary exit/reopen assertions use the real application close guards, never `closeDesktop`.

### What the scenario measures

The opt-in test creates two years and managed evidence in the no-updater application, manually replaces that owned installation with the first updater build, and requests a real native version-to-version update. It checks the installed bundle version before/after ordinary exits and after explicit consent, running version/architecture/storage, preserved records/selection, original evidence bytes after deleting their source, native post-install launch and code-signature verification.

It also exercises main-process HTTP failures, invalid payloads, cancellation, manual check-only behavior, automatic discovery/download, retained readiness/opt-out/dismissal across reopening, and refusal to update a genuinely read-only mounted DMG with matching manual-install guidance. Evidence is attached as `installed-evidence` in the Playwright result. A missing fixture skips the test; **a skip is not installed acceptance**.

Shared `closeDesktop` is teardown only. The test cleans its owned running installation/data/home/output and mounts; prepared build inputs/installers remain reusable until explicitly removed:

```sh
rm -rf .work/installed-updates
```

## Unmet platform acceptance

On November 28, 2026, macOS 26.6.2 arm64 packaging reached electron-builder's real codesign step, which stalled for approximately four minutes and was stopped with its process tree. A separate timestamp-free `/usr/bin/codesign` probe timed out after 30 seconds. Both architecture-specific preparation commands subsequently failed the same bounded preflight with `ETIMEDOUT`. One Developer ID Application identity was enumerated, but signing usability was not established; no identity/private-key details were printed. No signed installer completed and no installed application was launched.

The host successfully executed `arch -x86_64 /usr/bin/true`, but this does not demonstrate an x64 app installation or update. No Windows/Wine/QEMU environment or notarization credentials were available. Native arm64, native/translated x64, official previous-release bootstrap, notarized/Gatekeeper acceptance, physical Intel and Windows installed upgrades remain unperformed.

Unlock the interactive console and manually authorize existing local keychain signing, then repeat the commands above. Separately run the actual release-signed/notarized artifacts, preserving isolation, and use an available Windows 11 x64 environment with owned per-user NSIS installs. Do not introduce verification bypasses, production alternate feeds, credentials, or public test releases to work around these gaps.

Before resolving ticket 08, also record installed save-failure/unfinished-input/active-operation guards with fresh consent, full Settings backup/restore regression and preference/dismissal preservation through real restore, absence of new automatic backup/recovery behavior, and production identity/storage preservation. Existing deterministic tests cover these application boundaries but cannot substitute for missing installed evidence.

The parent integration checkpoint reported 197 unit tests passing and 132 desktop passes, 13 real-reader failures on the locked console, and two environment-specific skips. All updater cases passed, including upstream offline-cache tests. The locked-console reader failures are not updater evidence; neither focus guards nor production recovery behavior were changed.
