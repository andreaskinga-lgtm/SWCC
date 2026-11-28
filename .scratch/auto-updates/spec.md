# Automatic updates and Settings

Status: ready-for-agent

## Problem Statement

SWCC users currently have to find a newer release, download the correct installer, and replace the installed app themselves. The app cannot check for updates or prepare an update for installation. Users want the familiar experience of an update downloading quietly in the background, followed by a single, deliberate "Restart to update" action.

The app also needs a home for update preferences and status. Its existing bottom-left Backup & Restore entry can become a Settings entry, with the existing backup and restore functionality presented alongside Updates.

Updating must not interrupt work, discard unfinished input, prevent offline use, or change the existing backup and recovery behavior. Maintainers should retain their current GitHub release preparation, review, and publication process.

## Solution

Introduce a normal Settings page reached through the left navigation rail. Its icon replaces the existing bottom-left Backup & Restore icon. Settings contains two sections: Updates and Backup & Restore. Selecting Settings initially opens Updates.

Automatic updates are enabled by default. While the app is running, it checks shortly after launch and every six hours, downloads newer stable releases in the background, and shows progress in Settings. A ready update produces a quiet Settings badge and a non-modal notice containing "Restart to update." Dismissing the notice suppresses further notices for that version, including after reopening the app; the badge and installation action remain available.

Installation occurs only after an explicit "Restart to update" request. Ordinary app exit or a subsequent launch must not silently install a prepared update. Before restarting, finish pending saves and refuse installation if unfinished dialog input, active operations, or save failures make restarting unsafe. Refusal explains the blocker and does not queue a later, unexpected restart.

Users can disable automatic updates. This stops automatic checks and downloads, cancels an active download, and leaves an already completed update available for explicit installation. In manual mode, "Check for updates" only checks; users separately choose "Download update" and then "Restart to update."

Backup & Restore may be visually rearranged to fit Settings, but all existing functionality remains unchanged. There are no automatic pre-update backups, new backup retention rules, or new recovery behaviors.

Updates use published stable GitHub Releases for the existing Windows x64 and macOS x64/arm64 targets. Maintainers continue to build a draft release, review it, and publish it deliberately. Packaging adds the required updater configuration, metadata, and macOS ZIP assets without replacing the existing manual installers.

## User Stories

1. As a user, I want a Settings entry in the familiar bottom-left navigation position, so that I can find app-wide controls without learning a new navigation pattern.
2. As a user, I want Settings to open as a normal page, so that it behaves like the other destinations in the app.
3. As a user, I want Updates and Backup & Restore to be clearly separated within Settings, so that I can find the operation I need.
4. As a user, I want to see my current app version, so that I know which release I am running.
5. As a user, I want automatic updates enabled initially, so that I receive updates without having to configure the app first.
6. As a user, I want the app to check shortly after launch, so that an available update can be discovered during ordinary use.
7. As a user who keeps the app open, I want checks every six hours, so that I do not have to restart the app to discover a newer release.
8. As a user, I want updates downloaded in the background, so that installing a ready update does not begin with a visit to a download website.
9. As a user, I want download progress in Settings, so that I can distinguish a progressing download from a failed or idle check.
10. As a user, I want a quiet notice when an update is ready, so that I can install it without being interrupted by a modal dialog.
11. As a user, I want "Restart to update" directly available in that notice and in Settings, so that the normal ready-update experience needs only one deliberate action.
12. As a user, I want the Settings icon to retain a ready-update badge, so that the update remains discoverable after I dismiss its notice.
13. As a user, I want dismissal remembered for the same version across app restarts, so that the app does not repeatedly nag me.
14. As a user, I want a newer ready version to be eligible for its own notice, so that dismissing an older update does not hide future updates.
15. As a user, I want installation and restart to happen only when I request them, so that an update does not interrupt my work.
16. As a user, I want closing the app normally to leave a ready update uninstalled, so that ordinary exit is not mistaken for installation consent.
17. As a user, I want reopening the app normally not to install a pending update, so that consent is not inferred from a later launch either.
18. As a user, I want pending autosaves and review progress flushed before an update restart, so that committed work is preserved.
19. As a user whose save fails, I want the update restart blocked with a clear explanation, so that unsaved work is not discarded.
20. As a user with an unfinished Add activity or Add goal dialog, I want installation to wait for me to finish or dismiss that input deliberately, so that text held only in the dialog is not silently lost.
21. As a user running a backup, export, or restore, I want an update restart blocked until that operation finishes, so that updating does not interrupt it.
22. As a user whose restart request was blocked, I want to request installation again myself, so that the app does not restart later unexpectedly.
23. As a user with limited bandwidth, I want to turn automatic updates off, so that the app performs no background checks or downloads.
24. As a user who turns automatic updates off during a download, I want that download cancelled, so that the setting takes effect immediately.
25. As a user who already has a downloaded update, I want disabling automatic updates to retain it, so that I can still install it explicitly without downloading it again.
26. As a user in manual mode, I want "Check for updates" to check without downloading, so that checking is not treated as download consent.
27. As a user in manual mode, I want an explicit "Download update" action after an update is found, so that I control bandwidth use.
28. As a user, I want update preferences to apply across all years on this installation, so that they are not tied to the currently selected year.
29. As a user, I want update preferences to survive restarting the app, so that I do not have to configure them repeatedly.
30. As a user restoring a full backup, I want my update preferences to remain unchanged, so that restoring year data does not change this installation's update policy.
31. As an offline user, I want all existing app functionality to remain usable, so that update availability is not a prerequisite for accessing my records.
32. As a user whose check or download fails, I want an accurate error and a retry action, so that a failure is not falsely reported as "up to date" or "ready."
33. As a user, I want background update failures to be unobtrusive, so that transient network problems do not repeatedly interrupt my work.
34. As a user, I want only newer stable versions offered, so that drafts, prereleases, and older versions are not installed through the updater.
35. As a user, I want an artifact compatible with my supported platform and architecture, so that I am not offered an unusable installer.
36. As a user whose installation location cannot be updated, I want a clear explanation and the matching manual installer, so that I can resolve the restriction without permission bypasses.
37. As a user, I want my existing years, evidence, and storage identity preserved across upgrades, so that updating does not create an empty replacement dataset.
38. As a user, I want the update system not to upload my year records, evidence, or archives, so that the app's local-data behavior is preserved.
39. As a user, I want no automatic pre-update full backup or new recovery workflow, so that this feature does not introduce the deferred backup functionality.
40. As a user, I want the existing full-backup operation available from Settings with the same save dialog, archive contents, progress, cancellation, and errors, so that its relocation does not change its behavior.
41. As a user, I want existing backup status to remain available, so that I can still see whether changes have been backed up.
42. As a user restoring data, I want the same preview, validation, acknowledgements, confirmations, and protective recovery behavior, so that a visual refresh does not weaken restore safeguards.
43. As a user, I want restore to continue replacing all years and managed evidence from a full backup rather than merging or importing a portfolio, so that the operation's meaning stays unchanged.
44. As a keyboard user, I want accessible Settings navigation, controls, progress, and notices, so that the new feature fits the app's existing interaction standards.
45. As an existing user, I want clear instructions to manually install the first updater-enabled release, so that I understand why my current app cannot acquire that release automatically.
46. As a maintainer, I want the existing version/tag checks and release validation retained, so that adding an updater does not weaken release discipline.
47. As a maintainer, I want a draft release to remain unavailable to users until I publish it, so that review remains the release gate.
48. As a maintainer, I want updater metadata and update payloads included alongside the current installers and checksums, so that one published release supports both in-app and manual installation.
49. As a maintainer, I want both macOS architectures represented correctly in the published update metadata, so that parallel builds do not overwrite each other's feed information.
50. As a maintainer, I want macOS signing and notarization preserved and Windows signing left unchanged, so that the feature integrates with current release capabilities.
51. As a maintainer, I want real installed version-to-version acceptance on all supported targets, so that simulated updater events are not mistaken for proof that installation works.

## Implementation Decisions

- **Settings navigation:** replace the bottom-left Backup & Restore navigation entry with Settings. Use the existing page-routing and navigation conventions, not a modal, new native window, or separate app. Provide Updates and Backup & Restore sections, with Updates initially selected.
- **Visual scope:** fit the backup and restore presentation to Settings using the existing desktop visual language. Rearranging or simplifying layout does not authorize removal of actions, previews, status information, save/open dialogs, confirmations, validation, cancellation behavior, operation guards, or recovery handling.
- **Module ownership:** add an app-level updater coordinator in the Electron main process. It owns checks, downloads, cancellation, update readiness, schedule, preference persistence, and explicit installation. The renderer owns presentation and requests operations through the preload bridge; it does not contact GitHub or invoke native installation directly.
- **Shared interface:** extend the existing typed application/preload boundary with update-state retrieval, update-state notifications, preference changes, manual checking, explicit download, cancellation, notice dismissal, and explicit restart-to-update requests. Preserve the existing result/error conventions and subscription cleanup patterns. Keep actions and events authoritative in the main process rather than independently inferred in the renderer.
- **Observable states:** distinguish checking, no newer stable release, an available update, downloading, a verified ready update, preparing an explicit restart, and failure or installation unavailability. Expose current version, candidate version where applicable, actionable progress, and error information. A check failure is not a successful no-update result; a download failure is not readiness; a blocked restart is not a queued installation.
- **Updater dependency:** use a compatible upstream Electron updater rather than writing a custom installer or patching updater source. Version-matched source investigation identified electron-updater 6.8.12 as a candidate for the existing electron-builder 26.18.1 and Electron 38.8.6 toolchain. An unrelated Electron or builder upgrade is not required by this spec.
- **Installation consent:** configure the upstream updater's install-on-exit behavior explicitly before any check or download. In particular, disable automatic installation on app quit; relying on library defaults violates the agreed policy. On macOS, avoid staging an update through native Squirrel in a way that causes normal exit to apply it without explicit consent.
- **Default and schedule:** automatic checks and downloads are enabled when no preference has been saved. Schedule a non-blocking check shortly after usable startup, then checks every six hours while the app remains open. Avoid overlapping checks or downloads. Do not add an updater process that runs while SWCC is closed.
- **Manual-only mode:** disabling automatic updates stops scheduled activity and cancels an active download. An explicit manual check in this mode does not start downloading; a separate request does. Cancellation must not later surface a partial download as ready or trigger an automatic restart of the cancelled download.
- **Completed update retention:** disabling automatic updates does not discard an already verified complete update. Readiness and dismissal must remain coherent across reopening the app; validate cached artifacts before presenting them as installable. Missing, partial, incompatible, or invalid cached data must not yield a success-shaped ready state.
- **Preference ownership:** persist updater preferences and per-version notice dismissal in app-owned state outside the full-backup/restore payload. They apply to the installation rather than a year. Do not add updater preferences to the backed-up application database or change its schema, archive format, or restore replacement rules.
- **Notifications:** show download progress inside Updates. When a verified update is ready, show a quiet Settings badge and a non-modal notice with "Restart to update." Persist dismissal per target version, suppress repeated notices for that version, and retain its Settings action and badge. A later ready version can have a new notice.
- **Safe explicit restart:** reuse the established renderer flush and main-process close/operation guards rather than adding a competing shutdown path. Complete pending draft and review saves and account for in-flight mutations before handing off to installation. Block on save failure, unfinished unsubmitted dialog input, or conflicting backup/export/restore work. Keep the app and relevant input available, explain the blocker, and require a fresh user request after it is resolved. This does not authorize a broader autosave or ordinary-close redesign.
- **Backup boundary:** do not create automatic pre-update backups, alter protective backups used by existing restore recovery, rotate or delete backups, add migration backups, or introduce automatic data restoration or application rollback. Existing manual backup precautions remain unchanged.
- **Failure behavior:** preserve normal app use when GitHub, the network, downloads, or update operations fail. Display explicit, actionable update errors and offer retry without presenting a failure as success. Automatic mode may retry on a later scheduled check; manual mode must not quietly re-enable background traffic. Avoid tight retry loops and repeated intrusive notifications.
- **Release eligibility:** use the existing public GitHub release source. Only published stable releases with a version newer than the running app are eligible. Explicitly exclude drafts, prereleases, and downgrades. Do not introduce another server, a user login, or an alternate production feed.
- **Release pipeline:** preserve version/tag validation, existing quality gates, local packaging with publication disabled, draft-release creation, and maintainer review before publication. Publishing the fully assembled release makes the update eligible; building or uploading a draft does not.
- **Release artifacts:** keep the Windows NSIS installer, both macOS DMGs, and manual checksums. Add generated Windows update metadata (`latest.yml`), signed macOS app ZIPs, and macOS update metadata (`latest-mac.yml`). Include generated blockmaps when applicable, but do not treat the existing SHA256SUMS file as a substitute for updater metadata and its artifact integrity information.
- **macOS architecture metadata:** give the x64 and arm64 update assets distinct names, including the upstream-required lowercase `arm64` marker for the ARM64 asset. Assemble one coherent macOS channel manifest containing both architecture entries and their correct URLs, sizes, hashes, and release version. Parallel jobs must not overwrite a single architecture's manifest onto the other or publish inconsistent metadata.
- **Supported delivery:** retain Windows 11 x64 per-user NSIS and macOS 14+ Intel x64/Apple Silicon arm64 support. Preserve the existing app identity and stable data location across version and architecture changes. Do not add Linux or new installer families.
- **Signing and integrity:** preserve compatible macOS signing and notarization. Windows remains unsigned as in the current release process; adding signing is separate work. Use the updater's available artifact integrity checks and do not claim that checksums authenticate an unsigned Windows publisher or a manifest. Do not introduce a blanket verification bypass, signed-manifest claims unsupported by the chosen version, or a promise that OS warnings will never appear.
- **Installation restrictions:** when an installed copy cannot be replaced because of its location, read-only volume, or permissions, show a clear reason and link to the matching existing release installer. Do not bypass permissions or implement privilege-escalation workarounds. Do not report an unpackaged development build as successfully up to date when updater checks are unavailable there.
- **Privacy:** update traffic obtains release metadata and artifacts only. Do not send year records, evidence, archives, or credentials to the release service, or embed a release PAT in the distributed app.
- **Initial rollout:** release notes and maintainer guidance must explain that apps without updater code require one manual installation of the first updater-enabled release. Preserve manual download options for that bootstrap and later fallback installations.

## Testing Decisions

- **Confirmed primary seam:** use the existing Playwright/Electron desktop-app harness as the highest integration surface. Exercise real Settings interactions and the real preload/main-process flow. Control the external updater dependency or transport, rather than injecting renderer status or bypassing application behavior.
- **Keep seams minimal:** prefer one narrow controllable external-updater boundary for deterministic release, download, cancellation, and installation outcomes. Reuse existing fixtures for isolated storage, native dialogs, observable close behavior, and failures. Do not add a collection of screen-specific mocks or production feed override mechanisms solely for testing.
- **Test observable contracts:** assert user-visible status, available actions, network/download/installation requests, persisted preferences, actual saved data, and whether the application stays open or restarts. Do not test private fields, handler arrangement, framework behavior, or constant values as a substitute for behavior.
- **Prior art:** existing desktop backup tests exercise real archives, draft flushing, native dialog control, restart persistence, progress failures, and conflicting-operation guards. Existing window-bridge tests exercise the real preload bridge, native close interception, subscriptions, and packaged launches. Existing restore tests protect full-backup validation and recovery behavior.
- **Settings regression:** verify the replacement navigation entry, normal page behavior, Updates as the initial section, usable empty-data state, keyboard interaction, and narrow layouts. Adapt backup and restore navigation expectations while retaining their behavioral assertions. A visual refresh must not weaken assertions for previews, confirmations, cancellation, archive contents, status, or protective recovery.
- **Automatic and manual policies:** cover the enabled-by-default case, manual-only persistence across app restarts, no background traffic in manual mode, check-only manual requests, explicit download, and completed-update retention. Verify that restoring a full backup changes year data without changing the installation's updater preference or notice dismissal.
- **Measure scheduling:** with a controlled clock at the external/coordinator boundary, verify a check after startup, no periodic check before six hours, and a periodic check at six hours while running. Verify no overlapping requests and no helper activity after exit. Do not merely assert that an interval constant contains the intended duration.
- **Main-process network failures:** simulate failures where the updater actually performs network activity. Marking the renderer browser context offline alone is not evidence that main-process updater requests fail.
- **Download and notification behavior:** cover progressing downloads, interrupted or invalid downloads, disabling during a download, stale completion events after cancellation, verified readiness, per-version notice dismissal across reopening, and eligibility for a notice on a later version. Invalid or partial cache state must not become installable.
- **Safe restart:** verify successful draft/review flushing before the installation request, failed saves preserving visible input and blocking installation, unsubmitted activity/goal dialogs blocking installation, and active backup/export/restore operations blocking installation. Verify that resolving a blocker does not trigger installation until another explicit request.
- **Consent on ordinary exit:** with an update ready, close and reopen the app without clicking "Restart to update" and verify that the installed version did not change. Cover macOS native staging behavior, not only a mock of an application-level flag.
- **Failure UX:** exercise unavailable metadata, no eligible stable release, download errors, integrity mismatch, interrupted desktop bridge communication, and unwritable installation locations. Assert a failure or limitation rather than a misleading no-update/ready result, an appropriate retry or manual-install path, and continued normal app use.
- **Release assembly:** verify a release's metadata points to existing uploaded assets with the matching release version and correct integrity values. Verify both macOS entries survive assembly, Intel does not receive an ARM64-only artifact, the Windows feed references its NSIS payload, and drafts/prereleases/older versions are ineligible.
- **Installed acceptance:** use the harness's existing packaged-executable support where applicable, but perform actual installation and version-to-version updates on Windows x64, macOS x64, and macOS arm64. Use isolated data and owned test installations; never use a user's real data or publish a public latest release solely for a test.
- **Installed upgrade checks:** verify the first manual upgrade from a release without an updater, then an in-app update between updater-enabled versions. Confirm installed version change, stable data location, preserved years/evidence, explicit-consent-only installation, unchanged backup/recovery behavior, correct architecture, and realistic installation permissions. Verify manual fallback for a read-only macOS disk image.
- **No proxy for acceptance:** unit tests or simulated updater events do not certify OS installer behavior, code-signing compatibility, metadata selection, or installed data preservation. Record any unperformed platform acceptance explicitly; packaged smoke tests alone are not sufficient.
- **Tooling scope:** reuse existing type checks, linting, unit tests, and desktop tests. Add focused cases for the new behavior and affected navigation, not a new test framework or tests for unrelated pre-existing issues.

## Out of Scope

- Automatic pre-update or pre-migration full backups.
- New recovery backups, backup rotation, retention, cleanup, or discovery rules.
- Changes to full-backup contents, archive formats, restore validation, preview, confirmations, cancellation, replacement semantics, protective recovery, or existing backup status behavior.
- Automatic application rollback, automatic data restoration, or downgrade support.
- Windows code signing, signed-update-manifest infrastructure, certificate provisioning, or a guarantee of warning-free OS installation.
- Beta-channel selection, prerelease updates, Linux support, or new architectures.
- A separate update server, update account/login, or credentials in the distributed app.
- Updates while SWCC is closed, forced updates, installation on ordinary exit, or queued delayed restarts after a blocker clears.
- A Settings modal, separate Settings window, unrelated preferences, or a broader visual redesign of the app.
- A broader dialog autosave, database schema, storage location, or normal-close redesign.
- Replacing the current tag/draft/review/publish process with automatic release publication.
- Unrelated Electron/build-tool upgrades or a custom updater/installer implementation.

## Further Notes

- This spec was synthesized from the confirmed design interview and confirmed testing seams. It is ready for implementation, not a record of implemented updater behavior or completed installed acceptance.
- The latest backup-scope decision supersedes the earlier tentative approval of automatic pre-update recovery backups: none will be added. "Simpler Backup & Restore" means visual presentation only, not fewer safeguards or changed functionality.
- The [domain context](../../CONTEXT.md) distinguishes a full backup from a portfolio export and defines restore as replacement, not a merge.
- The [initial desktop-app spec](../swcc-desktop-app/spec.md) explicitly excluded automatic updates for its initial delivery. This feature extends that scope; it does not reopen the rest of the original implementation.
- The [maintainer guide](../../docs/maintainers.md) describes the existing release process, signing, storage identity, manual upgrade precautions, and backup/restore behavior. Update directly related guidance when implementation lands, without claiming unfinished installed acceptance has passed.
- Existing installed-upgrade acceptance remains relevant: [Windows delivery](../swcc-desktop-app/issues/14-windows-installed-delivery.md), [macOS delivery](../swcc-desktop-app/issues/15-macos-installed-delivery.md), and [cross-platform handoff](../swcc-desktop-app/issues/16-cross-platform-transfer-handoff.md). Their statuses are not changed by this spec.
- Version-sensitive upstream findings were checked against the electron-builder 26.18.1 tag, not assumed from newer documentation. The matching updater is 6.8.12. Its [macOS download and explicit-install flow](https://github.com/electron-userland/electron-builder/blob/electron-builder%4026.18.1/packages/electron-updater/src/MacUpdater.ts#L245-L285) supports withholding native staging until an explicit installation request when install-on-quit is disabled beforehand.
- In that version, [Windows publisher verification](https://github.com/electron-userland/electron-builder/blob/electron-builder%4026.18.1/packages/electron-updater/src/NsisUpdater.ts#L109-L123) is absent when no publisher identity is configured. Artifact SHA-512 verification is not equivalent to signed publisher or signed-manifest authentication.
- The [upstream auto-update setup guidance](https://www.electron.build/docs/features/auto-update/) explains the GitHub metadata and payload requirements. Newer upstream documentation can describe features unavailable in the chosen version; verify implementation-sensitive claims against the actual dependency before using them.
