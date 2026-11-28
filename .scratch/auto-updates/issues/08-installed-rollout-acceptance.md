# 08: Installed rollout and cross-platform acceptance

**What to build:** Demonstrate that existing users can manually install the first updater-enabled release and then perform a real in-app version-to-version update on every supported target, preserving their data and the agreed consent, preference, and backup boundaries.

**Blocked by:** [05: Automatic updates and persistent opt-out](05-automatic-updates-and-opt-out.md), [06: Quiet ready-update notifications](06-quiet-ready-update-notifications.md), [07: GitHub release delivery for updates](07-github-update-release-delivery.md).

Status: ready-for-agent

- [ ] Perform and record actual installed acceptance on Windows x64, macOS Intel x64, and macOS Apple Silicon arm64. Mocked updater events or unpackaged/package smoke tests alone cannot satisfy this ticket.
- [ ] Use isolated datasets, owned test installations, and controlled release artifacts/feed. Do not use a user's real data, publish a public latest release solely for testing, or ship an alternate production feed just to make tests pass.
- [ ] Verify manual bootstrap from an existing release without an updater to the first updater-enabled build, then an actual in-app update between updater-enabled versions.
- [ ] Verify the installed version changes to the intended newer stable release and that each platform receives a compatible payload from the assembled metadata.
- [ ] Verify that existing years, managed evidence, selected data, app identity, and stable storage location are preserved through installed upgrades.
- [ ] With a ready update, ordinary exit and ordinary relaunch leave the installed version unchanged. Verify the actual macOS native behavior, not only an application-level flag.
- [ ] Explicit "Restart to update" succeeds in supported installations after save/operation guards complete. Failed saves, unfinished input, and active operations preserve work and do not queue a later restart.
- [ ] Verify automatic discovery/download and the explicit manual check/download/install flow, including persistent opt-out, cancellation, retained completed updates, and per-version notice dismissal across reopening.
- [ ] Verify realistic installation ownership/permissions and the manual-install guidance for a read-only macOS disk image. Do not promise universally warning-free unsigned Windows installation.
- [ ] Existing full-backup and restore behavior passes regression checks through Settings, including contents, dialogs, preview, confirmations, status, cancellation, and protective recovery.
- [ ] A real full-backup restore leaves installation-level updater preferences and notice dismissal unchanged.
- [ ] No automatic pre-update backup, new retention/cleanup, migration backup, automatic rollback, or new recovery behavior is observed.
- [ ] Simulate main-process update network failures and invalid downloads at the actual updater boundary; setting the renderer browser context offline alone is not sufficient evidence.
- [ ] Run the directly relevant existing checks and integration tests. Record per-platform outcomes and any genuine limitations explicitly; do not mark this ticket complete while required installed acceptance remains unperformed.
- [ ] Preserve the statuses and content of the parent spec and pre-existing delivery issues; this ticket records its own evidence without closing unrelated parent work.

Source: [Automatic updates and Settings spec](../spec.md).
