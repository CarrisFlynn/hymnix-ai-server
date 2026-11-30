## Hymnix Orbit 1.5.2

A patch release. It fixes the regressions 1.5.1 shipped, the backlog the audits kept marking untouched, and one sharing check that was shown but not enforced. No new features.

### Fixed

- **New chat actually starts empty.** The button only switched the session id, so the previous transcript stayed on screen and was saved under a second id — and the next message carried a context the user never chose.
- **Undo restores the conversation it deleted.** Deleting the active conversation replaced its id, and undo restored the messages without it, so the next autosave created a duplicate.
- **The header title follows the conversation.** The title landed in storage but not in the window, so a fresh chat kept saying "New chat" until a reload.
- **The history timestamp moves when the text does.** It compared message counts, so regenerating a reply or deleting a turn — both real changes — left the old time.
- **A draft is not a conversation.** Typing a message that could not be sent used to leave an empty row in history; only real messages or an existing conversation may create one.
- **The first paint has a theme.** The script that runs before React still named the retired dark theme, so a fresh dark start and an upgrade from 1.5.0 painted with no colour variables until React mounted.
- **Shortcuts land where the sheet says.** Ctrl+4 opened the terminal and Ctrl+5 opened Jobs, while the page they promised — the gateway monitor — existed with no way in. The list and the sidebar now agree, and the monitor has an entry.
- **The sharing checklist is enforced.** "Set a share password" was marked undone below a strength score, but Start sharing only required a non-empty field, so a one-character password could put a machine on the network. The button now requires what the list shows and says which step is missing; the gateway refuses anything shorter than ten characters on save.
- **The sidebar delete is a real button**, reachable with Tab while it is faded out.
- **The history context menu can be dismissed** with Escape, a wheel scroll, a blur or a resize, and it no longer opens off-screen.
- **The terminal header shows local time** instead of an ISO/UTC string that read like a wrong clock.
- **No reasoning level is claimed while no model answers**, and the send button is disabled with the reason instead of inviting a click that can only fail.

### Under the hood

- **Folding no longer lowers the usage figure.** A folded card recorded the turns it replaced and usage adds them back, so the total does not fall when a conversation is folded — and folding twice does not double count.
- **A folded card no longer changes a component's hook count.** The early return sat above `useState`; a reused instance would have thrown. The hook is declared first.
- **Tool timeouts work on slow disks.** `fs.read` and `repo.search` were synchronous reads that parked the event loop, so the timeout could not fire. Both are async, and the search loop yields between files.
- **A timed-out command dies on POSIX too.** `shell.run` and `test.run` spawned without a process group, so the group kill had nothing to kill outside Windows.
- **Tar extraction resolves the destination.** The escape check was a string prefix test, so a link planted inside the destination could carry a write outside it. Extraction resolves the parent directory and refuses when it leaves the root.
- **Reattaching a terminal cannot steal a session.** A chain of awaits could finish after the user started a new one and attach the old session over it; it is cancelled by a generation counter, and only the on-screen session may clear the pane.

### Verification

- 316 JavaScript tests, 22 Python tests, typecheck, design tokens, 279/279 contrast across nine themes, 56 advertised tools, six browser probes, nine sidebar pages.
- The data-layer regressions and the keyboard path were checked in a running build, not only in unit tests: New chat leaves no bubbles and no second session, delete-then-undo leaves exactly one session with its original id, the header follows the first message, and all four sharing states behave.
- CI now runs the whole gate on Windows for every push and pull request.
