# 06: Quiet ready-update notifications

**What to build:** A ready update becomes discoverable through a Settings badge and a non-modal notice offering the working "Restart to update" action. Dismissing the notice suppresses repeated reminders for that version without hiding the pending update.

**Blocked by:** [04: Safe Restart to update](04-safe-restart-to-update.md).

Status: resolved

- [x] A verified ready update displays a quiet badge on Settings and a non-modal notice with "Restart to update."
- [x] Download progress remains inside Updates; routine checks and downloads do not interrupt users with modal notices.
- [x] The notice invokes the same guarded explicit-installation behavior as Settings, including pending-save, unfinished-input, and active-operation blockers.
- [x] Dismissing the notice is remembered for the target version across navigation and app restarts.
- [x] Dismissal leaves the Settings badge and installation action available while that version remains ready.
- [x] A later verified ready version can display its own notice; stale or invalid readiness cannot keep a misleading install notice active.
- [x] Persist per-version dismissal outside the full-backup/restore payload without changing backup contents or restore behavior.
- [x] The notice also works for explicitly downloaded manual updates; automatic-update preferences are not a prerequisite for showing readiness.
- [x] Use the existing accessible naming, keyboard, focus, and visual conventions without stealing focus from ongoing work.
- [x] Desktop integration tests cover the guarded notice action, dismissal persistence across reopening, retained Settings access, and eligibility of a later version.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- Added a non-modal, polite ready notice and accessible Settings badge. Its Restart action uses the existing guarded restart request; dismissal is stored per version in updater-owned state outside the dataset and full-backup payload.
- Focused desktop acceptance passed for manual-download notification, focus/navigation and modal behavior, guarded restart with a failed save, invalid-readiness notice removal, dismissal across a real close/reopen, retained Settings installation access, later-version eligibility, coordinator result compatibility, and the backup/restore boundary.
- `npm run build`, `npm run typecheck`, and `npm run lint` passed. No full Playwright suite, database schema, backup archive, restore, or recovery changes. Native installed-upgrade acceptance remains tracked by ticket 08.
- Merged integration `4eab8c7`, retaining ticket05 default-on scheduling, persistent manual-only preference, six-hour checks and cancellation alongside offline verified-cache handoff and per-version notice dismissal. Post-merge `npm run typecheck`, `npm run lint`, `npm run build`, and focused desktop selectors covering scheduling, notice persistence/guarded restart, invalid readiness, offline installation and backup boundaries passed (16 tests); no broad Playwright suite was run.
