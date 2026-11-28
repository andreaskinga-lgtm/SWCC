# 03: Manual downloads and persistent update readiness

**What to build:** After finding an update, users explicitly download it, see meaningful progress and errors, and retain a verified ready update when they reopen the app. Downloading alone never installs the update.

**Blocked by:** [02: Manual stable-update discovery](02-manual-stable-update-discovery.md).

Status: resolved

- [x] An available update offers an explicit "Download update" action; checking in the manual flow does not imply download consent.
- [x] Download progress, interruption, failure, and verified completion are visible in Settings through the real desktop bridge.
- [x] Use the upstream updater's supported artifact integrity checks. A partial download, integrity mismatch, or stale completion event cannot produce an installable ready state.
- [x] A verified complete update remains discoverable across reopening the app without requiring an unnecessary repeat download.
- [x] Missing, incompatible, partial, or invalid cached artifacts produce an accurate actionable state rather than a success-shaped ready result.
- [x] Keep app-owned readiness/cache state outside the full-backup/restore payload; do not alter the application database schema, archive contents, or restore behavior.
- [x] Do not rely on unsigned Windows publisher authentication or manifest-signing features unavailable in the chosen updater version. Do not add a blanket verification bypass.
- [x] Ordinary exit and a later ordinary launch leave the update uninstalled. A ready state does not imply installation consent.
- [x] Download failures leave the app usable and offer an explicit retry without tight automatic retry loops.
- [x] Desktop integration tests cover explicit download, progress, interrupted and invalid payloads, persisted readiness, invalid cache state, and exit without installation, using the real bridge and controlled external updater.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

### 2026-11-28 — Implementation and focused acceptance

- Implemented only ticket 03 on `agents/auto-updates-ticket-03-be148a21`, after merging integration `235d56b` (ticket 02 and the focused-validation/teardown policy). Reused the existing main-process coordinator and controlled external-updater module; extended the typed main/preload/Settings flow with explicit download and cancellation.
- Download completion is authoritative only after the upstream download promise succeeds and the returned artifact passes SHA-512/size checks against release metadata. Cancelled operations, stale completion events, interrupted downloads, and corrupt payloads cannot become ready. Errors offer an explicit retry; duplicate download requests coalesce and competing checks are refused.
- Readiness is atomically recorded in `<storage root>/updates/ready.json`, outside the backed-up dataset. Startup verifies newer stable version, running platform/architecture, regular-file existence, size, and checksum without checking or downloading online. Invalid records/files are actionable failures. A real full backup excludes readiness/cache state, and real dataset replacement plus reopening preserves it.
- `autoInstallOnAppQuit` remains disabled before checks/downloads. The same external seam additionally exercises actual electron-updater 6.8.12 `MacUpdater` with its real Electron transport, isolated files, and observed native calls: valid downloads configure the local feed but never invoke native checking/staging or installation on ordinary exit; upstream checksum mismatches are rejected.
- Red → green was observed for explicit download/progress, invalid-payload rejection, persistent readiness, and cancellation/late completion. Acceptance: `npm run build`; `npx playwright test tests/desktop/updates.spec.ts tests/desktop/settings.spec.ts tests/desktop/backup.spec.ts tests/desktop/restore.spec.ts --grep 'updates.spec|settings.spec|C backup screen creates|actual protective ZIP progress'` — **25 passed**. `npm run typecheck`, `npm run lint`, and `git diff --check` passed. No broad Playwright suite was run. Teardown uses `closeDesktop`; explicit in-test ordinary closes remain real.
- Dependencies were restored only after baseline typecheck failed with `tsc: command not found`; no manifests or lockfile changed. No installation action, scheduling/preferences, or notification work was added.
- No ticket-03 implementation blocker remains. Real installed Windows x64/macOS x64/macOS arm64 version-to-version upgrades remain unperformed platform acceptance, not established by these tests; retain that release/installation acceptance gate.
