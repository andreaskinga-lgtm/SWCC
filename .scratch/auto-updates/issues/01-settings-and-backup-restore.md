# 01: Settings page and Backup & Restore relocation

**What to build:** Users open a normal Settings page from the bottom-left navigation entry and find Updates alongside the existing Backup & Restore functionality. Refresh the backup and restore presentation to fit Settings without changing what any operation does.

**Blocked by:** None (can start immediately).

Status: resolved

- [ ] The bottom-left Settings icon replaces the existing Backup & Restore entry and opens a normal in-app page, not a modal or separate native window.
- [ ] Settings has Updates and Backup & Restore sections; entering Settings initially selects Updates.
- [ ] Updates is a truthful section shell until its real behavior arrives in subsequent tickets; there are no simulated results or nonfunctional update controls presented as working features.
- [ ] Full backup, restore preview, restore confirmation, local-storage information, and backup status remain accessible. Visual rearrangement does not remove existing actions or information.
- [ ] Full-backup contents, save/open dialogs, progress, cancellation, errors, status persistence, operation guards, and draft-flush behavior remain unchanged.
- [ ] Restore continues to validate and replace all years and managed evidence from a full backup, not merge data or import a portfolio. Existing acknowledgements, confirmations, and protective recovery behavior remain unchanged.
- [ ] No automatic pre-update backup, retention, cleanup, or new recovery behavior is introduced.
- [ ] Existing keyboard, focus, accessible naming, and narrow-layout conventions are preserved. Settings remains usable without a selected year.
- [ ] Existing desktop backup and restore tests pass after adapting navigation expectations; their behavioral assertions are retained rather than weakened.

Source: [Automatic updates and Settings spec](../spec.md).

## Comments

- 2026-11-28: Implemented the Settings page and relocated the existing Backup & Restore screen. The targeted Settings acceptance test passed in an earlier run. `npm run typecheck`, `npm run lint`, and `git diff --check` pass. The latest affected desktop run reported 51 passed and 2 failed in 3.9 minutes. Its exact Playwright CLI arguments are not present in the condensed handoff; `package.json` defines `npm run test:desktop` as `npm run build && playwright test`. No broad desktop rerun was performed.
- `backup.spec.ts >> failed real reader writes block backup navigation until retained review progress can be saved` (`tests/desktop/backup.spec.ts:203`): after injecting `review-fail`, the expected physical page 2 image was absent after the 5-second assertion; the captured page remained on physical page 1 with Save status `Not saved` and a `disk full` alert. The `afterEach` hook then timed out after 30 seconds in `await desktop?.close()`. Evidence: `test-results/backup-failed-real-reader--588b8-eview-progress-can-be-saved/error-context.md` and `test-results/backup-failed-real-reader--588b8-eview-progress-can-be-saved/trace.zip`.
- `assessment-action.spec.ts >> the development-plan overview action matches self-assessment spacing with empty and existing activities` (`tests/desktop/assessment-action.spec.ts:99`): a `Visual transition could not be completed` dialog with `Transition was aborted because of invalid state` intercepted the `View development plan` click; the test timed out after 30 seconds. Evidence: `test-results/assessment-action-the-deve-f7138-pty-and-existing-activities/error-context.md` and `test-results/assessment-action-the-deve-f7138-pty-and-existing-activities/trace.zip`.
- Restored all active `simulate_review_failure` triggers left in test databases with the existing `storage-fixture.mjs review-repair` helper and verified none remain. No Electron test processes remained. Ticket validation is blocked by the desktop failures above; leave status `ready-for-agent` rather than resolving.
- Follow-up: diagnosed and fixed the test-only blockers on the integration branch. Graceful teardown was entering the real unsaved-work close guard after an assertion left injected disk-full writes active. Shared teardown now removes close guards only after test assertions; production close behavior and explicit in-test close assertions are unchanged. The reader regression waits for the initial page visit to be durable before failure injection, and geometry-only tests use reduced motion to avoid resizing during native transitions.
- Verified the original reader scenario and the two-second cleanup regression three times, plus both affected geometry scenarios three times: 12 passed in 15.6 seconds. Targeted Settings, full backup, restore, and native window-bridge tests: 22 passed in 50.5 seconds. Typecheck, lint, and whitespace checks pass. This supersedes the earlier validation block; ticket 01 is resolved.
