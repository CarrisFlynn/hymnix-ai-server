## Hymnix Orbit 1.5.6

### Updates

- The app checks for a new version by itself every ten minutes, and never downloads without asking.
- The update card shows the download percentage and offers the restart once the file is on disk. A failure says whether checking, downloading or installing failed.
- Portable builds say they cannot update themselves instead of offering a button that goes nowhere. Settings shows a dot while an update is waiting.

### Automation

- The page is a task list: Enabled, Paused, Ended and All, search across the title, the instruction and the conversation, and one action to clear ended tasks.
- Create a task in a conversation with the agent, or write it yourself.
- The editor has Rules and Records tabs, a destination, a workspace folder, and a revision check — a task changed elsewhere keeps your draft so you can review or discard it.
- Each row shows the status when the task is not running, the schedule and the next run; Run now, Pause and Resume live in the task.

### Appearance

- Conversation text (10–22px), code (10–16px) and the terminal (10–20px) are separate preferences.
- Every size carries its own line height; page titles are 20px, body copy is 14/24 and the sidebar 14/20.
- Filter switches share one size, and a switch inside a setting row keeps its own width.

### Memory

- `memory.remember`, `memory.list` and `memory.forget` keep durable notes about a workspace, so a preference you state once is not repeated in every conversation.
- Notes live in the app's data folder, keyed by workspace: two projects never see each other's. Settings shows what is remembered and clears it in one action.

### Hooks

- `tool.before`, `tool.after`, `session.start` and `session.end` can run your own command, configured in one JSON file.
- `onFailure: "block"` on `tool.before` stops the call and names the hook that refused it; a hook that hangs is stopped instead of stalling the agent.
- Hooks are off until you turn them on.

### Conversations

- "Save as session file" writes one `.hymnix.json`; "Import session" opens it on another machine as a new conversation.
- The file is checked: a foreign file, a newer version or an empty conversation is refused with a reason.
- History search ranks results: every word must appear, a title match comes first, and each row shows the sentence it matched. Chinese matches per character. Ctrl+K in the command palette searches saved conversations the same way and opens the one you choose. Arrow keys move the highlight, Enter opens the highlighted result or action, and the fixed actions filter by what you type too.

### Reading a page

- One button in the composer fetches an address through the same guarded path the agent uses and quotes the text into your message with its source and title.
- Long pages are cut at a sentence and say how much was kept.

### Fixed

- The connection test for a cloud provider can no longer be pointed at a local or private address, and says whether the address is private or simply unresolvable.
- Attached pictures now really reach vision-capable models: each image is checked by its bytes and fitted to the same limits as `read_image`; a known text-only local model gets the filename notice, and a provider that refuses pictures falls back to filenames with a clear message.
- A file dropped anywhere on the window attaches; a drop that misses the composer no longer risks the app opening the file.
- Settings stays usable on a narrow window: the section menu wraps, and the language switch keeps its own width.
- Below 1024px the sidebar is a 56px icon rail instead of a 280px column of icons.
- The monitor no longer shows the connection type where the version belongs.
- A new conversation is no longer called "New chat" in a Chinese window.
- Changelog tags are localised, and "Reset to default" appears only where there is something to reset.
