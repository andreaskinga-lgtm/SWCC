# 02: Manual stable-update discovery

**What to build:** Users see their current app version in Settings and explicitly check for a newer compatible stable release. The result accurately distinguishes an available update, no newer release, a failed check, and an installation where checking is unavailable.

**Blocked by:** [01: Settings page and Backup & Restore relocation](01-settings-and-backup-restore.md).

Status: ready-for-agent

- [ ] Updates shows the running app version and a working "Check for updates" action through the real preload/main-process boundary.
- [ ] Use a compatible upstream updater and the existing public GitHub release source. The version-matched candidate identified in the spec does not require an unrelated Electron or build-tool upgrade.
- [ ] Configure the packaged app's release provider so it can consume the existing GitHub source when release metadata is supplied.
- [ ] Only published stable versions newer than the running app are eligible; drafts, prereleases, downgrades, and incompatible artifacts are not offered.
- [ ] At this slice, discovery does not start a download or installation. Automatic behavior arrives in ticket 05.
- [ ] Disable automatic installation on ordinary exit before any updater check or download. This policy must also prevent premature native staging on macOS.
- [ ] Checking, available, no-newer-release, failure, and unavailable-development-build states are accurate and actionable; a rejected check is not reported as "up to date."
- [ ] Concurrent requests do not create overlapping checks, and update failures do not prevent normal app use.
- [ ] Update operations use the existing typed result/error and subscription-cleanup conventions. Release traffic does not upload years, evidence, archives, or credentials.
- [ ] Desktop integration tests use the existing Electron harness and real bridge, controlling only the external updater dependency or transport. Cover newer stable discovery, ineligible releases, check failure, and development unavailability.

Source: [Automatic updates and Settings spec](../spec.md).
