# 02: Manual stable-update discovery

**What to build:** Users see their current app version in Settings and explicitly check for a newer compatible stable release. The result accurately distinguishes an available update, no newer release, a failed check, and an installation where checking is unavailable.

**Blocked by:** [01: Settings page and Backup & Restore relocation](01-settings-and-backup-restore.md).

Status: resolved

- [x] Updates shows the running app version and a working "Check for updates" action through the real preload/main-process boundary.
- [x] Use a compatible upstream updater and the existing public GitHub release source. The version-matched candidate identified in the spec does not require an unrelated Electron or build-tool upgrade.
- [x] Configure the packaged app's release provider so it can consume the existing GitHub source when release metadata is supplied.
- [x] Only published stable versions newer than the running app are eligible; drafts, prereleases, downgrades, and incompatible artifacts are not offered.
- [x] At this slice, discovery does not start a download or installation. Automatic behavior arrives in ticket 05.
- [x] Disable automatic installation on ordinary exit before any updater check or download. This policy must also prevent premature native staging on macOS.
- [x] Checking, available, no-newer-release, failure, and unavailable-development-build states are accurate and actionable; a rejected check is not reported as "up to date."
- [x] Concurrent requests do not create overlapping checks, and update failures do not prevent normal app use.
- [x] Update operations use the existing typed result/error and subscription-cleanup conventions. Release traffic does not upload years, evidence, archives, or credentials.
- [x] Desktop integration tests use the existing Electron harness and real bridge, controlling only the external updater dependency or transport. Cover newer stable discovery, ineligible releases, check failure, and development unavailability.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- 2026-11-28: Added electron-updater 6.8.12 with the GitHub release provider, manual check states through the real preload/main bridge, and the current-version Settings UI. `npm run typecheck` and `npm run lint` passed. `npm run test:desktop -- tests/desktop/updates.spec.ts tests/desktop/settings.spec.ts` passed (9 tests). Checks do not download or install; real installed upgrades remain separate acceptance.
- **2026-11-28 — review correction:** the earlier "incompatible artifact" case only mocked upstream unavailability; it did not establish compatible discovery. Upstream announces availability before resolving files. Discovery now validates actual metadata with upstream's macOS architecture filter/file selector, excludes ARM64-only payloads on Intel, preserves Rosetta ARM64 preference and x64-only fallback, and shares that selection with download/cache verification. Windows is limited to the existing x64 full NSIS release contract; invalid integrity metadata fails checking. Intel manual/automatic gating, Windows wrong-architecture and invalid-metadata regressions were red before correction; real Electron/upstream combined-manifest, x64-fallback and DMG-only automatic cases pass. Final combined review checks: 13 focused unit/release tests and 17 desktop selectors passed, 1 installed skip; types/lint/build passed. Work is on `agents/auto-updates-review-fixes-be148a21`, based on `2144251` and merged with `8b263b1`. No native Intel or installed acceptance is claimed.
