# 05: Automatic updates and persistent opt-out

**What to build:** Users receive background checks and downloads by default while SWCC is open, and can switch to a persistent manual-only mode. Disabling automatic updates takes effect immediately without discarding an already completed update or changing backup/restore behavior.

**Blocked by:** [03: Manual downloads and persistent update readiness](03-manual-download-and-readiness.md).

Status: resolved

- [x] Automatic updates are enabled when no preference has been saved, with a clear Settings control for switching to manual-only mode.
- [x] With automatic updates enabled, perform a non-blocking check shortly after usable startup and every six hours while the app remains open.
- [x] A newer eligible stable release found in automatic mode downloads in the background using the established download/readiness flow.
- [x] Do not overlap checks or downloads, and do not add an updater process that runs after SWCC closes.
- [x] Disabling automatic updates stops future scheduled checks and cancels an active download. Cancellation cannot be undone by a stale event, scheduled task, or automatic retry.
- [x] An already verified complete update remains available for explicit installation after automatic updates are disabled.
- [x] In manual-only mode, "Check for updates" only checks; "Download update" and "Restart to update" remain separate explicit actions.
- [x] The preference persists across app restarts, applies across all years on this installation, and remains unchanged by full-backup restore.
- [x] Store the preference outside the backup/restore payload without changing the application database schema, archive format, or existing recovery behavior.
- [x] Network/check/download failures leave normal app use unaffected. Automatic mode can retry on a later scheduled check; manual mode never silently resumes background activity.
- [x] Tests measure behavior with a controlled clock: a startup check, no periodic check before six hours, a check at six hours, no overlap, and no activity after exit. Asserting an interval constant is not sufficient.
- [x] Desktop integration tests cover default-on behavior, persisted manual-only mode, no automatic traffic when disabled, cancellation races, completed-update retention, and unchanged preferences after a real restore.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- Implemented default-on scheduling after the renderer becomes usable, six-hour checks, background download through the existing coordinator, and atomic installation-wide preference persistence at `<storage root>/updates/preferences.json`. Manual-only checks remain check-only; disabling automatic mode cancels an active download and invalidates stale completion/retry paths without deleting a verified update.
- TDD red: `npm run build && ./node_modules/.bin/playwright test tests/desktop/updates.spec.ts --grep "automatic updates are enabled by default"` failed because the Settings control did not exist; the focused test passed after implementation.
- `npm ci --no-audit --no-fund` — installed locked dependencies after the missing Playwright runner failure.
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run build` — passed (Vite reports the existing large-chunk advisory).
- `./node_modules/.bin/playwright test tests/desktop/updates.spec.ts --grep "automatic updates are enabled by default|automatic mode checks and downloads|turning off automatic updates|automatic download failures retry|disabling automatic updates retains|automatic checks wait six hours|checking discovers a newer stable release|explicit download shows progress|cancelling a download|bridge coalesces downloads|full backup and dataset replacement|coalesces concurrent update checks|reports check failures"` — 13 passed using the real Electron/main-process boundary and controlled updater clock. Covered startup/download, six-hour threshold/no overlap/shutdown, opt-out persistence and no background traffic, cancellation/late completion, ready retention, retry, manual check-only behavior, and real full-backup/restore preference preservation.
- Broad Playwright and installed-upgrade acceptance were not run; no installer behavior is claimed.
- Merged integration `06326aa`; resolved the updater maintainer-guidance conflict while preserving both automatic-update and release-delivery instructions.
- `npm ci --no-audit --no-fund` — passed after the integration manifest update.
- Post-merge `npm run typecheck`, `npm run lint`, and `npm run build` — passed (the build reports the existing large-chunk advisory).
- `npm test -- tests/release-contract.test.ts` — 4 passed.
- `./node_modules/.bin/playwright test tests/desktop/updates.spec.ts --grep "checking discovers a newer stable release|automatic updates are enabled by default|automatic checks wait six hours|turning off automatic updates|full backup and dataset replacement" --timeout=10000` — 5 focused tests passed after the integration merge.
- Merged latest integration `24fd899` with ticket04's guarded restart while retaining ticket05 scheduling/preferences; ordinary close/reopen and native macOS staging remain explicit-consent-only. Ticket06 notices were not part of that merge.
- Post-merge `npm run typecheck`, `npm run lint`, and `npm run build` — passed (the build reports the existing large-chunk advisory).
- `./node_modules/.bin/playwright test tests/desktop/updates.spec.ts --grep "automatic updates are enabled by default|automatic mode checks and downloads|turning off automatic updates cancels|automatic checks wait six hours|checking discovers a newer stable release|full backup and dataset replacement|Restart to update explicitly|a native permission failure|an unfinished .* blocks restart|explicit restart flushes pending draft|failed .* saves block restart|active .* work blocks restart|restart drains a relevant in-flight evidence mutation|a payload corrupted after readiness|the real macOS updater downloads and verifies|the real macOS updater stages and hands off" --timeout=10000 --reporter=line` — 22 passed, covering automatic scheduling/opt-out, restore preference preservation, safe restart blockers, and explicit-only native install behavior. A pre-build attempt hit stale `dist` assets; the build and rerun passed.
- Merged cache-correction integration `aa85572`; preserved ticket05's automatic schedule and installation preference while retaining version-2 verified release metadata, offline public-provider cache preparation, no-ready behavior for invalid/unpreparable caches, and explicit-only native staging. Per-version notice/dismissal behavior was not included at that merge.
- Post-cache-correction `npm run typecheck`, `npm run lint`, and `npm run build` — passed (the build reports the existing large-chunk advisory).
- `./node_modules/.bin/playwright test tests/desktop/updates.spec.ts --grep "automatic updates are enabled by default|automatic mode checks and downloads|turning off automatic updates cancels|automatic checks wait six hours|checking discovers a newer stable release|full backup and dataset replacement|Restart to update explicitly|a native permission failure|explicit restart flushes pending draft and review input|a verified update survives ordinary exit and reopening offline|the real macOS updater downloads and verifies without staging|the real macOS updater stages and hands off|the real macOS upstream restores a verified ready update|the real upstream rejects missing cached|the real macOS updater rejects an upstream checksum mismatch" --timeout=10000 --reporter=line` — 16 focused tests passed, including offline reopen, ordinary exit, explicit native handoff, and missing-cache metadata/receipt regressions. No broad suite was run.
- Fast-forwarded to integration `609ba00`, which brings ticket06's notice/dismissal behavior onto the shared updater; ticket05's schedule and installation-wide preference remain unchanged. Post-merge typecheck, lint, build, and the focused default-on/persisted manual-only desktop test passed. No ticket08 installed/native acceptance launch was run.
