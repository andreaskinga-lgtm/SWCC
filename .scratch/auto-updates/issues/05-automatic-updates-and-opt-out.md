# 05: Automatic updates and persistent opt-out

**What to build:** Users receive background checks and downloads by default while SWCC is open, and can switch to a persistent manual-only mode. Disabling automatic updates takes effect immediately without discarding an already completed update or changing backup/restore behavior.

**Blocked by:** [03: Manual downloads and persistent update readiness](03-manual-download-and-readiness.md).

Status: ready-for-agent

- [ ] Automatic updates are enabled when no preference has been saved, with a clear Settings control for switching to manual-only mode.
- [ ] With automatic updates enabled, perform a non-blocking check shortly after usable startup and every six hours while the app remains open.
- [ ] A newer eligible stable release found in automatic mode downloads in the background using the established download/readiness flow.
- [ ] Do not overlap checks or downloads, and do not add an updater process that runs after SWCC closes.
- [ ] Disabling automatic updates stops future scheduled checks and cancels an active download. Cancellation cannot be undone by a stale event, scheduled task, or automatic retry.
- [ ] An already verified complete update remains available for explicit installation after automatic updates are disabled.
- [ ] In manual-only mode, "Check for updates" only checks; "Download update" and "Restart to update" remain separate explicit actions.
- [ ] The preference persists across app restarts, applies across all years on this installation, and remains unchanged by full-backup restore.
- [ ] Store the preference outside the backup/restore payload without changing the application database schema, archive format, or existing recovery behavior.
- [ ] Network/check/download failures leave normal app use unaffected. Automatic mode can retry on a later scheduled check; manual mode never silently resumes background activity.
- [ ] Tests measure behavior with a controlled clock: a startup check, no periodic check before six hours, a check at six hours, no overlap, and no activity after exit. Asserting an interval constant is not sufficient.
- [ ] Desktop integration tests cover default-on behavior, persisted manual-only mode, no automatic traffic when disabled, cancellation races, completed-update retention, and unchanged preferences after a real restore.

Source: [Automatic updates and Settings spec](../spec.md).
