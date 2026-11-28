# 04: Safe Restart to update

**What to build:** A user with a ready update can deliberately choose "Restart to update." The app preserves work and respects active operations before handing off to the installer, or explains why restarting is currently unsafe. Installation restrictions have a clear manual-install path.

**Blocked by:** [03: Manual downloads and persistent update readiness](03-manual-download-and-readiness.md).

Status: resolved

- [x] A verified ready update offers a working "Restart to update" action in Settings; this explicit request is the only app-controlled installation trigger.
- [x] Reuse the existing renderer save-flush and main-process close/operation safeguards rather than adding a competing shutdown flow.
- [x] Pending draft and review saves finish, and relevant in-flight mutations are accounted for, before installation is requested.
- [x] Save failures block restart, preserve visible input, and provide a clear explanation rather than discarding work.
- [x] Unsubmitted activity/goal dialog input blocks an update restart until the user deliberately finishes or dismisses it; do not silently submit, discard, or broadly redesign dialog autosave.
- [x] Active backup, export, or restore work blocks an update restart without interrupting the operation.
- [x] Resolving a blocker does not trigger a queued restart. The user must request installation again.
- [x] Ordinary exit, OS close, and ordinary relaunch do not install a ready update, including through macOS native staging behavior.
- [x] If location, read-only volume, or permissions prevent updating an installed copy, explain the restriction and provide the matching release installer without permission bypasses or privilege-escalation workarounds.
- [x] Preserve the established app identity and storage location. Do not introduce automatic pre-update backups, migration backups, backup cleanup, automatic restoration, or application rollback.
- [x] Desktop integration tests verify successful flush before handoff, failed saves, unsubmitted input, conflicting operations, no queued restart, and explicit-only installation. Native installation and permission claims are also verified by ticket 08.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- Implemented through the existing updater coordinator, preload bridge, renderer flush, and main close/operation guards. Verified Settings handoff, retained draft/review/dialog input, drained evidence writes (including failures), backup/Forms/portfolio/restore blockers, fresh consent, cache revalidation, ordinary exit/reopening, upstream macOS staging, and native-error installer guidance.
- Checks: 39 focused desktop cases, 4 directly affected unit cases, production build, typecheck, lint, and whitespace checks passed on macOS arm64. Dependencies restored only after the missing `tsc` failure. No full Playwright suite or backup/recovery/schema changes.
- Real installed upgrades and native permission acceptance remain ticket 08; controlled/upstream staging tests do not certify installation. A fresh provider re-arms cached readiness only after consent; unavailable release metadata yields manual-install guidance rather than an unverified handoff.
- Merged latest integration `06326aa` (ticket 07 release metadata/packaging), preserving both maintainer-document intents. After restoring the changed dependency manifest, 20 impacted desktop cases, 7 focused unit/release cases, typecheck, lint, production build, and whitespace checks passed. No full desktop suite was rerun.
- Correction: the original reopened handoff incorrectly depended on fresh release metadata. That gap is fixed, not deferred to ticket 08. Version-2 receipts persist the verified release metadata; the public exported `Provider`/`setFeedURL({ provider: 'custom', updateProvider })` seam prepares upstream's existing cache locally before showing ready, then restores the fixed GitHub source. No private fields, source patches, arbitrary network feed, or disabled verification are used in production.
- The real macOS upstream regression recreates the app/provider twice with release transport blocked, confirms ordinary offline exit never stages/installs, then explicitly hands the existing payload through upstream's authenticated native loopback feed with no repeat release requests/bytes. Missing upstream cache receipts or saved release metadata fail locally and never appear ready. `real macOS upstream restores…` was red before the fix and is green; both missing-cache cases pass.
- Correction checks on integration `24fd899`: 17 focused updater/cache regressions passed; final three real-upstream offline/cache cases, build, typecheck, lint, and whitespace checks passed again after using the public root `Provider` export. No new dependencies or broad suites. Actual OS installer execution/version change remains separate installed acceptance; reopened offline handoff no longer depends on GitHub availability.
