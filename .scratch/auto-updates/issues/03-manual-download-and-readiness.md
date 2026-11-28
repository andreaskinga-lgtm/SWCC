# 03: Manual downloads and persistent update readiness

**What to build:** After finding an update, users explicitly download it, see meaningful progress and errors, and retain a verified ready update when they reopen the app. Downloading alone never installs the update.

**Blocked by:** [02: Manual stable-update discovery](02-manual-stable-update-discovery.md).

Status: ready-for-agent

- [ ] An available update offers an explicit "Download update" action; checking in the manual flow does not imply download consent.
- [ ] Download progress, interruption, failure, and verified completion are visible in Settings through the real desktop bridge.
- [ ] Use the upstream updater's supported artifact integrity checks. A partial download, integrity mismatch, or stale completion event cannot produce an installable ready state.
- [ ] A verified complete update remains discoverable across reopening the app without requiring an unnecessary repeat download.
- [ ] Missing, incompatible, partial, or invalid cached artifacts produce an accurate actionable state rather than a success-shaped ready result.
- [ ] Keep app-owned readiness/cache state outside the full-backup/restore payload; do not alter the application database schema, archive contents, or restore behavior.
- [ ] Do not rely on unsigned Windows publisher authentication or manifest-signing features unavailable in the chosen updater version. Do not add a blanket verification bypass.
- [ ] Ordinary exit and a later ordinary launch leave the update uninstalled. A ready state does not imply installation consent.
- [ ] Download failures leave the app usable and offer an explicit retry without tight automatic retry loops.
- [ ] Desktop integration tests cover explicit download, progress, interrupted and invalid payloads, persisted readiness, invalid cache state, and exit without installation, using the real bridge and controlled external updater.

Source: [Automatic updates and Settings spec](../spec.md).
