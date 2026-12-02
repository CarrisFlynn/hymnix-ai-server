## Hymnix Orbit 1.5.6

Updates that can actually finish, and an Automation page that behaves like a task list.

### Updates

- **The app checks by itself.** Every ten minutes, with ±20% jitter, backing off to an hour after a failure — and it never downloads without asking.
- **Check → Download → Restart and install.** The card shows the download percentage, names the step that failed, and offers the restart only once the file is on disk.
- **A portable build says so.** It reports that it cannot replace itself instead of offering a button that goes nowhere.
- **Signature-checked releases.** The installer is fetched from the published release and verified against the app's publisher before anything runs.

### Automation

- **A task list, not a wall of cards.** Filters for Enabled, Paused, Ended and All, plus search across the title, the instruction and the linked conversation; ended tasks can be cleared in one action after a confirmation.
- **Two ways to create one.** Ask the agent in a fresh conversation, which is still the main path, or write it yourself in the editor.
- **An editor with Rules and Records.** Timing, destination and workspace folder on one tab; every delivery with its status and detail on the other.
- **Your draft survives a conflict.** Saving sends the revision you started from. If the task changed meanwhile, the draft is kept and you choose: review your edits against the newer values, or discard them.

### Verification

- The update state machine is covered by seven tests (portable, check/download/install, named failures, progress clamping, jitter and backoff). Counts live in `docs/facts.json`.
