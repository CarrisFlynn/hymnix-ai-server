## Hymnix Orbit 1.5.2

A patch release for three regressions that shipped in 1.5.1, plus three smaller fixes. No new features.

### Fixed

- **New chat actually starts empty.** The button only switched the session id, so the previous transcript stayed on screen and was then saved under a second id — and the next message carried a context the user never chose. It now clears the transcript, draft, edit state, error and attachments.
- **Undo restores the conversation it deleted.** Deleting the active conversation replaced its id, and undo restored the messages without the id, so the next autosave created a duplicate. The id comes back with the messages.
- **The first paint has a theme.** The script that runs before React still named the retired dark theme in its table and its fallback, so a fresh dark start and an upgrade from 1.5.0 painted with no colour variables until React mounted. Old and short-lived theme ids now resolve to the current one.
- **The history timestamp moves when the text does.** It compared message counts, so regenerating a reply or deleting a turn — both real changes — left the old time. It now compares a content fingerprint.
- **The history context menu can be dismissed** with Escape, a wheel scroll, a window blur or a resize, and it no longer opens off-screen near the right or bottom edge.
- **The sidebar delete is a real button**: reachable with Tab while it is faded out, and no longer nested inside another button.

### Housekeeping

- Removed twenty one-off diagnostic scripts that had been committed but were never run by the gate.

### Verification

- 313 JavaScript tests, 18 Python tests, typecheck, design tokens, 279/279 contrast across nine themes, 56 advertised tools, four browser probes, nine sidebar pages.
- The two regressions and the keyboard path were checked in a running build, not only in unit tests: New chat leaves no bubbles and no second session, delete-then-undo leaves exactly one session with its original id, and Tab to the sidebar delete followed by Enter removes the conversation.
