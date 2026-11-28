# 07: GitHub release delivery for updates

**What to build:** Maintainers assemble and review a GitHub release that supports both in-app updates and existing manual installations on Windows and both macOS architectures. Publishing the completed stable release, not building its draft, makes it available to the updater.

**Blocked by:** [02: Manual stable-update discovery](02-manual-stable-update-discovery.md).

Status: ready-for-agent

- [ ] Preserve the current version/tag validation, quality gates, packaging with publication disabled, draft creation, and deliberate maintainer review/publish workflow.
- [ ] Retain Windows 11 x64 per-user NSIS and macOS 14+ x64/arm64 delivery; do not add platforms or installer families.
- [ ] Preserve existing installers and manual checksums while adding generated Windows update metadata, signed macOS app ZIPs, and macOS update metadata. Include generated blockmaps when applicable.
- [ ] Do not treat manual SHA256SUMS as a replacement for the updater manifest and its artifact integrity information.
- [ ] Publish one coherent macOS channel manifest containing both architecture entries, with matching version, asset URLs, sizes, and hashes. Parallel jobs must not overwrite each other's architecture information.
- [ ] macOS assets have distinct names with the upstream-required lowercase ARM64 marker, and selection does not offer an ARM64-only payload to Intel users.
- [ ] Windows metadata references the correct NSIS payload, and all referenced update assets exist in the assembled release.
- [ ] Preserve compatible macOS signing/notarization and unchanged unsigned Windows delivery. Do not provision Windows signing or claim unsupported signed-manifest authentication.
- [ ] Drafts, prereleases, and older versions remain ineligible for stable clients. Release preparation does not prematurely publish an incomplete update.
- [ ] Verify the assembled release contract end to end against the established updater discovery/metadata consumer, using isolated fixtures rather than publishing a public latest release solely for a test.
- [ ] Update directly related maintainer and release guidance for the new artifacts, manual permission fallback, and the required first manual installation of an updater-enabled release.
- [ ] Documentation clearly separates release/package smoke checks from the real installed acceptance in ticket 08; do not claim that unperformed platform upgrades passed.
- [ ] Do not distribute a release PAT, upload user data, replace the release source with another server, or modify backup/recovery behavior.

Source: [Automatic updates and Settings spec](../spec.md).
