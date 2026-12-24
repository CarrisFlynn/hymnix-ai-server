# Changelog

## 1.7.0

### Interface and interaction

- Reworked the application shell with a 280px sidebar, rounded main surface, two-row conversation header, theme-accent underlined tabs, and a centered reading column up to 880px.
- Orbit and plain AI are now a persistent two-mode switch in the sidebar. Orbit exposes the workspace, repository-edit-run-verify capabilities, tool policy and Claude Code entry; plain AI keeps everyday chat, attachments and model selection while hiding tool policy and execution tabs.
- The composer is now a floating 20px-radius card. Tool buttons, model panels, pressed states and focus feedback follow a lighter, consistent rhythm, with reduced-motion preferences preserved.
- When the model is not ready, the welcome screen still keeps the Orbit / AI identity and capabilities; starting Ollama or configuring a cloud provider is now a secondary hint.
- The UI now uses bundled DM Sans with Source Serif 4 for English greetings; conversation text and the composer use 14px/24px, sidebar rows and controls use 14px/20px.
- The titlebar gained working Application / Edit / View / Help menus; global tools stay fully expanded above Workspace with sessions below.
- Chinese now uses the bundled Noto Sans SC family throughout: the greeting is localized and no serif Chinese face is mixed into the interface.
- One type scale and three weights (400/500/600) now cover the app: page titles 20/28, section titles 15/22, body and labels 14/22, buttons and inputs 14/20, meta 12/18, conversation 14/24, terminal 14/24, code 12/20. The 10–13.5px fragments and 450/550/650 weights are gone.
- Form controls share a 36px height, 8px radius and one focus ring across Settings, Discover, the provider form, Sharing and dialogs; native 26px inputs and mixed line-heights are gone.
- Added a cross-page typography probe plus an all-visible-text census that fail whenever a page deviates from the grid.
- Added conversation rewind: each user message has a rewind action that trims the conversation in place, optionally restoring files changed by Orbit file tools during the withdrawn turns; /rewind and /undo pick a message. The latest 50 checkpoints per conversation stay in the local user-data folder.
- Added a Context page: a top-level Context page in the sidebar shows 7-day token/cost/conversation KPIs, a 7-day bar chart, a 28-day activity heatmap, a prompt/reply mix donut and filterable session cards that jump to the selected session's Context tab; the Context tab shows the usage bar, system/tools/conversation breakdown, remaining tokens, folded count and latest 8 evolution entries; /context reports the same summary in the conversation.
- Added unified web search: web.search falls back across Bing, Baidu, DuckDuckGo, 360 and SearXNG. Settings has a Search section for engine toggles, ordering, a SearXNG URL and testing enabled engines. Results name the engine used and failed attempts; 401/402 cool down for 10 minutes, 403/429 for 60 seconds, and 5xx/timeouts retry once.
- Added side chat: /side, Ctrl+Alt+S, a Side chat action on selected conversation text, and a right-panel list plus composer. A side chat forks the current conversation, is stored locally and stays out of the left sidebar. It uses the shared streaming agent executor: in Code mode it can call Orbit tools through the same approvals, stream output and feed tool results back into the side thread. The right sidebar is an in-flow column beside the conversation with matching message styling, a fork divider and a rounded composer. Boundary: side-chat tool edits are not yet recorded in rewind checkpoints.
- UI refinement pass: empty state reduced to greeting + composer + starter pills with a single-line model-service bar; removed the permanent GPU/VRAM/RAM footer; kept all ten sidebar destinations visible in a two-column grid (no entry folded into a More menu); narrowed the reading column to 780px and matched composer widths; limited the model picker to a 400px popover; removed the duplicate Orbit chip and added a visible Side chat button.
- Gateway and remote fixes: explicit local/cloud/remote turn routing fixes local complete 401s and stops local gateway-key leakage; remote plain HTTP rejects password/token secrets; managed gateways auto-restart with bounded backoff, external probes fall back to an owned gateway, Sharing shows errors with a restart action and real online counts; shared gateways route through the host-selected cloud provider; fixed Ollama tool-message conversion, temporary bans on disconnect, upstream cancellation, hot config/key rotation, tunnel concurrency, atomic config writes, and provider probe/stream completeness.
- Read-only media tools are now exposed: media.read_image/media.read_video/media.read_audio return structured evidence; video sampling is bounded and never returns base64; audio transcription is optional; missing ffmpeg/provider errors are explicit with attempts/failures; paths are constrained to workspace and granted roots.
- Search backend gained Exa/Tavily/Firecrawl/Parallel paid adapters and a bounded multi-engine merge (≤3 concurrent, URL dedupe, source attribution, ≤20 hits); Settings now persists the four paid-search keys, and the multi_search tool plus web:multi IPC let the model merge several engines concurrently.
- Image/video generation is wired into main IPC, Settings → Image and video (base URL/API key/model plus generate buttons and previews) and the media.generate_image / media.generate_video tools; data images save under workspace .orbit/generated/, and missing config reports provider_unconfigured.
- Reference-image generation: Settings can pick a PNG/JPEG/WebP reference up to 8MB and requests switch to /images/edits multipart; media.generate_image accepts referenceImagePath with workspace/granted-root, type and size validation; 10 new tests plus the Electron probe cover it.
- Video first/last frames: Settings can pick first-frame and last-frame images (PNG/JPEG/WebP ≤8MB); frame requests use multipart first_frame/last_frame fields while frameless requests stay JSON; media.generate_video accepts firstFramePath/lastFramePath; 12 new tests and an extended Electron probe.
- Office preview is wired into main IPC, the office.preview tool and an inline /office <path> dialog (DOCX paragraphs / PPTX slide text / XLSX tables); slash commands with arguments execute on Enter.
- Office creation is wired into main IPC, preload and three agent tools (office.create_docx/pptx/xlsx, approval-gated, writable only in the workspace and write-granted directories, no overwrite by default); real Office compatibility still needs validation.
- Added /docx, /pptx and /xlsx to export the current conversation as Office files (default orbit-export-* in the workspace) and open the preview automatically; office-export-probe covers all three formats.
- Office export supports --overwrite/--force; by default existing files are refused with an already-exists message. Real hidden read-only Word/Excel COM opened the generated files with correct content; PowerPoint COM was not automated.
- Windows computer-use is wired into main IPC and six tools (read-only window listing and UIA outline; screenshot, click, type and keypress require approval), with EncodedCommand + base64-env isolation; real desktop execution still needs controlled validation.
- Duplicate side-chat bubble/composer CSS was merged; a real read-only UIA outline smoke succeeded (a real Windows app window, 14 nodes).
- Sub2API is wired into main-process IPC and Settings → Sub2API: gateway URL, email/password login with auto-register, key rotation, model sync with deepseek-flash fallback, balance/redeem, logout, and Apply to chat (saves and selects a Sub2API provider); tokens and the full key stay in main-process memory.
- All ten sidebar destinations stay visible and no entry is folded; remote connect validates gateway version compatibility and polls health every 15s with backoff to 60s on failure.
- Composer gained a context usage ring (click opens Context); Settings gained an Advanced section for cost, hooks and memory; session search stays visible and conversations are grouped into Pinned/Recent; Jobs has a single compact empty card; at ≤1024px the sidebar narrows to 248px while all entries, workspace, search and sessions stay visible with no fold or overlap; the Remote page shows connection errors and live Connected state, checks gateway version compatibility on connect, and polls remote health every 15 seconds with backoff to 60 seconds on failure; Sharing shows gateway errors with a restart action.
- Removed duplicated explanatory microcopy below titles, buttons and form rows: page descriptions, card subtitles, and redundant hints in Models, Sharing, Plugins, Monitor and Settings are gone; only necessary status and actions remain.
- Localized terminal, settings, plugins, automation and reasoning labels; fixed the Chinese split button and uppercase changelog tags.

### Models and providers

- Expanded the provider catalog with OpenAI, Anthropic Claude, DeepSeek, Volcengine Ark and OpenCode Go. OpenCode Go has both OpenAI-compatible and Anthropic-protocol entries.
- OpenCode Go uses the official `/inference/go` protocol paths, sends a stable `x-opencode-session` header, and reads its canonical catalog from `/inference/go/v1/models`.
- Volcengine Ark uses the OpenAI-compatible `https://ark.cn-beijing.volces.com/api/v3` endpoint and accepts either a model ID or an inference endpoint ID.
- The provider form can now Test connection and Fetch models before saving, merging the results into the model list and showing specific failures; new forms prefill the DeepSeek preset.
- The provider catalog uses a three-column layout with concise host names and wider form fields, removing clipped URLs and crowded controls.

### Claude Code tasks

- Fixed Claude Code launch on Windows: the npm-installed `claude.cmd` is now preferred over the extensionless sh shim and is executed through `cmd.exe /d /c`, so the full TUI starts reliably.
- The same fix covers Windows launch for Codex CLI and Gemini CLI.
- Added an Orbit welcome action that opens the real terminal with Claude Code selected, ready to run full interactive tasks against the workspace.



- Side-chat tool calls now keep an independent rewind checkpoint (parallel with main chat), user messages gained a Rewind files action, approval dialogs no longer close the side panel, and the approvals drawer closes when empty.

- Side chat supports read_image again with its own next-round image context (up to 4; excess noted) without polluting main chat; sidechat-image-probe verifies the tool list and isolation.

- Side chat todo_write is restored: plans persist under a dedicated side-<id> slot without touching the main plan; verified by sidechat-todo-probe.

- Side-chat goal.write is restored: goals persist under a side-<id> slot and the main goal/goal.read stay untouched; verified by sidechat-goal-probe.

- Side-chat present is restored: deliverables are stored on the side-chat record and shown in its panel (up to 4), leaving main deliverables untouched; verified by sidechat-present-probe.

- Side-chat ask_user_question is restored: the shared dialog keeps the side panel open and the side loop resumes after an answer; concurrent questions return ask_in_progress; the side-chat exclusion list is now empty; verified by sidechat-ask-probe.

- Settings-generated images are saved under the workspace `.orbit/generated/` and return `path`; media-generation-probe asserts the new file and cleans it up.
- Real screenshot helper smoke: computer-use screenshot produced a valid 1707x1067 PNG (temp file removed); click/type/keypress still await controlled manual validation.

- Image generation auto-detects the MiniMax native protocol: `/image_generation`, aspect_ratio mapping, base64/url and subject_reference parsing, and base_resp errors; three tests in minimax-image.test.mjs pass.

- Image generation auto-detects the DashScope Wan sync protocol (dashscope host + wan* model): multimodal-generation/generation, size mapping, output.choices parsing and error codes; three tests in dashscope-image.test.mjs pass.

- DashScope Qwen async image protocol: qwen-image / qwen-image-plus submit-and-poll tasks with result URLs and failure/timeout handling; four tests in dashscope-async-image.test.mjs pass.

- Video generation supports MiniMax native text-to-video: auto-configured submit/poll/file-retrieve, resolving file_id to download_url on success; first/last frames are explicitly rejected; four tests in minimax-video.test.mjs pass.

- MiniMax native video supports first/last frames as data URLs in first_frame_image / last_frame_image (JSON body, existing 8 MB per-frame limit); minimax-video tests updated.

- DashScope sync protocol extended to qwen-image-max / qwen-image-2*: referenceImage is sent as an image data URL in messages content; four dashscope-image tests pass.

- media.generate_image accepts referenceImagePaths (up to 4, 8 MB each): OpenAI-compatible multi-image multipart uses image[] while single keeps image; Qwen sync edits write multiple image content parts; MiniMax accepts one reference and errors clearly otherwise; four tests in media-generation-multi-ref.test.mjs pass.

- Settings multi-reference images: multi-select file picker, per-image thumbnails with Clear, notice beyond 4; media-gen:image IPC and protocol types accept referenceImages; media-generation-probe verifies two thumbnails and image[] fields.

- computer.screenshot supports windowHandle via PrintWindow to capture a specific window without bringing it to front; real smoke captured an offscreen WinForms window at 420x240 PNG; computer-use unit/IPC tests updated.

- Added computer.invoke_element (UIA Invoke/Toggle/SelectionItem/ValuePattern without mouse movement or focus changes; approval required); real offscreen WPF smoke invoked a button and set a TextBox to hello orbit via ValuePattern; computer-use tests pass.

- Added computer.get_element (read-only): reads UIA control type, automationId, bounds, enabled/offscreen flags and ValuePattern value (passwords redacted); real offscreen WPF smoke read TextBox=abc and Button metadata; total tools 81.

- computer.invoke_element gained action: invoke/toggle/select, expand/collapse (ExpandCollapsePattern), scroll_*/page_* (ScrollPattern); real offscreen WPF ScrollViewer smoke moved VerticalOffset 0→160 with page_down then back to 0 with page_up; tests pass.

- DashScope wan2.6-image sync editing accepts referenceImages (1-4): content is text followed by images, size maps to 1K/2K/4K, enable_interleave false; five dashscope-image tests pass.

- computer.invoke_element / get_element support matching controls by automationId (elementName and/or automationId, at least one); real offscreen WPF smoke read, invoked and set values via automationId InputBox/ClickMe; unit tests pass.

- computer.invoke_element / get_element gained index (0-99) to choose the nth enabled match; real offscreen WPF duplicate-button smoke with index=1 hit the second button; tests pass.

- Settings gained image/video protocol overrides (imageGenProtocol / videoGenProtocol): image Auto/OpenAI-compatible/MiniMax native/DashScope sync/DashScope Qwen async; video Auto/generic async/MiniMax native; applied centrally in mediaGenerationProviderConfig; three media-protocol-override tests and media-generation-probe pass.

- Settings navigation search filters section names, jumps to the first match when needed and shows an empty-result note; media-generation-probe and type-census pass.

- Command palette now includes Context/Monitor/Sharing pages and indexes every settings section (Settings · Image and video etc.) for direct jumps; added palette-pages-probe (28 UI probes).

- In Settings Ctrl/Cmd+F focuses and selects the search box; switching settings sections scrolls content to top; palette-pages-probe verifies search focus and type-census passes.

- computer.invoke_element action gained scroll_into_view (ScrollItemPattern) and focus (SetFocus, may activate the window); tool schema and unit tests updated.

- Video generation supports the DashScope Wan native async protocol: auto-detected for dashscope hosts with wan* models, also forceable via videoGenProtocol=dashscope; X-DashScope-Async submit, /tasks/{id} polling, resolution mapping and video_url parsing; frames are rejected; three dashscope-video tests pass.

- Remote /health polling now checks gateway compatibility: a mismatch sets state degraded with the version notice; gatewayCompatible extracted to renderer/lib/gateway-version.js with a new unit test.

- Memory store atomic writes retry transient Windows EPERM/EBUSY/EACCES rename failures up to 4 times (20/40/60/80 ms) and clean up the temp file on final failure; fixes intermittent rename EPERM seen during tests.

- Saved generated images in Settings are clickable buttons (title is the saved path) that open via preview.open; media-generation-probe and type-census pass.

- computer.invoke_element / get_element gained windowHandle (1-4294967295, takes precedence over windowTitle) using AutomationElement.FromHandle; schema, IPC and protocol plumbed; real offscreen WPF fixture used windowHandle + automationId to read InputBox value=abc and invoke ClickMe to write clicked; unit test passes.

- computer.list_windows gained optional processName (max 128 chars, case-insensitive substring, empty string means no filter); schema/handler and a new unit test added, 18 computer-use-win tests pass.

- computer.get_ui_outline also accepts windowHandle (1-4294967295, preferred over windowTitle), plumbed through schema/protocol/IPC; real offscreen WPF fixture read the title and 6 nodes (InputBox/Click Me) via windowHandle; tests pass (19 computer-use-win tests).

- New /html export: sessionToHtml builds a self-contained HTML page (title/meta, escaped body, code fences as pre/code, folded/error/tool activity), safeHtmlExportName + writeSessionHtmlExport write a safe .html file, plus session:export-html IPC, preload sessionExport.writeHtml and protocol types; two session-export-html tests pass.

- History rows gained an Export as HTML icon button and context-menu item via exportConversationHtml for any conversation; added html-export-probe (29th Electron UI probe) that runs /html and validates the generated file.

- Sidechat panel header gained an HTML export button: exportSideChatHtml exports the active side conversation (title/messages) via writeHtml; added sidechat-export-probe (30th UI probe) that sends a side message, clicks export, and validates doctype/user message/reply/message articles in the generated file.

- Command palette actions gained Export as Markdown and Export as HTML for the current conversation; palette-pages-probe asserts searching for Export as HTML finds the action and passes.

- HTML export gained inline markdown rendering: **bold** to strong, `inline code` to code, and http(s) links to safe anchors (rel=noopener noreferrer target=_blank); escaping happens first; session-export-html tests and html-export-probe pass.

- Context-window lookup fetchContextLength retries once after transient non-abort/timeout network errors (50 ms); timeouts are not retried; seven context-window tests pass and the intermittent context_unavailable under the full suite is fixed.

- /html accepts an optional filename argument (/html custom-name); the document title stays the conversation name while the file name is sanitized by safeHtmlExportName; html-export-probe now runs /html probe-report and asserts the probe-report- filename prefix.

- Sharing summary gained a Gateway version badge (health.gateway or local version), and the remote connected pill appends · v<gateway> when available; i18n added; palette-pages-probe asserts the sharing page shows the badge and 1.7.0, type-census passes.

- /export accepts an optional filename argument (document title stays the conversation name, filename sanitized by safeExportName); exportConversation/exportChat take fileName; html-export-probe also runs /export probe-md and asserts the markdown filename prefix/title/content; fixed the button onClick type error when referencing exportChat directly.

- Test stability: the cron-window impossible-date test now measures process CPU (<180 ms) with a 5 s wall guard; test-run-promote polls up to 20 s; media-generation-ipc assertions include failure details; recent HTML export, settings/palette/UIA and media protocol updates now appear in the in-app 1.7.0 changelog.

- computer.get_element now returns toggleState from TogglePattern (Off=0 → off, On=1 → on, Indeterminate=2 → indeterminate; omitted when unsupported); description updated; new unit test and a real offscreen WPF CheckBox smoke (on before toggle, off after invoke action=toggle); 20 computer-use-win tests pass.

- computer.get_element now returns isSelected from SelectionItemPattern (omitted when unsupported); description updated; new unit test and real offscreen WPF ListBox smoke (SelectedIndex=1: One=false, Two=true); 21 computer-use-win tests pass.

- computer.get_element now returns rangeValue/rangeMinimum/rangeMaximum from RangeValuePattern (each written only when a finite number); description updated; unit test and real offscreen WPF Slider smoke (Min 0/Max 10/Value 4 → 4/0/10) pass, 22 computer-use-win tests and 956 JS tests.

- UIA get_element gained isReadOnly (ValuePattern.Current.IsReadOnly) and helpText (trimmed, omitted when empty, 512 cap); unit test and real WPF read-only TextBox smoke pass (23 computer-use-win tests).
- HTML export gained block markdown: ## → h3, ### → h4, merged > blockquotes; escaping and code fences preserved; 3 tests pass.
- Settings and History search inputs clear on Escape; palette-pages-probe asserts reset and group restoration and passes.

- New brand logo: replaced the old red star with the Future Orbit cyan/white mark on a white background, cut out from the dark original; updated renderer sidebar/welcome/about, tray/window icon, packaged resources and Windows installer ICO; original and cutout/white sources live in `assets/brand/`.

- UIA get_element now reads TextPattern `text` and `selection.text` (4096-char text cap with `textTruncated`, 512-char selection cap, skipped for password fields); added and registered real offscreen WPF TextBox probe `uia-text-probe.mjs`; 24 computer-use-win tests pass.

- Added Copy conversation as Markdown from the command palette, conversation menu and history context menu (reuses sessionToMarkdown and navigator.clipboard.writeText with toast feedback); palette-pages-probe seeds a session and verifies clipboard content.

- Command palette and settings search now share `rankSearch` (NFKC, diacritic folding, token AND, exact/prefix/word/substring/subsequence scoring with stable order); palette probe adds Chinese multi-token and `cxt` subsequence hits; 10 search-rank tests.
- Compaction summaries now keep the last assistant conclusion per segment (up to 6 × 140 chars) and tool evidence titles/details (up to 6 × 48+100 chars) within a 2200-char budget, preserved across re-folding; 26 compaction-related tests pass.
- `computer.invoke_element` gains `action="set_range"` using RangeValuePattern.SetValue with finite-number validation, range/readonly/unsupported structured errors; real WPF Slider 4→7 and 7→2.5 smoke pass; 25 computer-use-win tests.

- Logo UI integration: in-app brand now uses the transparent cutout at 30px sidebar / 96px welcome / 46px About with subtle shadow, removing the white sticker tile; window/tray/installer keep the white 1024 PNG and multi-size ICO; history empty state replaces the text star with the brand mark.

- computer.click gained optional clickCount (1 default or 2 for double-click); PowerShell loops press/release with a 35ms gap, wrapper rejects invalid counts before running; 26 computer-use-win tests pass.

- computer.click gained optional holdMs (0-3000ms, default 30ms), forwarded to the PowerShell hold duration; invalid values rejected before running; 27 computer-use-win tests pass.

- Fixed Sharing page gateway version showing `direct` in local direct mode: fallback to `__APP_VERSION__` (1.7.0), and remote connected pill no longer appends `v direct`.

- Compaction wiring: main.tsx now maps live `evidence` rows (kind=tool) to title/detail/status and passes them to both manual forceCompact and automatic compactConversation, with evidence in the effect dependencies, so tool evidence reaches real summaries.

- computer.click gained optional modifiers (ctrl/shift/alt/meta array, deduplicated, max 4): keybd_event holds them and a finally block releases them even if clicking fails; 28 computer-use-win tests pass.

- Added computer.scroll (approval required): positions the cursor and sends Windows wheel events for deltaX/deltaY (-10..10 integers, at least one nonzero; positive deltaY scrolls up, positive deltaX left); 29 computer-use-win tests pass.

- Added computer.drag (approval required): start/end coordinates, optional button and durationMs (50-5000ms, default 400); script holds the button while interpolating cursor moves and releases in finally; 35 related tests pass.

- Added computer.hover (approval required): moves the cursor to screen coordinates without mouse buttons for hover/tooltip interactions; wired into danger/advertised lists and gateway _TOOL_WRITE; 36 related tests pass.

- computer.get_element now reads acceleratorKey, itemStatus and isRequiredForForm (trimmed, empty omitted, capped; 32 computer-use-win tests).

- HTML export now renders Markdown bullet/ordered lists (`- `/`* `/`1. ` into `<ul>`/`<ol>` items with inline bold/code/links; list markers inside fenced code stay literal and injected content stays escaped; 4 session-export-html tests pass.

- HTML export inline rendering now handles *italic* → `<em>` and ~~strikethrough~~ → `<del>`, and block `---` → `<hr>`; code fences stay literal; 5 session-export-html tests pass.

- Added computer.toggle_mouse (approval required): presses/releases left/right/middle at the current cursor position without moving; wired into danger/advertised lists and gateway _TOOL_WRITE; 35 computer-use-win tests plus danger/gate tests pass.

- Command palette now offers Refresh gateway and Restart gateway quick actions (reusing loadHealth and window.hymnix.restartGateway, with a new Refresh gateway i18n key); palette probe checks both hits.

- computer.get_element now reports isKeyboardFocusable/hasKeyboardFocus booleans (non-boolean values ignored); 37 computer-use-win tests pass.

- computer.get_element now reports processId (safe integer 0-4294967295) matching list_windows pids; 38 computer-use-win tests pass.

- HTML export list items now render `- [ ]` / `- [x]` task checkboxes (disabled/checked, escaped, fences kept literal); 6 session-export-html tests pass.

- Added renderer/lib/clipboard.js copyText: falls back to a readonly hidden textarea + document.execCommand('copy') when navigator.clipboard.writeText is unavailable or rejects, cleaning up in finally; copyConversation uses it; 3 clipboard tests added.

- copyLastReply now uses the copyText clipboard fallback and shows Copied / Could not copy this reply feedback; command palette adds Copy last reply; palette probe checks it.

- All remaining copy controls in chat.tsx, components.tsx and main.tsx (code block, message copy, error Copy details, terminal logs, share link/password, contact emails, QR dialog Copy link) now route through the copyText fallback; the renderer no longer calls navigator.clipboard directly.

- Added JSON session export: sessionToJson emits hymnix-session v1 (exportedAt, name/model/timestamps, role/content plus folded metadata/error, tool activity); main-process writeSessionJsonExport validates JSON/size/safe filename and writes .json; `/json [name]` and command-palette Export as JSON are wired; 8 session-export tests pass.

- Added /copy slash command: copies the last assistant reply (reusing copyLastReply fallback and toast) and is listed in SLASH_COMMANDS; html-export-probe stubs clipboard and verifies the copied text.

## 1.5.6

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

## 1.5.5

Four security fixes. Every one of them was found by attacking the running app, and every one now has a test that fails if it comes back.

### Critical

- **A prompted page could change your machine without asking.** `worktree.create`, `worktree.remove` and `job.kill` ran before the approval gate, so a model following instructions hidden in a web page or a repository file could create a git worktree and branch outside the workspace, delete one, or stop a background job — with nobody asked. They are approved at the dispatcher entrance now, before any branch runs, and the card says what will happen.
- **Any picture on the machine could be read and sent to the model.** `read_image` and the deliverable check accepted any absolute path and skipped the workspace rule entirely, so one injected instruction could open a private screenshot and attach it to the next request — to a cloud model, that means it left the machine. Absolute paths now follow the same rule `fs.read` does: workspace, tool-log folder, or a folder you granted. Anything else answers `out_of_scope`.

### Gateway sharing

- **A reverse proxy could read your workspace.** The tool gate decided "this is the person at the machine" by looking for two forwarded headers, so a proxy that only added `X-Real-IP`, `CF-Ray` or `CF-Visitor` slipped through and the read-only tools ran without approval. There is now one list of ten forwarded headers and one predicate behind both checks: a request on the loopback socket that carries **any** forwarded header came through a proxy, trusted or not, and is not the person sitting here.
- **Changing the share password did not lock anyone out.** The password a guest trades for the gateway key, and nothing rotated that key. Changing the password, turning sharing off, or sending `revoke_tokens` now rotates it and returns the new one once to the host's own panel; while sharing is off, a key from any peer but this machine is refused.

### Hardening

- **"Always allow" and "this session" now work.** The switches were read by the gateway approval path but not the local one, so the card kept appearing after you chose to stop being asked.
- **Approval cards redact secrets.** Password, token, key and cookie arguments are masked before display and archival.

### Verification

- Two test files and one running probe cover the closed boundaries: an outside image answers `out_of_scope`, `worktree.create` blocks on an approval card, every one of the ten forwarded headers is refused while a direct call is allowed, and a remote peer with a valid key is refused while sharing is off. Counts live in `docs/facts.json`.

## 1.5.4

The largest capability batch since the rewrite: the agent can reach MCP servers, search without a backtracking engine, read the repository without asking permission, and every answer it gets says what it actually did.

### MCP

- **MCP servers hand their tools to the model.** Servers from `mcp.json` are spawned over stdio JSON-RPC and their tools appear as `mcp__server__tool`.
- **Trust follows the tool definition.** A tool the main process marks dangerous asks first; `trusted: true` lets a server work without a prompt per call.
- **`/mcp` tells a dead server from a wedged one**, lists what is live, and says why a server stopped.
- **`mcp.json` reloads without restarting the app**, and a reloaded server is visible to the model immediately.
- **A tool answer is bounded**: 32 KB inline, the rest written to a log outside the workspace that can be paged.

### Search

- **Regular expressions run on a linear-time engine.** Thompson/Pike VM, O(n·m), no backtracking: a hostile `(a+)+$` over 60 K characters answers in 39 ms.
- **Unsupported constructs are refused, not approximated** — lookahead, backreferences, named groups and Unicode properties return `regex_unsupported`; an oversized repetition returns `regex_too_complex`.
- **A literal search can ignore case and match whole words**, and a truncated preview says it was truncated.
- **A search says which files it never read and which folders it never entered**, instead of implying the results are complete.

### Repository, without an approval

- **`repo.status`, `repo.diff`, `repo.log` and `repo.branches`** answer where the work is, what changed, recent history and the branch list — read-only, so no approval drawer.
- **`/git` and `/diff`** put the same answers in the conversation, including the staged column and the index.
- **`repo.diff` can answer for everything since the last commit**.

### Files, safely

- **Deleting or moving a link touches the link, not what it points at**, and a link whose target is gone can still be removed.
- **Deleting a file needs the same read-before rule as writing one.**
- **`fs.write` separates creating a file from replacing one**, and a file larger than one call can be written in chunks.
- **A tree names the folders it did not list**, shows what each entry is, and reads a linked folder as a folder.
- **A read returns real text or says it is not text**; previews, file windows and capped answers are cut between characters, never through one.

### Honest results

- **`shell.run` says whether the command succeeded**, not just that it answered.
- **`test.run` reports the suite verdict** instead of a second `ok`.
- **`todo_write` says what it merged and what it dropped.**
- **`session.search` says how many conversations it searched.**
- **A delegated agent says whether it is still working.**

### Runtime

- **A command or a test suite that outlives its timeout keeps running as a job**, and the job log can be paged rather than tailed.
- **At most eight read-only calls are in flight at once**; results keep the order the model asked for.
- **A turn is not cut off after six tool rounds** — the limit is 40.
- **A question has a deadline, and a timeout is not consent.**
- **Escape dismisses a question** instead of trapping the keyboard.
- **A full store says so** instead of losing the turn.

### Skills and images

- **The model is told which skills exist**, invokes one by name, and a skill installed while the app runs appears in the slash menu.
- **A picture is scaled before it reaches the model** — 1568 px long edge and 1.15 MP, never upscaled.

### Release engineering

- **The release numbers are measured.** `pnpm facts` runs the suites, the tool check and the page check and writes `docs/facts.json`; a CI job fails when the file is stale, so prose cannot drift again.
- **Every Python module counts**: discovery covers all 30 tests, including the gateway lifecycle that used to sit outside the gate.
- **The local gate takes about 1.8 minutes** (642 JavaScript tests, 30 Python, 63 tools, 56 fast probes, 6 behaviour probes, 10 pages).

## 1.5.3

A release in two halves: automation your agent can create and you can audit, and tool output that stops claiming more than it has.

### Automation

- **The agent creates scheduled tasks.** `schedule.create`, `schedule.list`, `schedule.view` and `schedule.edit` are offered to the model, backed by the host's own task store. The Automation page shows and manages what exists; its primary action opens a conversation instead of a form.
- **Six timing kinds and RRULE.** One-off instants, fixed intervals, daily and weekly wall-clock times, five-field cron expressions, relative delays, and a DTSTART + RRULE recurrence (DAILY, WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL, BYDAY including ordinals, BYMONTHDAY, BYMONTH, BYHOUR, BYMINUTE). Anything outside that set is refused rather than approximated.
- **Three delivery destinations.** The open conversation, one conversation created on the first run and reused afterwards, or a new conversation for every run — the last of these cannot be scheduled faster than once a minute.
- **Delivery receipts.** Each task keeps the last 200 attempts over 30 days, and a dialog lists every one with its status, time and detail.

### Changelog

- **A release record instead of a summary.** The in-app changelog is built from the 139 records of the requirement base, grouped by the date each item finished, then extended with the versions the base does not cover yet. Ten versions, newest first, each listing only what it shipped.
- **A page that reads like a product document.** Version label, date and headline, with the technical subject of every item set in mono and the description in running text.

### Tools

- **`shell.run` keeps the tail of each stream** and spills the full log to disk, so a long build is still readable afterwards.
- **`fs.read` reaches deep into a large file** window by window, and reports `totalLines` once the read reaches the end.
- **`web.fetch` stops calling a truncated page complete.** The ceiling is 2 MB, a capped body says so, and HTML is converted to text with its title kept.
- **`repo.search` narrows by `include` and `path`**, and reports `filesCapped` and `candidates` when the file list hits its ceiling.
- **Workspace instruction files enter the system prompt** — AGENTS.md and its three counterparts at the workspace root, bounded and attributed.

### Fixed

- **A pin no longer disappears under a pending save.** Toggling a pin while a message was queued for auto-save used to lose the pin to the older snapshot within a few hundred milliseconds.
- **A saved destination stays saved.** `new_once` recorded the previous conversation's id, so every run opened a new one; the binding now names the conversation the run actually landed in.
- **A read-only tool no longer asks for permission.** Listing scheduled tasks sat in the dangerous set and popped an approval drawer that could block for five minutes.
- **Sharing enforces one password floor.** The checklist, the Start button and the gateway now all require at least ten characters.
- **A finite recurrence ends.** `COUNT` was parsed but never enforced, and `COUNT` with `UNTIL` is now refused as the specification requires.
- **A leap-day expression fires.** The cron search window was a single year, so `29 February` returned nothing; it now looks five years ahead.

### Release engineering

- **The gate covers the interface again.** `pnpm check` ends with six Electron behaviour probes — header title, sharing checklist, agent-created schedule, delivery target, pin under a pending save, read-only tool approval — on their own line in CI.
- **CI runs the whole gate on Windows**, and the behaviour probes run as a second job so a renderer regression fails on its own line.
- **One line ending per file.** A `.gitattributes` policy ends the whole-file diffs caused by CRLF/LF churn.

### Verification

- The measured counts — JavaScript tests, Python tests, tools, probes, pages — are generated into `docs/facts.json` by `pnpm facts` and checked by `pnpm check`.

## 1.5.2

A patch release. It fixes the regressions 1.5.1 shipped, the backlog that had been left untouched, and one sharing check that was shown but not enforced. No new features.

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

## 1.5.1

A release about the parts you touch with a mouse: how much reasoning you ask for, how a conversation is deleted, and what the two themes look like when the accent colour is allowed to cover real area instead of a few labels.

### Security

- **Path containment now resolves links before deciding.** A workspace file that was really a junction pointing outside the workspace used to pass the containment test, because the check normalised the path without following it. Every tool now resolves the nearest existing ancestor, checks that, and still reports the path the user wrote — an error message should not leak where the file really lives.
- **Web fetch refuses more of the machine.** The block list was address-family blind: an IPv4-mapped IPv6 address, a NAT64 form or a reserved range could reach the same private endpoint in a different notation. All of them are refused now, and the address that passed the check is the address actually connected to, so a second DNS answer cannot redirect the request.
- **A malformed request is a 400, not a 500.** A shared endpoint handed a body it could not parse answered with a server error, which is how one client bug becomes a log full of failures.
- **Guests stay off the disk.** A session that joins another machine's model is refused on the tool and file endpoints outright: the host provides compute, not storage.
- **A wrong key cannot reset its own ban counter.** Repeating an invalid key used to clear the count on some paths; the counter now only moves forward until the window expires.
- **Renames are all-or-nothing.** If one edit in a cross-file rename cannot be placed, the whole operation writes nothing and says which file refused it, instead of leaving a half-renamed tree.
- **Patches keep the file's line endings.** A patch applied to a CRLF file could leave it mixed, which turns one edit into a whole-file diff in someone's review.

### Features

- **The reasoning control is rebuilt from the ground up.** The knob follows the pointer while you hold it and eases onto the level when you let go, so it is neither a slider that ignores your hand nor one that jumps on a click. The stops and their labels are generated from the same list, so the level you read is the level you land on, and the labels sit exactly under the points the knob can occupy. The energy layer, the sweep and the star field run at every level above the first, and the control keeps its own motion even when the rest of the app is set to reduce motion — a static slider with no feedback is worse than the movement it avoids.
- **Deleting a conversation is a button.** History rows carry a trash control that turns red on hover, sidebar rows reveal one when you point at them, and the right-click menu remains for people who know it is there. Undo is still offered for a few seconds after the fact.
- **The history timestamp tells the truth.** Opening an old conversation no longer stamps it "just now"; the time only moves when the conversation itself changes.
- **Two themes were redrawn.** Aurora cyan is black with one cold cyan accent, and it is built the way a two-colour theme should be: the accent reaches into the borders, the tinted blocks and the selected row instead of sitting only on text and buttons. Camellia white is now a soft milk white — a warm cream ground, warm hairlines, warm white cards — which stops a light theme from reading like an empty document.

### Under the hood

- The behavioural gate covers 304 JavaScript tests and 18 Python tests, a contrast check of 279 colour pairs across nine themes, a tool advertising check and four browser probes.

## 1.5.0

A release about where the work actually happens: the model can stay anywhere, the tools now belong to the machine that owns the files, and the terminal is a real terminal.

### Terminal
- The terminal page keeps its look and gains COMMAND / TERMINAL tabs. TERMINAL is a real PTY through node-pty's ConPTY prebuilds, 147x33, with a launcher that is discovered rather than assumed: Hymnix Agent, PowerShell, Claude Code, Codex, Gemini, Ollama and Git Bash, each shown as available or not.
- Hymnix Agent is this app's own kernel in CLI form. It holds no tools and no provider logic; a loopback bridge with a per-run token owns both, so the model can be local, cloud or shared without the CLI knowing. Dangerous tools ask y/N in the terminal.
- node.exe is bundled with the app, because a PTY child cannot run Electron as node and asking every user to install Node first is a trap.

### Tools
- All 22 file, patch, repository, command, terminal and fetch tools moved from the Python gateway into the main process. They answer with the gateway stopped, which is the normal case: the gateway exists for sharing only.
- Ported with their boundaries, not just their features: paths resolve through realpath before the containment test (a junction cannot escape the workspace), web.fetch refuses private destinations including IPv4-mapped addresses and pins the checked IP, timed-out commands are killed as a whole process tree, console bytes are decoded with the console code page.

### Sharing
- The model runs on the host, the hands belong to the caller. /api/tools and /api/files refuse anything that is not a naked loopback call, so a guest cannot ask the host to read the host's own disk.
- A shared session switches to Orbit at once and cannot switch back; disconnecting restores the previous choice.
- POST /v1/messages speaks Anthropic Messages, so Claude Code or an Anthropic SDK can use a model this machine shares. Reasoning is forwarded as a thinking block. The endpoint counts failed keys toward the ban, honours the daily quota, and answers malformed bodies with 400 instead of 500.

### Fixed
- A self-referencing CSS custom property (`.term-shell * { --term-fg: var(--term-fg) }`) invalidated the token inside the terminal and made the selected tab's label invisible.
- PTY sessions and the agent bridge are closed on quit; a failed atomic write no longer leaves a full copy of the file behind.

### Verification
- 143 JavaScript tests and 14 Python tests, typecheck, design tokens, 279/279 contrast pairs across 9 themes, and a production build with no dev hook.

Only user-visible changes are listed. Internal refactors, test scaffolding and machine-specific paths are intentionally omitted.

## [1.4.3] - 2026-11-27

The agent can finally reach the tools it was offered, and the file tools stop damaging files.

### Added

- **Twenty-one agent tools**, all verified in a running app: `job.start/list/output/kill`, `schedule.list/create/update/remove`, `web.search`, `ask_user_question`, `present`, `read_image`, `session_search`, `list_session`, `worktree.list/create/remove`, `lsp`, `run_code`, `agent.wait`, `agent.interrupt`.
- **Real image input.** Attached screenshots are no longer reduced to their file names: the picture travels to the model in each dialect's own shape (OpenAI `image_url`, Anthropic image block, Ollama `images`), and `read_image` can pull one from disk.
- **A real language server.** `lsp` drives `typescript-language-server` for definition, references and outline, following imports and types. The server ships with the app in `resources/lsp-server`.
- **Programs that call tools.** `run_code` runs a Node program in a separate process whose only reach is a `tools.call` bridge back through the approval queue.
- **Concurrent agents.** `agent.send` returns immediately, `agent.wait` collects with one shared deadline, `agent.interrupt` aborts the real request.

### Fixed

- **Editing a large file used to destroy it.** `fs.edit` and `patch.apply` read the first 256 KB and wrote that back over the original, and text mode turned every LF into CRLF. A 380 000 byte file came back 270 882 bytes. Both now read the whole file and write exact bytes; the reply reports before/after.
- **The file tools were scoped to the install directory.** In a packaged build the gateway's root was `resources/`, so `fs.*`, `shell.run` and `term.*` could only touch the app itself. The desktop now tells the gateway which folder the user picked.
- **Tools that were offered could be permanently refused.** `patch.apply`, `web.fetch`, `term.read` and `term.list` were unclassified, which the default policy denies; plugin tools were invisible to it entirely.
- **`lsp` on a folder crashed the main process** with an uncaught `EISDIR`; it now refuses anything that is not a regular file.
- **Approvals showed less than they ran.** `run_code` displayed 600 characters of a 20 000 character program, `job.start` 600 of 4 000, and the gateway clipped argument payloads to 512 characters with no notice.
- **"Allow this session" left the request waiting** and it expired 55 seconds later.
- **The subagent tree could be crashed by a name**: an agent called `__proto__` with a child broke the panel.
- Chinese console output from `shell.run` and the terminal was decoded as UTF-8 on a CP936 system and arrived unreadable.

### Security

- Response bodies for web search are read with a 2 MB budget; argument payloads for content-carrying tools are bounded at 1 MB instead of being rejected at 8 KB.
- The development hook is now compiled out of release builds entirely, and a smoke test asserts it is absent.

### Verified

- `pnpm check`: 138/138 tests, typecheck, design tokens, 279/279 contrast, production build.
- `pnpm smoke:prod`: the shipped bundle boots, has no development hook and renders its shell — and the same check fails a development build.

## Shipped in 1.4.3 — continuable agents and panel accessibility (2026-11-27)

### Added

- **A subagent detail is a working sub-session**: the transcript view now carries a composer, and sending appends to that agent's history through the same completion path the model uses, so a delegated agent can be continued from the panel.
- **Keyboard reordering**: each section grip is a focusable button; ArrowUp / ArrowDown move the section, in addition to drag.
- **The panel is a dialog**: opening moves focus inside, Tab cycles within it, Escape closes it and returns focus to the header toggle.

### Verified

- Arrow keys reorder sections (order persisted), Tab stays inside the panel, Escape restores focus to the toggle, and the detail view shows the `Message lead` composer.

## Shipped in 1.4.3 — section reorder, details, tree and jobs (2026-11-27)

Four session-panel gaps, closed.

### Added

- **Section drag-reorder** — each title carries a grip; the order persists in `hymnix.panel.order.v1`, so the panel keeps the arrangement the reader chose.
- **Hover details per row** — updated time and the last error appear under a row on hover, so the facts are visible without opening anything.
- **Subagent tree and detail view** — agents take an optional `parent`, rows nest with indentation and an expand chevron, and clicking a name opens its transcript inside the panel with a path breadcrumb (`lead/reviewer`) and a back link.
- **Jobs section** — the panel now shows up to four jobs with status and elapsed time, alongside Environment and Subagents.

### Fixed

- The message count in a tree row printed `[object Object]` because it stringified the array instead of its length.
- Job elapsed time was computed from milliseconds but formatted as seconds (a two-second job read as 17 minutes).
- The detail view's back link said "session panel" instead of "back".

## Shipped in 1.4.3 — the session panel (2026-11-27)

### Changed

- **Subagents moved out of Context.** The session panel is a floating panel in the chat view's aside, toggled from the session header — not a settings tab. Hymnix now has the same: a Session panel toggle next to the conversation menu, a right-side panel with an Environment section (working folder, model, mode) and the Subagents section. Escape or a pointer outside closes it; the toggle itself does not count as outside.
- The Context tab is back to system prompt and conversation facts.

### Known gaps (honest)

- No section drag-reorder, no per-row hover details, no nested subagent tree, and no Jobs section in the panel yet.

## Shipped in 1.4.3 — subagents in the session panel (2026-11-27)

### Changed

- **Subagents are a section in the conversation panel, not a page of their own.** The standalone Agents page was removed: it now sits at the top of the Context tab as "Subagents", with the running count in the header, running rows first, then the most recently active, five before the fold, and each row carrying a status dot, its activity (running / idle / failed) and its message count.
- **The Code page is gone.** Navigation belongs to the model as tools, not to a screen, so `code.outline` / `code.definition` / `code.references` stay model-side only.

### Fixed

- The status dot was an `<i>` with no box model, so its width and height were ignored and a failed agent rendered as a large block; it uses `data-state` now instead of borrowing the global `error` class.

## Shipped in 1.4.3 — patches and panels (2026-11-27)

### Added

- **`patch.apply`** — several exact-string edits across files as one transaction: every edit is validated before anything is written, so a patch that names a missing file or an ambiguous string changes nothing. Approval-gated.
- **Agents page** — the named agents with their turn counts, last error and a close button; a delegation survives a restart because the state is persisted.
- **Code page** — symbol input with Find definition / Find references, and a file path with Outline; results show file:line and the matching source line, under the workspace root that was scanned.

### Verified

- `patch.apply`: two files changed atomically; a second edit that could not match left the first file untouched.
- Code page: `streamTurn` resolved to `src/renderer/main.tsx:931` in the real UI; the agents page rendered a persisted reviewer with two messages.

## Shipped in 1.4.3 — named agents and symbol navigation (2026-11-27)

Two more capabilities: several agents with their own history, and code navigation without a language server.

### Added

- **`agent.spawn` / `agent.send` / `agent.list` / `agent.close`** — named agents keep their own transcript (up to six, forty messages each) and are persisted with the app. A failed reply keeps the user turn and records the error, so the next send still has context. The transport is the same non-streaming completion channel as `subagent.run`, now accepting a whole message history.
- **`code.outline` / `code.definition` / `code.references`** — a symbol scan over Python, TypeScript and JavaScript: what a file declares, where a name is declared anywhere in the tree, and every line that mentions it. Paths outside the workspace are refused. It reports the root it scanned, so the model can form correct paths. This is a scan, not a language server: no types, no imports resolution.

### Verified

- Navigation: `streamTurn` resolved to `src/renderer/main.tsx:927`; `consumeRound` had eight references; an outline of `code-nav.ts` returned its declarations with line numbers.
- Agents: a full-history completion against local Ollama returned `agent online`; three unit tests cover uniqueness, the cap, failed-turn retention and closing.

## Shipped in 1.4.3 — persistent terminal (2026-11-27)

One shell that survives across tool calls, so a multi-step command sequence keeps its state.

### Added

- **`term.start` / `term.write` / `term.read` / `term.stop` / `term.list`** — a persistent session (cmd on Windows, sh elsewhere) with a bounded transcript. Reads return only new output since the last read; stopping kills the process tree and hands back what was left. Up to four sessions at once.
- Mutating calls are approval-gated; reads and the session list are read-only.

### Verified

- Through the real gateway: start → approve → write `echo term-approved` → read → stop; the marker came back in the transcript (`SAW True`), and the session list was empty afterwards.

## Shipped in 1.4.3 — subagents, goals and skills (2026-11-27)

The rest of the capability slice, all local: delegation, a durable objective, and on-demand domain knowledge.

### Added

- **`subagent.run`** — hands one self-contained task to a fresh context. The subagent has no tools; it reasons and returns text, and the parent sees it as a tool result. Runs through a new non-streaming completion channel with a 180 s cap.
- **`goal.write` / `goal.read`** — a persistent objective for the conversation with a round budget (1–20). After a turn settles, if the goal is still active, the shell sends the next continuation prompt by itself; completing it is the model's call (`status: complete`).
- **`skill.list` / `skill.load`** — a `skills/<id>/SKILL.md` folder is discovered by the main process (user data, then the app's own folder) and loaded only when a task names it, so domain knowledge is pulled in on demand instead of sitting in every prompt.

### Verified

- Skills: a folder on disk was discovered (`Demo Skill`) and read back through the real IPC.
- Subagent: `gateway.complete` against local Ollama returned `received`.
- Goals: four unit tests cover creation, validation, round consumption and the stop condition.

## Shipped in 1.4.3 — agent-side tools (2026-11-27)

First capability slice: the agent can change the machine, not only read it.

### Added

- **`shell.run`** — one command inside the workspace, with a timeout, capped output, exit code and a process-tree kill on timeout. Danger tool: the gateway asks for approval and the read-only policy refuses it.
- **`fs.edit`** — replaces one exact string (or every occurrence with `all`), so a small change no longer rewrites the whole file. Approval-gated too.
- Both are advertised to the model in the tool loop, so a code-mode turn can build something.

### Verified

- Through the real gateway: `shell.run {"command":"echo agent-ok"}` → approval → `exit_code 0, stdout "agent-ok"`; `fs.edit` turned `before value` into `after value`.

## 1.4.2 — 2026-11-27

The regression 1.4.1 introduced, plus two boundary issues the fifth review found.

### Fixed

- **An approved `fs.write` sent with `data`/`text` still failed.** 1.4.1 normalised the alias after the approval digest was taken, so the callback compared a digest the gateway never stored. Normalisation now happens before the digest at both layers; a real approval of `{"path","data"}` executes and returns its result.
- **The proxy-trust flag was persisted.** A crash while a tunnel ran left it `True` on disk, so a later launch trusted `CF-Connecting-IP` without a tunnel. It is runtime-only now: `_save_cfg` strips it and startup forces it off.

### Security

- **A malformed single `Content-Length`** (non-numeric) used to be read as zero and left the connection open. It is rejected with `400 invalid_content_length` and the connection closes; `_read_body` no longer silently falls back to zero.

### Housekeeping

- Removed the dead `translateText` / `ATTRS` / `observer` leftovers from `i18n.ts`.
- HANDOFF no longer claims the tool loop is read-only or that jobs are memory-only.

## 1.4.1 — 2026-11-27

Fixes from the fourth review: four defects in the code that shipped in 1.4.0, plus two request-boundary holes.

### Fixed

- **"Always allow" could silently revoke itself.** The confirm button ran a toggle, so a tool that was already auto-approved was removed from the allowlist while the current request was approved. Adding and removing are separate actions now: an allowed tool shows **Revoke always-allow** and clicking it only revokes, without deciding anything.
- **The approval row never disabled while answering.** The in-flight state was declared but never set, so a double click could decide the same request twice. It is set and cleared around the decision now.
- **Plugin handlers could run their side effects twice.** If a handler raised `TypeError`/`ValueError` after doing work, the wrapper retried it without arguments. The calling convention is decided by the signature only; exceptions propagate.
- **`automation.update()` mutated before validating.** A rejected rule left the live task half-edited. Values are validated into locals first, then applied.

### Security

- **Duplicate `Content-Length` headers** are rejected with `400 conflicting_content_length` and the connection is closed (verified with a raw socket: one response).
- **GET / HEAD / DELETE with a body** are rejected with `400 body_not_allowed`; previously the unread bytes could be parsed as the next request on a keep-alive connection.
- **`_save_cfg()` did not exist.** Tunnel code called it inside `try/except: pass`, so the forwarded-header flag never persisted; it now writes the configuration atomically.
- **Tunnel trust no longer switches on before the tunnel works.** The flag is set only after cloudflared spawns, and a failed start leaves it off.
- **`fs.write` names one contract.** `data`/`text` are normalised to `content` before validation, and the schema requires `path` + `content`, so the model no longer sees a contract it cannot satisfy.

## 1.4.0 — 2026-11-26

The six capabilities the desktop shell was missing, four provider dialects behind one composer, and three rounds of security review closed.

### Added

- **Automation.** A scheduled-prompt page: once, every N minutes, daily or weekly. When a task is due the app opens a fresh conversation and sends its prompt; missed runs collapse into a single catch-up delivery instead of replaying a backlog (a rule-plus-next-occurrence model).
- **Plan tab.** A fourth conversation view. Orbit publishes steps through a `todo_write` tool call and the tab renders them with live status, per-step duration and the evidence behind each step (tool calls, approvals, plan rewrites). Any step can also be marked done or skipped by hand, and the tab badge tracks `done/total`.
- **Approval inbox.** The title-bar badge (Ctrl+Shift+A) opens a drawer: pending requests sorted by risk, each row expanding its redacted arguments, batch allow/deny, and per-tool "always allow" (persisted) or "allow this session". Decisions are archived; a request that arrives while the window is in the background raises an OS notification.
- **Background jobs.** Long commands, model downloads and gateway restarts share one Jobs page: streamed output, elapsed time, exit code, and a cancel that kills the whole process tree.
- **Editable shortcuts.** Ctrl+/ opens a reference sheet; Settings → Shortcuts records a new combination inline, names the command that already owns a duplicate (fixed keys included), and stores only the changes.
- **Four provider dialects.** Native Ollama `/api/chat` (frame-by-frame streaming, structured `tool_calls`, no key), OpenAI-compatible `/v1/chat/completions`, Anthropic `/v1/messages` with `tool_use`/`tool_result` blocks, and OpenClaw with its agent header. A pasted address is recognised by shape, and all four carry tool calls.
- **Risk acknowledgements.** Turning on full access, or "always allow" for a tool, opens a dialog that names the blast radius and requires a tick.
- **Sharing carries the monitor.** Service details, connected clients and recent activity moved into the Sharing page; the rail drops to eight entries.

### Changed

- **The gateway is optional.** Health, model list, load/unload/delete, Ollama start and a local chat turn all talk to Ollama directly, so stopping the gateway no longer stops the app.
- **"Always allow" answers the request.** It now approves the pending call and remembers the preference in one action, the way the approval card does; the row disables while the answer is in flight.
- **Language switching is reversible.** The DOM-rewriting translator is gone; every string goes through `t()`.
- **Docs state the truth about signing.** README and `docs/SIGNING.md` say the builds are unsigned.

### Fixed

- **A 1.4.0 build could not start its own gateway.** The readiness gate only accepted 1.3.x, so every 1.4.0 install failed with an invalid readiness record. Fixed, with a regression test.
- **Approving a tool call never worked.** The shell sent a different verdict word than the gateway accepts and parsed the reply as another shape; `fs.write` was also missing `import tempfile`, so approved writes raised an exception. The full loop now runs and returns the tool result.
- **The gateway's auto-approve branch was `if True:`**, so every tool ran unattended and the approval queue was dead code.
- **Local turns sent `reasoning_effort`**, a picked model had to be preloaded, and a tool call written as text was not recognised.
- **Starting Ollama when it is not installed** no longer takes the main process down.
- **An English session sent the literal `CODE_MODE_PROMPT` key** instead of a real system prompt.
- **The approval window was 90 s against a 60 s gateway TTL**; it is 55 s now.
- **Shortcut conflicts ignored fixed keys**; an empty batch selection approved everything; a stopped reply showed no marker; restart skipped cleanup.
- **Security (three review rounds).** Plugin sandbox escape through exception tracebacks (and `type`/`object` removed inside it); admin-API bypass through encoded paths, now decoded repeatedly with the normalised path forwarded; chunked and OPTIONS request smuggling, now rejected at the door with the connection closed; error responses that corrupted the next keep-alive request; cloudflared hashed over the whole file; forwarded headers no longer trusted by default and stripped when proxying; MCP commands limited to known runtimes with no shell metacharacters; preview restricted to the app's own folders; a token never sent over plain http to a remote host; `terminal.unsubscribe` no longer kills the process.
- **Legacy Tk console listens on `127.0.0.1`**, not `0.0.0.0`.

## 1.3.3 — 2026-11-24

### Added

- Phase 0 of the 2.0 redesign: one semantic token layer (`--bg`, `--text`, `--accent-fill`, status and console tokens), one theme file per preset, and locally bundled Inter and JetBrains Mono (no CDN).
- Three new themes: Ink green (deep green on ivory), Honey crimson (crimson on honey) and Graphite gold (metallic gold on graphite). Nine presets in total; each one declares its light or dark mode.
- Theme files are wired into a dedicated theme manager, so the theme picker lists all nine presets and remembers the choice.
- Rebuilt the workspace shell with a collapsible sidebar, a responsive chat inspector and a consistent flat component style.
- One component language across the app: six button levels, chips and status pills, hover and focus tooltips with the keyboard hint, and skeleton rows while a list loads.
- The model picker is a searchable combobox that marks which models fit your GPU.
- Sharing shows a password strength meter, a QR code for the public link that is generated on this device, and the list of people connected with a one-click disconnect.
- Connect to a friend now diagnoses the failure in plain language (wrong password, unreachable host, version mismatch) and keeps favourites for the hosts you use often. Admin and cloud keys are stored in the Windows credential vault instead of a plain JSON file.
- Chat reports token speed while generating and per reply, can branch a new conversation from any reply, and keeps the partial answer when the connection drops with an inline Retry.
- Attach files by button, drag and drop, or paste; attachments show as removable chips.
- Slash commands in the composer: /model, /clear, /export and /system.
- Code blocks can wrap and save as a file.
- Downloads check free disk space before starting, notify you when they finish, and show a progress ring in the sidebar.
- A three-step first-run card walks from starting the model service to downloading a model and sending the first message.
- Settings gained a per-section Reset to default, `Restart needed` chips with a sticky restart bar, and an autosave confirmation.
- A "What's new" card appears once per version.
- **One chat core, three wire protocols**: alongside the existing OpenAI-compatible path, Hymnix now speaks **Anthropic's Messages API (what Claude Code uses)** and an **OpenClaw gateway**. Pick the protocol in Sharing & connections -> API providers; each one brings its own default address and model name.
- Anthropic: requests go to `POST /v1/messages` with `anthropic-version: 2023-06-01` and `x-api-key`. System prompts move to the top-level field, consecutive same-role turns are merged, `thinking_delta` maps onto the existing reasoning pane, and `max_tokens` is configurable per provider.
- OpenClaw: defaults to `http://127.0.0.1:18789`, writes the model field as `openclaw/<agent>` and sends `x-openclaw-agent-id`. An agent name can be set on its own; otherwise `openclaw/default` is used. When the endpoint is disabled the app names the config key that turns it on.
- All three protocols share one streaming event shape: text, reasoning and errors are normalised in the main process, so the UI and the chat pipeline stay protocol-agnostic.
- "Fetch models" reads the provider's model list with the right headers and shows the ids as clickable chips; "Test" lists models first and falls back to a one-token probe, reporting round-trip time.
- The chat page now uses a focused layout: conversation and composer share a centred 760px reading column, a new session stacks heading, composer and example prompts down the middle, and the right-hand inspector starts collapsed behind "Chat settings".
- The composer gained a Chat / Code switch: code mode injects a coding-agent prompt (state paths and minimal diffs, confirm destructive work first) while every other control - attachments, slash commands, stop, token speed - behaves identically in both modes.
- Added Light, Dark and Auto appearance, live theme previews, spacing density, text scaling and reduced-motion controls.
- Conversations autosave into searchable history with pin, delete and undo; messages support copy, edit and resend, regenerate, and turn deletion.
- Chat and management screens now show explicit service/setup states, with focused model, sharing and monitoring views.
- Added a desktop plugin center backed by the isolated gateway plugin manager; new installs remain disabled until permissions are reviewed.
- Revoking a granted plugin permission unloads and disables that plugin immediately.
- Wired Files and Logs navigation to their existing screens and made the native window background follow the selected appearance mode.

### Changed

- The sidebar follows one arrangement: new chat, workspace and page navigation at the top, recent conversations below them taking the remaining height. One scroll column, and labels no longer sit on top of conversation rows.
- Your messages are right-aligned bubbles; replies are left-aligned body text without the two large avatars.
- Appearance lost the light/dark/auto switch and the hover preview: clicking a theme card switches to it, thumbnails use each theme's real colours, and one card per row is selected.
- The composer no longer duplicates the model and reasoning pickers, which live in the right-hand panel.
- Collapsing the sidebar now leaves only centred icons instead of stacked or clipped labels.
- Removed every search box (title bar, sidebar, chat header, settings) and the command palette.
- The empty-state mark is the original star again, without the circle plate and orbit rings added earlier.
- UI text uses the Windows text face and sits about 1px larger, which reads better at these sizes.
- Sidebar conversations follow the Claude and ChatGPT pattern: one single scroll column with single-line titles, instead of a small nested scrollbox that clipped rows. The workspace selector is a quiet row, and the footer stays pinned.
- Text scaling stays usable up to 150% and long labels wrap instead of clipping; touch targets grow to 44px on touch screens.
- Chat completion is announced once to screen readers instead of on every token, and reduced-motion and forced-colors settings are respected throughout.
- The six existing presets keep their 1.3.2 values through a compatibility layer, so this release changes no existing colours.
- The main list now carries only pages that do real work: Chat, Models, Sharing & connections, Plugins, Changelog and Sponsor, plus Monitor and Terminal for developers. Files, Tools and Approvals are gone.
- Monitor and Terminal are no longer folded into a collapsible developer group; they are always visible.
- The help menu is gone: Changelog and Sponsor sit in the main list, and the shortcut list stays in Settings.
- Every page has a Back control (Alt+← works too) that returns to the page you came from.
- Text size finally scales type instead of only spacing: a label at 100% is 12px, at 130% it is 15.6px. The range is capped at 150%.
- Startup and runtime keeps three switches: client beta, run at system startup, start in fullscreen.
- The cache and data folders show their real paths with an Open folder button, and "How to open previews" became "File preview" with a clearer pair of choices.

### Fixed

- The status pill no longer clips its label or leaves a sliver beside it: the header and connection bar wrap below 1360 px instead of cutting pills.
- Fixed a stray brace left by the theme migration that broke the stylesheet build.
- Both theme rows could show a tick at the same time. Only the active theme is ticked now: choosing a light theme clears the dark row and vice versa.

### Tooling

- The token contract is enforced: a design-token check fails the build on any hard-coded colour in component CSS, and a WCAG AA contrast check covers 21 pairs in each of the nine themes.
- A component gallery (`Settings > Component gallery`) renders every component in every state, and a Playwright baseline captures every page in every theme (135 images) for visual diffs.
- The terminal command hint is no longer clipped at the bottom edge.
- The switch off-state is visible again with a stronger track colour.

## 1.3.2 — 2026-11-20

### Added

- Two color themes: **Deep sea blue** (navy #122E8A on soft cream #F5EFEA) replaces Daylight as the light theme, and **Neon black** (electric green #00FE92 on a true black canvas) is a high-contrast dark theme. Six presets in total; a saved theme that no longer exists falls back to the default.
- Chat follows streaming replies while you stay at the bottom, keeps your reading position when you scroll up, and offers a button back to the latest reply. The turn markers on the right jump to a turn and bold the active one.
- Local Ollama downloads show live progress and speed, and can be paused, resumed, or canceled. Resuming continues from the data Ollama kept; canceling and pulling again starts a fresh request.
- The expanded Ollama catalog filters by publisher, license, download size, and estimated GPU memory, and searches by name or publisher.
- Experimental: the built-in terminal accepts reply text pushed by a local script over a loopback-only endpoint with a rotating token. The app only displays that text in the terminal. It does not forward it to a model, and it does not read or control the third-party client that produced it.

### Changed

- Closing the Windows desktop app stops the background gateway and the other processes the app started, so nothing keeps running after exit.
- The Windows installer closes the previous installation and its leftover gateway before upgrading, without touching an Ollama you launched yourself.
- Ollama can be started from the app. An Ollama started separately afterwards is picked up automatically instead of requiring an app restart.

## 1.3.0 — 2026-11-17

### Added

- Integrated host/guest mode: one app can host a model server for friends or connect to a friend’s machine.
- Share identity: host name, share password, and a public tunnel with a one-click start, restart and ready state.
- Connection screen: address, share name and connection password; model list and chat follow the connected machine.
- Cloud API as a second chat source, with saved endpoint, model and key (key is masked after saving).
- Downloadable model catalog (30+ entries) with search, next to the installed model list.
- Terminal console: status strip, live tunnel log, and commands for status, models, loading, tunnel control, hardware info and gateway config.
- Chat: markdown rendering, code blocks with copy, and a collapsible thinking-process panel for reasoning models.
- Right control panel: model picker, reasoning effort, conversation save/load/export, GPU, VRAM, AI and RAM telemetry.
- In-app preview pane (Chromium) for local files and URLs, or open in the default browser instead.
- Settings: beta channel flag, run at startup, fullscreen start, display scaling, smooth scrolling, GPU acceleration, cache location and preview mode.
- Star banner linking to the repository.

### Changed

- Window uses a custom title bar; the native menu bar is removed.
- Gateway tab is now a first-class page instead of being buried in settings.
- History shows saved conversations rather than gateway request logs.
- The “Logs” page was replaced by this changelog.
- Language switching now also covers theme names and settings labels.

### Fixed

- Enter sends the message; Shift+Enter inserts a newline.
- The model no longer receives an injected timestamp, so a plain greeting is answered as a greeting.
- The tunnel cannot start without a share password, and its state stays consistent with the buttons.
- Ollama can be started from the UI when the model service is offline.
- Status dots render at the intended size.
- Sponsor and mail links open correctly, and e-mail addresses copy to the clipboard.

### Removed

- Empty placeholder pages (projects, files, tools, approvals, plugins) are no longer in the navigation.
- The unused settings tab strip was removed.

## 1.2.0

- 17 pages in a single window, bubble chat with avatars, code copy, terminal console with status strips.
- Five languages, 418 translation keys.

## 1.1.0

- First public build with the local gateway and local model support.

---

