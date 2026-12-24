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
