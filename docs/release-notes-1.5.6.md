## Hymnix Orbit 1.5.6

Updates that finish, an automation page shaped like a task list, and one type system.

### Updates

- **The app checks by itself.** Every ten minutes, with ±20% jitter, backing off to an hour after a failure — and it never downloads without asking.
- **Check → Download → Restart and install.** The card shows the percentage, names the step that failed, and offers the restart only once the file is on disk. Checking goes through the same state machine the timer uses, so the card cannot disagree with the updater, and every push from the main process reaches it.
- **A portable build says so** instead of offering a button that goes nowhere. Settings carries a small dot while an update waits.

### Automation

- **A task list, not a wall of cards.** Filters for Enabled, Paused, Ended and All, search across title, instruction and conversation, and one action to clear ended tasks.
- **Two ways to create one:** ask the agent in a fresh conversation, or write it yourself.
- **Rules and Records** in one editor, with the destination, the workspace folder, and a revision check: savings sends the version you started from, and a task changed elsewhere keeps your draft so you can review or discard it.
- **Rows carry what matters** — status only when not active, the frequency, and the next run with a relative hint — while Run now, Pause and Resume live in the task itself.

### Typography

- **Three type sizes, not one slider:** conversation text (10–22px), code (10–16px) and the terminal (10–20px) are separate preferences, applied on start and clamped so a hand-edited settings file cannot produce unreadable text.


- **Every size carries its line height:** 11/14, 12/18, 13/20, 14/22, 16/24, 20/28, 24/32.
- **Page titles are titles:** 20px at weight 500 on all ten pages, where they were 15px at 600.
- **Body copy and the composer** are 14px on a 24px line; the sidebar uses 14/20 with 12/18 timestamps.

### Consistency

- **The changelog joins the shared shell** — it was the last page with its own heading size, its own border and its own header block.
- **Filter switches are one size:** 12px in a 28px row, matching the navigation tabs they sit beside.
- **A switch in a setting row stays a control:** the language selector no longer stretches across the card.

### Memory

- **The agent keeps notes about a workspace.** `memory.remember` stores one fact, `memory.list` reads it back and `memory.forget` removes one or all — so "this project uses pnpm" is stated once instead of every conversation.
- **Notes live outside the workspace**, in the app's data folder, keyed by the folder the agent is rooted in; two projects never see each other's notes. A note is capped at 500 characters and 200 per workspace, and a corrupt file reads as empty rather than breaking the tools.
- **Settings shows what is remembered** and clears it in one action.

### Hooks

- **A project can run its own command around tool calls.** Four events — `tool.before`, `tool.after`, `session.start`, `session.end` — are configured in one JSON file; each hook gets the event, the tool, the workspace and a JSON payload on stdin, and a timeout.
- **`onFailure: "block"` on `tool.before` stops the call** and tells the model which hook refused it; a hook that hangs is killed with its whole process tree instead of stalling the agent.
- **Hooks are off until you turn them on**, and Settings shows how many are configured and opens the file.

### Conversation files

- **A conversation can move between machines.** "Save as session file" writes one `.hymnix.json` — name, model and messages — and History has one "Import session" button that opens it as a new conversation, ready to continue.
- **The file is checked, not trusted:** a foreign file, a newer version, an empty conversation or one with unknown roles is refused with a reason; 5000 messages and 8 MB are the limits.

### Reading a page into a message

- **One button turns a URL into context.** Composer's page button fetches the address through the same guarded `web.fetch` the agent uses (HTML becomes readable text, private and loopback addresses refused) and quotes it into the message with its source and title.
- **Long pages are cut at a sentence** and say how much was kept; an empty page says so instead of quoting nothing.

### Fixes

- **The provider probe no longer resolves twice.** The guard checked one address and the request library resolved the host again, so a name could answer publicly for the check and privately for the connection — the audit's open P2. Probe requests now run on a pinned transport: one resolution, every address checked, the socket opened to that exact address while TLS keeps the hostname for SNI and certificate checks, and private / DNS / TLS / timeout failures each say which one happened. requests is out of the probe path; a real HTTPS fetch over the pinned socket returns 200.


- **History ranks instead of filtering.** Every word of the query has to appear, a title match outranks the same word in a reply, phrases beat scattered terms, and each row shows the sentence it matched instead of the first line of the conversation. Chinese queries match per character. Measured: searching 部署 returns the conversation titled 部署脚本笔记 above the one that only mentions it in a reply.


- **An icon and its label sit on one line, by rule.** Every control that pairs a glyph with text is a centred flex row with a block-level glyph, one-line labels never wrap, and the pending-approvals badge shows a clock instead of a tick — a check mark next to a count reads as "done", not "waiting". Measured across all ten pages and the approvals drawer: zero controls with a centre offset above 1.5px.


- **An image's data is validated before it becomes one.** A malformed base64 payload used to pass the prefix check and would have been sent as a part the provider rejects; it is now refused by name, and the reported image count equals the parts actually built. (Audit P2.)


- **An attached image says what it is.** The chat transport carries text, so an image reaches the model as a name, not as pixels; the chip now says 仅文件名 / name only and the message tells the model an image exists but cannot be viewed, instead of leaving it to guess. A content-part builder (OpenAI `image_url`, Anthropic base64 blocks) is in place and tested for the round that wires the transport.


- **A file dropped anywhere on the window attaches.** It used to work only exactly over the composer; a drop anywhere else fell through to the window. One clear target appears while dragging, the same six-file / 5 MB limits apply, and a miss no longer risks the app opening the file.


- **Settings stays reachable on a narrow window:** the section menu wraps instead of disappearing behind a horizontal scroll, and the language switch keeps its own width instead of stretching across the card.
- **Dark theme verified at 800px:** all ten pages measured at 800×640 in Aurora cyan with no document overflow and no clipped text.


- **Narrow windows get a real icon rail.** Below 1024px the sidebar hid its labels but kept its 280px column, leaving icons floating in empty space with a scrollbar; it is now a 56px rail, and the brand line and workspace list that overflowed at negative x are hidden instead of laid out outside it.
- **The automation empty state stops cropping its illustration,** which was drawn at 110px inside a slot sized for a 56px bitmap.


- Provider connection tests refuse loopback, link-local and LAN targets before any request, and say whether the address is private or simply unresolvable.


- Monitor no longer calls the connection type a version.
- A new session is not called "New chat" in a Chinese window.
- Changelog tags read in Chinese (自动检查, 筛选, 编辑器) instead of identifiers like "auto check".
- Reset to default appears only on sections that hold settings.

### Verification

- All ten pages report a 52px header with no overflow at 1280 wide, and every page heading computes 20px/28px/500. The gate passes: 655 JavaScript tests, 38 Python tests, 63 tools, 56 fast probes, 7 behaviour probes.
