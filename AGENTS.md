# Agent instructions

## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature>/`. Before ticket operations, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the default triage roles and `resolved` for completed tasks. Before triaging or changing ticket status, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` and `docs/adr/`. Before exploring the codebase, read `docs/agents/domain.md`.

## Validation

- Per ticket, run focused tests for new behavior and directly affected regressions, plus typecheck and lint. Reserve the broad Playwright suite for integration checkpoints and final validation; expand targeted coverage when a failure warrants it.
- Use `closeDesktop` from `tests/desktop/environment.ts` for desktop test teardown. It prevents injected save failures or active operations from blocking cleanup. Keep explicit in-test close calls real so production close guards remain covered.
- Run focus-dependent Electron tests serially across worktrees on an unlocked desktop. Record locked-console limitations explicitly; preserve production focus checks.
- Verify installer behavior with real installed upgrades on the supported targets; mocked updater tests and packaged smoke tests do not establish installed acceptance.
