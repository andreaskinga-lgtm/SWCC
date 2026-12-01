# VS Code Agents: ignored files and automatic `@` suggestions

Research date: 2026-12-01.

Installed build: VS Code stable 1.148.0, commit
[`661626d0e72f97806550790a98fb87116c9db825`][build].
The findings below use that exact build's source, not current `main`.

## Conclusion

File discovery and automatic popup activation are separate.

- The repository's [`.ignore`](../../.ignore) override makes the specs
  discoverable by the Agent Host's file search. The actual Agents suggestion
  dropdown subsequently displayed all five specs after Control+Space.
- Chat disables ordinary quick suggestions by default, but supports suggestions
  triggered by typing `@`. Inserting a complete reference at once can bypass that
  trigger. This explains the observed automation behavior, but does not prove
  how the user's original failure occurred. [1][2][3]
- There is a first-party report of an `@` picker failing to open in a new session.
  It concerns an older build and is not proof that this installation has the
  same bug. [4]

## File discovery

The Agent Host enumerates session workspace files using its own ripgrep
invocation:

```text
--files --hidden --no-require-git --follow --no-config --glob !.git
```

Its source documents a 30-second file-list cache and honors ignore files.
The enumerator does not read VS Code's `search.useIgnoreFiles` setting or
Copilot CLI's `respectGitignore` setting. An upstream test covers Git-ignored
files being excluded. [5][6][7]

Local checks found:

- Without the override, the installed search command returned no `spec.md`
  files under `.scratch/`.
- With `!.scratch/` in the repository-root `.ignore`, it returned all five.
- Git still ignored the untracked refinement spec.
- The actual Agents dropdown listed all five specs after Control+Space.

These observations establish discoverability in this worktree, not a
user-wide override for every repository or a guarantee about automatic popups.

## Why Control+Space can work when insertion does not

The chat input sets `quickSuggestions` to its supplied override or `false`;
it does not simply inherit ordinary editor quick suggestions. Trigger-character
suggestions are separate, and `editor.suggestOnTriggerCharacters` defaults to
`true`. [1][2][8]

The suggestion engine:

1. Listens for typed input and composition-end events to detect trigger
   characters.
2. Refines results on model-content changes only when a suggestion session is
   already active.
3. Handles clipboard paste through a separate editor event. [3][9]

The Agent Host advertises `@` as a file-completion trigger, and the chat client
dynamically registers host-announced trigger characters. Completion requests
also require a trigger-led token at the cursor and a session with working
directories. [10][11][12][13]

Consequently, inserting `@spec.md` as one operation can leave the text in the
input without opening suggestions. Explicitly invoking suggestions with
Control+Space avoids relying on the typed-trigger event. [3][8][9]

### Local UI observations and limits

- A simulated Shift+2 keystroke inserted `@` and automatically opened the
  suggestion list while screen-reader optimized mode was temporarily enabled.
- Dismissing that list and replacing the text using the automation tool's
  multi-character `typeText('@spec.md')` operation left an accessible
  `@spec.md` value but no suggestion list.
- Control+Space displayed the five specs. The list remained visible after
  screen-reader optimized mode was disabled.
- Later simulated typing with accessibility mode off did not provide reliable
  evidence of inserted text. That attempt is not evidence that normal typing
  fails.

The automation's insertion behavior is therefore consistent with the source.
It is not proof that the user pasted, dictated, or used any particular input
method. No messages were submitted during these checks. Temporary input text
was cleared and screen-reader optimized mode was restored to off.

## Known report and next steps

First-party issue [microsoft/vscode#317938][issue] describes `@` not opening a
picker in a new/empty session while an existing conversation worked. It was
reported against VS Code 1.121.0, not this installation's 1.148.0. Treat it as
a related report, not a confirmed diagnosis or evidence of a particular fix. [4]

The remaining discriminating test is:

1. In an empty input, press the physical keyboard's `@` key combination.
   Do not paste the whole reference.
2. Check whether the picker opens, then type `spec.md`.
3. Compare a fresh Agent chat with an existing chat.
4. If literal typing fails but Control+Space works, check the effective
   `editor.suggestOnTriggerCharacters` setting in the active profile and
   workspace before reporting a trigger bug. The regular user settings checked
   locally had no override.

Do not change Git ignore rules or assume that increasing the cache wait fixes
the popup. Discovery already succeeded locally. There is not yet enough
evidence to explain the user's original automatic-trigger failure conclusively.

## Primary sources

All source links are pinned to the installed build.

- [Build commit][build]
- [1: Chat input quick-suggestion options](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/workbench/contrib/chat/browser/widget/input/chatInputPart.ts#L4103-L4119)
- [2: Trigger-character setting default](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/editor/common/config/editorOptions.ts#L6916-L6919)
- [3: Suggestion-engine trigger listeners](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/editor/contrib/suggest/browser/suggestModel.ts#L200-L301)
- [4: Related first-party issue][issue]
- [5: Workspace enumeration and cache](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/agentHost/node/agentHostWorkspaceFiles.ts#L16-L48)
- [6: Ripgrep arguments](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/agentHost/node/agentHostWorkspaceFiles.ts#L134-L145)
- [7: Git-ignore regression test](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/agentHost/test/node/agentHostWorkspaceFiles.test.ts#L81-L93)
- [8: Official IntelliSense documentation](https://code.visualstudio.com/docs/editing/intellisense)
- [9: Paste dispatch](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/editor/contrib/clipboard/browser/clipboard.ts#L326-L328)
- [10: Host completion trigger characters](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/agentHost/node/agentHostCompletions.ts#L16-L30)
- [11: Dynamic chat-provider registration](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/workbench/contrib/chat/browser/widget/input/editor/agentHostInputCompletions.ts#L141-L168)
- [12: Client completion gate and request](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/workbench/contrib/chat/browser/widget/input/editor/agentHostInputCompletionsBase.ts#L72-L110)
- [13: File-completion provider](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/agentHost/node/agentHostFileCompletionProvider.ts#L95-L145)

[build]: https://github.com/microsoft/vscode/commit/661626d0e72f97806550790a98fb87116c9db825
[issue]: https://github.com/microsoft/vscode/issues/317938
