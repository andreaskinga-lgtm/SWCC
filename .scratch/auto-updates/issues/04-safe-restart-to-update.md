# 04: Safe Restart to update

**What to build:** A user with a ready update can deliberately choose "Restart to update." The app preserves work and respects active operations before handing off to the installer, or explains why restarting is currently unsafe. Installation restrictions have a clear manual-install path.

**Blocked by:** [03: Manual downloads and persistent update readiness](03-manual-download-and-readiness.md).

Status: ready-for-agent

- [ ] A verified ready update offers a working "Restart to update" action in Settings; this explicit request is the only app-controlled installation trigger.
- [ ] Reuse the existing renderer save-flush and main-process close/operation safeguards rather than adding a competing shutdown flow.
- [ ] Pending draft and review saves finish, and relevant in-flight mutations are accounted for, before installation is requested.
- [ ] Save failures block restart, preserve visible input, and provide a clear explanation rather than discarding work.
- [ ] Unsubmitted activity/goal dialog input blocks an update restart until the user deliberately finishes or dismisses it; do not silently submit, discard, or broadly redesign dialog autosave.
- [ ] Active backup, export, or restore work blocks an update restart without interrupting the operation.
- [ ] Resolving a blocker does not trigger a queued restart. The user must request installation again.
- [ ] Ordinary exit, OS close, and ordinary relaunch do not install a ready update, including through macOS native staging behavior.
- [ ] If location, read-only volume, or permissions prevent updating an installed copy, explain the restriction and provide the matching release installer without permission bypasses or privilege-escalation workarounds.
- [ ] Preserve the established app identity and storage location. Do not introduce automatic pre-update backups, migration backups, backup cleanup, automatic restoration, or application rollback.
- [ ] Desktop integration tests verify successful flush before handoff, failed saves, unsubmitted input, conflicting operations, no queued restart, and explicit-only installation. Native installation and permission claims are also verified by ticket 08.

Source: [Automatic updates and Settings spec](../spec.md).
