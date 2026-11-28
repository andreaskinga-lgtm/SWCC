# 06: Quiet ready-update notifications

**What to build:** A ready update becomes discoverable through a Settings badge and a non-modal notice offering the working "Restart to update" action. Dismissing the notice suppresses repeated reminders for that version without hiding the pending update.

**Blocked by:** [04: Safe Restart to update](04-safe-restart-to-update.md).

Status: ready-for-agent

- [ ] A verified ready update displays a quiet badge on Settings and a non-modal notice with "Restart to update."
- [ ] Download progress remains inside Updates; routine checks and downloads do not interrupt users with modal notices.
- [ ] The notice invokes the same guarded explicit-installation behavior as Settings, including pending-save, unfinished-input, and active-operation blockers.
- [ ] Dismissing the notice is remembered for the target version across navigation and app restarts.
- [ ] Dismissal leaves the Settings badge and installation action available while that version remains ready.
- [ ] A later verified ready version can display its own notice; stale or invalid readiness cannot keep a misleading install notice active.
- [ ] Persist per-version dismissal outside the full-backup/restore payload without changing backup contents or restore behavior.
- [ ] The notice also works for explicitly downloaded manual updates; automatic-update preferences are not a prerequisite for showing readiness.
- [ ] Use the existing accessible naming, keyboard, focus, and visual conventions without stealing focus from ongoing work.
- [ ] Desktop integration tests cover the guarded notice action, dismissal persistence across reopening, retained Settings access, and eligibility of a later version.

Source: [Automatic updates and Settings spec](../spec.md).
