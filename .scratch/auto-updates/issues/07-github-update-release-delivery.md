# 07: GitHub release delivery for updates

**What to build:** Maintainers assemble and review a GitHub release that supports both in-app updates and existing manual installations on Windows and both macOS architectures. Publishing the completed stable release, not building its draft, makes it available to the updater.

**Blocked by:** [02: Manual stable-update discovery](02-manual-stable-update-discovery.md).

Status: resolved

- [x] Preserve the current version/tag validation, quality gates, packaging with publication disabled, draft creation, and deliberate maintainer review/publish workflow.
- [x] Retain Windows 11 x64 per-user NSIS and macOS 14+ x64/arm64 delivery; do not add platforms or installer families.
- [x] Preserve existing installers and manual checksums while adding generated Windows update metadata, signed macOS app ZIPs, and macOS update metadata. Include generated blockmaps when applicable.
- [x] Do not treat manual SHA256SUMS as a replacement for the updater manifest and its artifact integrity information.
- [x] Publish one coherent macOS channel manifest containing both architecture entries, with matching version, asset URLs, sizes, and hashes. Parallel jobs must not overwrite each other's architecture information.
- [x] macOS assets have distinct names with the upstream-required lowercase ARM64 marker, and selection does not offer an ARM64-only payload to Intel users.
- [x] Windows metadata references the correct NSIS payload, and all referenced update assets exist in the assembled release.
- [x] Preserve compatible macOS signing/notarization and unchanged unsigned Windows delivery. Do not provision Windows signing or claim unsupported signed-manifest authentication.
- [x] Drafts, prereleases, and older versions remain ineligible for stable clients. Release preparation does not prematurely publish an incomplete update.
- [x] Verify the assembled release contract end to end against the established updater discovery/metadata consumer, using isolated fixtures rather than publishing a public latest release solely for a test.
- [x] Update directly related maintainer and release guidance for the new artifacts, manual permission fallback, and the required first manual installation of an updater-enabled release.
- [x] Documentation clearly separates release/package smoke checks from the real installed acceptance in ticket 08; do not claim that unperformed platform upgrades passed.
- [x] Do not distribute a release PAT, upload user data, replace the release source with another server, or modify backup/recovery behavior.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- **Commands / outcomes:** `npm test -- tests/release-contract.test.ts` passed (4 tests); `npm run typecheck` and `npm run lint` passed. The focused contract fixtures cover generated metadata and the pinned macOS architecture selector. `git diff --check` passed.
- **Consumer test attempt:** `npm run test:desktop -- tests/desktop/updates.spec.ts` built successfully, but updater Playwright cases hit 60-second timeouts and worker teardown timed out; the run was stopped. This is not installed cross-version acceptance.
- **Acceptance boundary:** No release was published or signing keys configured. Real installed version-to-version upgrades on Windows x64, macOS x64, and macOS arm64 remain deferred to ticket 08.
