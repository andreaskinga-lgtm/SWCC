# 01: Settings page and Backup & Restore relocation

**What to build:** Users open a normal Settings page from the bottom-left navigation entry and find Updates alongside the existing Backup & Restore functionality. Refresh the backup and restore presentation to fit Settings without changing what any operation does.

**Blocked by:** None (can start immediately).

Status: ready-for-agent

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
