/**
 * The in-app changelog.
 *
 * Source of truth: the Feishu requirement base ("需求及 Bug 管理 底表", 需求管理,
 * 139 records, 2026-11-16 … 11-27) for everything up to 1.4.3, and the repository's
 * own Chinese changelog for 1.5.0 onwards, which the base does not cover yet.
 * Items keep the base's own wording; the page groups them by priority so a reader
 * sees what was关键 and what was routine.
 */

export type ChangelogItem = { /** Short tag shown before the sentence, in both languages. */ label?: { zh: string; en: string }; zh: string; en: string };
export type ChangelogSection = { title: { zh: string; en: string }; items: ChangelogItem[] };
export type ChangelogRelease = {
  version: string;
  date: string;
  latest?: boolean;
  headline: { zh: string; en: string };
  sections: ChangelogSection[];
};

export const CHANGELOG: ChangelogRelease[] = [
  {
    "version": "1.7.0",
    "date": "2026-12-21",
    "latest": true,
    "headline": {
      "zh": "精致外壳、Orbit / AI 双模式，以及完整供应商与 Claude Code 入口",
      "en": "A refined shell, two clear Orbit/AI surfaces, full provider presets and a working Claude Code entry"
    },
    "sections": [
      {
        "title": {
          "zh": "界面与交互",
          "en": "Interface and interaction"
        },
        "items": [
          {
            "label": {
              "zh": "迭代",
              "en": "updates"
            },
            "zh": "HTML/JSON 导出（/html、/json、行内 Markdown、自定义文件名、历史/分聊/命令面板入口）、分聊工具隔离与多参考图、DashScope/MiniMax 原生媒体协议；computer.list_windows processName 过滤，UIA automationId/index/windowHandle/scroll_into_view/focus 与 TogglePattern toggleState、SelectionItemPattern isSelected、ValuePattern isReadOnly 与 HelpText、acceleratorKey/itemStatus/isRequiredForForm/isKeyboardFocusable/hasKeyboardFocus；UI outline 节点含 helpText/value；TextPattern 正文/选区；HTML 导出 ## / ### 标题、> 引用块、- / 1. 列表（含 - [ ]/- [x] 任务复选框）、斜体/删除线与分隔线；设置/历史搜索 Escape 清空；computer.click 支持 clickCount 1/2 双击、holdMs 按住时长与 ctrl/shift/alt/meta 修饰键；新增 computer.scroll 滚轮滚动、computer.drag 拖拽（含修饰键）、computer.hover 悬停、computer.toggle_mouse 鼠标按下/释放与 keypress 修饰键；会话菜单/命令面板/历史菜单新增「复制会话为 Markdown」；命令面板/设置侧栏接入归一化分词模糊评分并新增刷新/重启网关与复制上一条回复动作；压缩摘要保留助手结论与工具证据（实时 evidence 已接入自动/手动压缩）；品牌徽标换为「未来轨道」青白标识（白底/透明底源文件存 assets/brand） 与 RangeValuePattern rangeValue/rangeMinimum/rangeMaximum；设置侧栏搜索、Ctrl+F、共享页网关版本徽标。",
            "en": "HTML/JSON export (/html, /json, inline Markdown, custom filenames, history/sidechat/command-palette entries), sidechat tool isolation and multi-reference images, DashScope/MiniMax native media protocols; computer.list_windows processName filter and UIA automationId/index/windowHandle/scroll_into_view/focus and TogglePattern toggleState, SelectionItemPattern isSelected, ValuePattern isReadOnly and HelpText, acceleratorKey/itemStatus/isRequiredForForm/isKeyboardFocusable/hasKeyboardFocus; UI outline nodes include helpText/value; TextPattern text/selection; HTML export ##/### headings, > blockquotes, - / 1. lists with - [ ]/- [x] task checkboxes, italic/strikethrough and horizontal rules; Escape clears settings/history searches; computer.click clickCount 1/2 double-click, holdMs hold duration and ctrl/shift/alt/meta modifiers; new computer.scroll wheel scrolling, computer.drag with modifiers, computer.hover, computer.toggle_mouse press/release and keypress modifiers; Copy conversation as Markdown added to palette/menus; command palette/settings unified normalized fuzzy search ranking and gateway refresh/restart plus copy-last-reply actions; compaction summary keeps assistant conclusions and tool evidence (live evidence wired into auto/manual fold); brand mark replaced with the white-background Future Orbit logo (cutout and source in assets/brand) and RangeValuePattern rangeValue/rangeMinimum/rangeMaximum; settings search, Ctrl+F and gateway version badge."
          },
          {
            "label": {
              "zh": "布局",
              "en": "layout"
            },
            "zh": "重做 280px 侧栏、两行会话头部、主题色页签与 880px 阅读列。",
            "en": "Rebuilt the 280px sidebar, two-row conversation header, theme-accent tabs and 880px reading column."
          },
          {
            "label": {
              "zh": "分区",
              "en": "surfaces"
            },
            "zh": "Orbit 与普通 AI 常驻双侧切换；普通 AI 隐藏工具策略和执行页签。",
            "en": "Persistent Orbit/AI switch; plain AI hides tool policy and execution tabs."
          },
          {
            "label": {
              "zh": "输入卡",
              "en": "composer"
            },
            "zh": "20px 圆角悬浮输入卡、统一的按压和焦点反馈。",
            "en": "A floating 20px-radius composer with consistent press and focus feedback."
          },
          {
            "label": {
              "zh": "排版",
              "en": "typography"
            },
            "zh": "界面主字体改为内置 DM Sans，英文问候用 Source Serif 4，中文问候用 Noto Sans SC；会话 14/24、侧栏与控件 14/20，顶栏加入可用菜单，全局导航在 Workspace 上方完整展开。",
            "en": "The UI now uses bundled DM Sans with Source Serif 4 for English greetings and Noto Sans SC for Chinese; conversation 14/24, sidebar and controls 14/20, working titlebar menus, and global tools fully expanded above Workspace."
          },
          {
            "label": {
              "zh": "中文",
              "en": "Chinese"
            },
            "zh": "内置 Noto Sans SC 全量中文字体；全站只用一套字号与字重：页面标题 20/28、区块标题 15/22、正文与标签 14/22、按钮与输入 14/20、辅助信息 12/18、终端 14/24、代码 12/20，字重只用 400/500/600，不再出现 10/10.5/11/12.5/13/13.5/14.5 等零碎字号与 450/550/650 等中间字重。所有表单控件统一 36px 高、8px 圆角与同一焦点环，并补齐终端、设置、插件、自动化与推理等级的中文文案；移除标题、按钮下方重复的解释小字。",
            "en": "Bundled the full Noto Sans SC family. One type scale and three weights (400/500/600) now cover the app: page titles 20/28, section titles 15/22, body and labels 14/22, buttons and inputs 14/20, meta 12/18, terminal 14/24, code 12/20; no 10–13.5px fragments or 450/550/650 weights remain. Form controls share a 36px height, 8px radius and one focus ring. Added Chinese copy for terminal, settings, plugins, automation and reasoning labels, and removed duplicate explanatory microcopy below titles and buttons."
          },
          {
            "label": {
              "zh": "回退",
              "en": "rewind"
            },
            "zh": "新增回退功能：每条用户消息的操作行新增回退按钮，可在当前会话内撤回该消息及之后的对话，并按需一并恢复这些轮次里由 Orbit 文件工具改过的文件；支持 /rewind 与 /undo 选择消息。每个会话保留最近 50 个检查点。",
            "en": "Added conversation rewind: every user message gets a rewind action that trims that turn and everything after it in place, optionally restoring files changed by Orbit's file tools; /rewind and /undo pick a message. The latest 50 checkpoints per conversation are kept."
          },
          {
            "label": {
              "zh": "上下文",
              "en": "context"
            },
            "zh": "新增上下文页：新增侧栏一级「上下文」页，含 7 天 token/费用与对话 KPI、7 天柱状图、最近 28 天活动热力图、提问/回复占比环图和可筛选/搜索的会话卡片（点击跳到该会话的 Context 标签页）；Context 标签页显示占用条、组成、剩余 token、折叠数与最近 8 条演变；/context 在对话里输出同样的报告。",
            "en": "Added a Context page: a top-level Context page in the sidebar shows 7-day token/cost/conversation KPIs, a 7-day bar chart, a 28-day activity heatmap, a prompt/reply mix donut and filterable session cards that jump to that session's Context tab; the Context tab keeps the usage bar, breakdown, remaining tokens, folded count and latest 8 evolution entries; /context reports the same summary in the conversation."
          },
          {
            "label": {
              "zh": "搜索",
              "en": "search"
            },
            "zh": "内化搜索核心：web.search 支持 Bing、百度、DuckDuckGo、360、SearXNG 自动顺序回退；设置新增搜索分区，可启停引擎、调整顺序、填写 SearXNG 地址并测试已启用引擎；返回实际生效引擎、失败尝试与回退说明，401/402 冷却 10 分钟、403/429 冷却 60 秒、5xx/超时重试一次。",
            "en": "Added unified web search: web.search now falls back across Bing, Baidu, DuckDuckGo, 360 and SearXNG; Settings gained a Search section for engine toggles, ordering, a SearXNG URL and an enabled-engine test. Results name the engine used and failed attempts; 401/402 cool down for 10 minutes, 403/429 for 60 seconds, and 5xx/timeouts retry once."
          },
          {
            "label": {
              "zh": "分聊",
              "en": "side chat"
            },
            "zh": "内化右侧分聊：\/side、Ctrl+Alt+S、选中对话文字后的「分聊」按钮，以及右侧栏分聊列表/输入框；分聊从当前主会话分叉，独立保存且不出现在左侧会话列表。分聊接入共享流式 agent 执行器：代码模式下可调用 Orbit 工具并通过统一审批，流式输出，工具结果回到分聊；右侧栏改为与主对话并排的独立列，消息、分叉分隔线与圆角输入框沿用主聊天视觉。边界：分聊里的工具改动暂不进入 rewind 检查点。",
            "en": "Added side chat: /side, Ctrl+Alt+S, a Side chat action on selected conversation text, and a right-panel list plus composer. A side chat forks the current conversation, is stored locally and stays out of the left sidebar. It uses the shared streaming agent executor: in Code mode it can call Orbit tools through the same approvals, stream output and feed tool results back into the side thread. The right sidebar is an in-flow column beside the conversation with matching message styling, a fork divider and a rounded composer. Boundary: side-chat tool edits are not yet recorded in rewind checkpoints."
          },
          {
            "label": {
              "zh": "界面",
              "en": "ui"
            },
            "zh": "界面收敛：空态只保留问候语、输入框和 starter 胶囊，模型服务状态合并成输入框上方的单行状态条；移除底部常驻 GPU/VRAM/RAM 硬件数据；侧栏保持全部 10 个全局入口常驻（Models/Context/Terminal/Automation/Jobs/Gateway/Plugins/Monitor/Changelog/Support 双列网格，不折叠任何入口）；阅读列收窄到 780px、空态与对话态输入框等宽；模型面板收窄为 400px 浮层；标题栏去掉重复 Orbit 胶囊并新增可见「分聊」按钮；侧栏激活项改为中性灰底；输入栏新增上下文占用环，点击打开 Context 页；分聊快捷键 Ctrl+Alt+S 纳入快捷键设置表，可重绑定并检测冲突；设置新增「高级」分组，成本/钩子/记忆从常规移到高级，常规只保留语言与工作区；分聊工具调用现在拥有独立 rewind 检查点（主会话与分聊可并行回退），分聊用户消息新增「回退文件」按钮，审批弹窗不再关闭分聊面板、全部处理后抽屉自动收起；分聊重新支持 read_image，图片进入分聊自己的下一轮上下文（最多 4 张、超出丢弃并提示），不会污染主会话的图片上下文；todo_write 也已恢复，分聊把计划持久化在自己的 side-<id> 计划槽位，不触碰主会话计划；goal.write 也已恢复，分聊目标持久化在 hymnix.goals.v1 的 side-<id> 槽位，不触碰主会话 goal；present 也已恢复，分聊交付物保存在该分聊记录里并显示在分聊面板（最多 4 个），不污染主会话 deliverables；ask_user_question 也已恢复，分聊可打开共享提问弹窗并由用户回答后继续，弹窗期间分聊面板保持打开，已有提问未结束时新提问返回 ask_in_progress；分聊排除工具列表现已清空；computer.get_element / computer.invoke_element 支持按 automationId 匹配 UIA 控件，并新增 index（0-99）选择同名/同 automationId 的第 n 个 enabled 匹配（elementName 与 automationId 至少提供一个，可组合）；新增 computer.get_element 只读工具读取 UIA 元素元数据与 ValuePattern 值（密码字段脱敏并标记 isPassword）；新增 computer.invoke_element：通过 UIA 按窗口标题与控件名执行 Invoke/Toggle/SelectionItem/ValuePattern，不移动鼠标不切换焦点（需审批；可用 value 设置文本控件；新增 action 支持 invoke/toggle/select、expand/collapse、scroll_*/page_* 的 ScrollPattern 滚动、scroll_into_view 的 ScrollItemPattern 与 focus 的 SetFocus）；；computer.screenshot 新增可选 windowHandle（从 computer.list_windows 获取），用 PrintWindow 直接截取指定窗口、不要求窗口在前台；设置页图像生成结果现在统一保存到工作区 `.orbit/generated/`，IPC 结果返回 `path`（与媒体工具一致）；图像生成新增 MiniMax 原生协议自动识别（base 主机含 minimax 时走 `/image_generation`，映射 aspect_ratio、base64/url 响应与 `subject_reference` 参考图，解析 `base_resp` 错误码）；media.generate_image 支持 referenceImagePaths 多参考图（最多 4 张、单张 8MB；OpenAI 兼容编辑多图用 image[]、单图保持 image；Qwen 同步编辑按顺序写入多个 image content；MiniMax 图像集成限 1 张并明确报错；设置页「图像与视频」也支持多参考图：文件选择 multiple、缩略图列表可逐张清除、超过 4 张提示，IPC media-gen:image 解析 referenceImages）；设置页已保存的生成图现在渲染为可点击按钮（title 为 .orbit/generated 路径），点击调用 preview.open 直接打开；记忆存储原子写对 Windows 瞬时 EPERM/EBUSY/EACCES 重命名失败重试最多 4 次（20/40/60/80ms），失败时清理临时文件；远程连接 /health 轮询现在校验远端 gateway 版本（渲染层 gatewayCompatible 抽到 lib/gateway-version.js），主次版本不匹配时把连接状态置为 degraded 并显示版本不兼容提示；命令面板（Ctrl+K）补齐上下文/监控/共享页面入口，并列出全部设置分组（设置 · 分组名）可直接跳转；设置页内 Ctrl/Cmd+F 聚焦并全选设置搜索框，切换设置分组时内容区滚回顶部；设置侧栏新增搜索框：按翻译后的分组名过滤设置项，输入时若当前分组不匹配自动跳到第一个匹配分组，无匹配时显示提示；设置页图像/视频新增协议下拉框（图像 自动/OpenAI 兼容/MiniMax 原生/DashScope 同步/DashScope Qwen 异步；视频 自动/通用异步/MiniMax 原生），保存为 imageGenProtocol / videoGenProtocol，mediaGenerationProviderConfig 与其他工具共用覆盖逻辑；DashScope wan2.6-image 支持多参考图编辑（content 为 text 后接多张 image；参数 size 用 1K/2K/4K 并按 1280*1280→1K、其余→2K 映射，enable_interleave:false）；DashScope 主机且模型为 wan*、qwen-image-max 或 qwen-image-2* 时走同步多模态图像协议（`/api/v1/services/aigc/multimodal-generation/generation`，映射尺寸、prompt_extend/watermark，解析 output.choices 图片与错误码；qwen-image-max/2* 支持 referenceImage 以 image data URL 加入 messages content）；DashScope 主机下 qwen-image / qwen-image-plus 走异步图像协议（X-DashScope-Async 提交并轮询 /tasks/{id}，解析 results URL、job_failed 与 poll_exhausted）；MiniMax 视频主机自动启用原生 text-to-video 协议（/video_generation 提交、/query/video_generation 轮询、file_id 经 /files/retrieve 取 download_url；首尾帧以 data URL 写入 first_frame_image/last_frame_image，仍为 JSON 提交，单帧沿用 8MB 限制）；会话搜索常驻侧栏，会话列表按「已置顶 / 最近」分组；Jobs 空态改为单卡；窄窗（≤1024px）只把侧栏缩到 248px，全部 10 个入口、工作区、搜索与会话始终可见，不折叠、不悬浮覆盖主内容。侧聊气泡/输入栏重复 CSS 定义已合并去重，保留唯一语义规则；type-census 与 sidechat 探针通过。",
            "en": "UI refinement pass: the empty state now keeps only the greeting, composer and starter pills, with model-service status collapsed into a single line above the composer; removed the permanent GPU/VRAM/RAM footer; kept all ten global sidebar destinations visible in a two-column grid (no entry folded into a More menu); narrowed the reading column to 780px and matched empty/conversation composer widths; limited the model picker to a 400px popover; removed the duplicate Orbit chip from the header and added a visible Side chat button; neutralised active sidebar highlighting."
          },
          {
            "label": {
              "zh": "网关与远程",
              "en": "gateway & remote"
            },
            "zh": "修复网关与远程连接：本地子代理/complete 统一走 Ollama 直连，不再 401；显式区分 local/cloud/remote 回合目标，无密钥云端不再收到本地网关 key；非 loopback 的明文 HTTP 禁止携带密码或 token，/health 不再附带 Authorization；网关崩溃自动退避重启（有上限），外部网关心跳失败回退自有进程；Sharing 页展示网关错误并可重启，在线客户端数使用真实数据；共享网关支持主机所选云 provider；修复 Ollama 工具消息转换、断开客户端改为临时封禁、客户端断开后停止上游生成、配置热更新与密钥轮换、隧道并发控制、原子写配置；补全 provider 探测与流式完整性检查；Remote 页显示连接错误与实时 Connected 状态，连接时校验网关版本兼容性，remote 心跳每 15 秒并在失败时退避到 60 秒。",
            "en": "Gateway and remote fixes: local subagents/complete now use direct Ollama routing without 401; explicit local/cloud/remote turn targets stop keyless cloud endpoints from receiving the local gateway key; non-loopback plain HTTP rejects password/token secrets and /health no longer sends Authorization; managed gateways auto-restart with bounded backoff while failed external probes fall back to an owned gateway; Sharing shows gateway errors with a restart action and uses real online-client data; shared gateways can route through the host-selected cloud provider; fixed Ollama tool message conversion, temporary client bans on disconnect, upstream cancellation on client disconnect, hot config reads and key rotation, tunnel concurrency, atomic config writes, plus provider probe and incomplete-stream checks; the Remote page now shows connection errors and live Connected state, checks gateway version compatibility on connect, and polls remote health every 15 seconds with backoff to 60 seconds on failure."
          },
          {
            "label": {
              "zh": "媒体理解",
              "en": "media lens"
            },
            "zh": "接线媒体理解工具：新增只读的 media.read_image、media.read_video、media.read_audio，返回结构化证据；图片读取头/元数据，视频用 ffprobe/ffmpeg 有界抽帧（默认 6、上限 12，不生成临时文件、不返回 base64），音频默认元数据、可选转写。缺少 ffmpeg/ffprobe、视觉 provider 或转写 provider 时明确报错并保留 attempts/failures；路径受工作区与授权目录约束；图片/音频可选走现有 provider 路由并标注来源。",
            "en": "Wired media understanding tools: read-only media.read_image, media.read_video and media.read_audio return structured evidence; images read headers/metadata, videos probe with ffprobe/ffmpeg and sample bounded frames (6 default, 12 cap, no temp files or base64), audio returns metadata with optional transcription. Missing ffmpeg/ffprobe, vision provider or transcriber produces explicit errors with attempts/failures; paths are constrained to the workspace and granted roots; optional provider routing uses existing profiles and records its source."
          },
          {
            "label": {
              "zh": "付费搜索",
              "en": "paid search"
            },
            "zh": "新增 Exa、Tavily、Firecrawl、Parallel 付费搜索适配（密钥从选项或环境变量读取，缺失时明确 provider_unconfigured），并实现多引擎并发合并后端：最多 3 个并发、单引擎超时/冷却、URL 归一化去重、保留命中来源与每引擎 attempts、合并结果最多 20 条。设置页新增 Exa/Tavily/Firecrawl/Parallel 密钥输入并随设置保存、重置清空，付费引擎可在引擎列表启用；新增 multi_search 工具与 web:multi IPC，模型可并发合并多引擎结果。当前付费引擎需在设置里填密钥并启用，或由工具显式指定 provider。",
            "en": "Added Exa, Tavily, Firecrawl and Parallel paid search adapters (keys from options or env, explicit provider_unconfigured when missing) and a multi-engine merge backend: at most 3 concurrent engines, per-engine timeout/cooldown, normalised URL dedupe, source attribution and per-engine attempts, merged output capped at 20. Settings now has Exa/Tavily/Firecrawl/Parallel key inputs persisted with settings and cleared on reset, paid engines can be enabled in the engine list, and the new multi_search tool plus web:multi IPC let the model concurrently merge several engines. Paid engines require a saved key and enabled engine, or an explicit provider."
          },
          {
            "label": {
              "zh": "图像与视频生成",
              "en": "image & video generation"
            },
            "zh": "新增图像/视频生成核心模块与 26 个单测：OpenAI 兼容 /images/generations（b64_json/url、最多 4 张、尺寸白名单、5xx 重试一次、401/429 不重试、超时与取消、密钥脱敏）；通用异步视频“提交→轮询→取 URL”协议（有界轮询预算、状态解析、字段/URL 模板、端点仅 http/https 且带密钥强制 HTTPS）。已接主进程 IPC、设置 → 图像与视频面板和 agent 工具 media.generate_image / media.generate_video：设置里配接口地址/API 密钥/模型，可直接生成并预览图片或视频；工具生成的数据图保存到工作区 .orbit/generated/，仅 URL 输出时返回 urls；缺失配置明确 provider_unconfigured。参考图/图生图已接：设置页可选参考图（PNG/JPEG/WebP，≤8MB），带参考图时走 OpenAI 兼容 /images/edits multipart（image 文件字段、model/prompt/n/size/response_format，不手动设 Content-Type，HTTPS 规则不变）；工具 media.generate_image 新增 referenceImagePath（工作区/授权目录读取、≤8MB、扩展名与魔数校验）。视频首尾帧已接：设置页可选首帧/尾帧（PNG/JPEG/WebP ≤8MB），带帧时提交走 multipart 文件字段 first_frame / last_frame（可自定义字段名），无帧保持 JSON；media.generate_video 新增 firstFramePath / lastFramePath（工作区/授权目录、≤8MB、扩展名+魔数校验）。",
            "en": "Added an image/video generation core with 26 tests: OpenAI-compatible /images/generations (b64_json/url, up to 4 images, size whitelist, one 5xx retry, no retry on 401/429, timeout/cancel, key redaction) and a generic async video submit→poll→URL protocol (bounded polling budget, status parsing, field/URL templates, http(s)-only endpoints with HTTPS required when a key is present). Wired into main-process IPC, Settings → Image and video and the media.generate_image / media.generate_video agent tools: configure base URL/API key/model, generate and preview images or videos, save data images under workspace .orbit/generated/ and return URLs for URL-only outputs; missing config reports provider_unconfigured. Reference-image edits are wired: Settings can pick a reference image (PNG/JPEG/WebP, ≤8MB) and requests switch to OpenAI-compatible /images/edits multipart (image file field plus model/prompt/n/size/response_format, no manual Content-Type, same HTTPS rules); media.generate_image gained referenceImagePath (workspace/granted roots, ≤8MB, extension+magic checks). Video first/last frames are wired: Settings can pick first-frame and last-frame images (PNG/JPEG/WebP ≤8MB); submits switch to multipart fields first_frame / last_frame (field names configurable) while frameless requests remain JSON; media.generate_video gained firstFramePath / lastFramePath with the same root, size and magic checks."
          },
          {
            "label": {
              "zh": "Sub2API 客户端",
              "en": "Sub2API client"
            },
            "zh": "新增 Sub2API 网关客户端核心模块与 19 个单测：可配置网关地址（默认 https://sub.svpai.net），登录失败自动注册/用户名重试、自动创建/复用/轮换 API 密钥、模型目录同步（403 余额不足回退内置 deepseek-flash、真实目录不混入 builtin）、余额/用量/兑换码、HTTPS 强制、超时/AbortSignal、仅 GET 重试、密码/密钥脱敏。已接主进程 IPC 与设置 → Sub2API 面板：中转站地址、邮箱/密码登录（失败自动注册）、密钥掩码/轮换、模型同步、余额/兑换码、退出登录、应用到对话（创建并选中 Sub2API provider）；token 与完整 API key 只留在主进程内存，不进入 renderer。",
            "en": "Added a Sub2API gateway client core with 19 tests: configurable base URL (default https://sub.svpai.net), login with automatic registration/username retry, automatic API key creation/reuse/rotation, model sync (403 insufficient balance falls back to builtin deepseek-flash; real catalog excludes builtin), balance/usage/redeem, HTTPS enforcement, timeouts/AbortSignal, GET-only retries, and password/key redaction. Wired into main-process IPC and a Settings → Sub2API panel: gateway URL, email/password login (auto-register on failure), masked key/rotation, model sync, balance/redeem, logout and Apply to chat (creates and selects a Sub2API provider); tokens and the full API key stay in main-process memory and never reach the renderer."
          },
          {
            "label": {
              "zh": "Office 预览",
              "en": "Office preview"
            },
            "zh": "新增只读 Office 预览核心模块与 13 个单测：内置 ZIP 解析（stored/deflate，拒绝加密/ZIP64/超限/路径遍历），解析 DOCX 段落、PPTX 幻灯片文本（按页号排序）、XLSX 工作表/共享字符串/行列表格（公式缓存值/无缓存显示公式），带条目数/解压大小/文件大小/行列字符上限、工作区与授权目录边界、拒绝宏扩展名与符号链接逃逸。已接主进程 IPC、只读工具 office.preview 与 /office <路径> 内嵌预览弹窗：DOCX 渲染段落、PPTX 分页文本、XLSX 表格滚动查看；支持相对工作区路径与已授权目录，越界/损坏/宏文件返回明确错误码。Slash 命令带参数时 Enter 直接执行，不再被补全吞掉参数。",
            "en": "Added a read-only Office preview core with 13 tests: a built-in ZIP reader (stored/deflate, rejecting encryption/ZIP64/limits/path traversal) extracts DOCX paragraphs, PPTX slide text in numeric order, and XLSX sheets/shared strings/row tables (cached formula values or =formula). Bounded entries, uncompressed size, file size, rows/columns/cell length, workspace/granted-root checks, macro-extension rejection and symlink-escape protection. Wired into main IPC, the read-only office.preview tool and an inline /office <path> preview dialog: DOCX paragraphs, PPTX slide text and scrollable XLSX tables; accepts workspace-relative paths and granted directories, with clear error codes for outside-root/corrupt/macro files. Slash commands with arguments now execute on Enter instead of being swallowed by completion."
          },
          {
            "label": {
              "zh": "Windows 桌面自动化",
              "en": "Windows computer use"
            },
            "zh": "新增 Windows 桌面自动化核心模块与 9 个单测（全部注入 fake runner，不触发真实鼠标键盘）：listWindows 枚举可见窗口（上限 100）、getUiOutline 用 UIAutomation 读取控件树（节点/深度上限）、screenshot 截主屏为 PNG、click/typeText/keypress 输入。所有脚本通过 -EncodedCommand 执行，用户数据只走 base64 环境变量；坐标/文本长度/按键白名单校验、超时终止子进程、日志脱敏。已接主进程 IPC 与 6 个本地工具（工具总数 70→76）：computer.list_windows / computer.get_ui_outline 只读，computer.screenshot / computer.click / computer.type_text / computer.keypress 需审批；screenshot 路径限制在临时目录/userData/工作区。真实 PowerShell/UIA 调用尚未在受控桌面手测。",
            "en": "Added a Windows computer-use core with 9 fake-runner tests (no real mouse/keyboard in tests): listWindows enumerates visible windows (cap 100), getUiOutline reads the UIAutomation control tree with node/depth caps, screenshot captures the primary display to PNG, and click/typeText/keypress perform input. Scripts run via -EncodedCommand with user data only in a base64 env payload; coordinate/text-length/key-whitelist validation, timeout child termination and log redaction are included. Wired into main IPC and six local tools (tools 70→76): computer.list_windows and computer.get_ui_outline are read-only, while computer.screenshot / computer.click / computer.type_text / computer.keypress require approval; screenshot paths are restricted to tmp/userData/workspace. Real PowerShell/UIA execution still needs controlled desktop validation."
          },
          {
            "label": {
              "zh": "Office 创建",
              "en": "Office creation"
            },
            "zh": "新增 Office 创建核心与 10 个单测：createDocx / createPptx / createXlsx 用 Node 内置 zlib 自写 ZIP（CRC32、deflate/stored）生成 DOCX 段落、PPTX 标题/要点/演讲者备注、XLSX 工作表（inlineStr 单元格）；XML 清洗与转义、表名清洗去重、行列/页数/字符上限、allowedRoots 与符号链接/junction 逃逸校验、默认不覆盖 + 原子写入，并用现有 office-preview 做完整往返解析验证。已接主进程 IPC（office:create-docx / create-pptx / create-xlsx）、preload office.createDocx/createPptx/createXlsx 与 agent 工具 office.create_docx / office.create_pptx / office.create_xlsx（工具总数 76→79）；写操作需审批，只允许工作区与 write 授权目录（read grant 不能写入），默认拒绝覆盖，overwrite 需显式传 true；路径解析忽略 renderer 传入的 allowedRoots。UI 入口已接：输入框 slash 命令 /docx /pptx /xlsx 将当前对话导出（默认写入工作区 orbit-export-*；DOCX 段落、PPTX 每条消息一页、XLSX Messages 表），完成后自动打开 Office 预览；默认拒绝覆盖已有文件，传 --overwrite（或 --force）才覆盖，重复导出会显示已存在提示且不弹预览。真实 Microsoft Word/Excel COM（隐藏窗口只读）打开生成文件验证通过：DOCX 段落与 XLSX 单元格正确；PowerPoint COM 未自动化以避免前台窗口，PPTX 仍以预览往返为准。",
            "en": "Added an Office creation core with 10 tests: createDocx / createPptx / createXlsx write DOCX paragraphs, PPTX titles/bullets/speaker notes and XLSX sheets (inlineStr cells) using a built-in Node zlib ZIP writer (CRC32, deflate/stored); XML cleaning/escaping, sheet-name sanitizing/dedupe, row/column/slide/character caps, allowedRoots and symlink/junction escape checks, no-overwrite default and atomic writes, round-tripped through the existing office-preview parser. Wired into main IPC (office:create-docx / create-pptx / create-xlsx), preload office.createDocx/createPptx/createXlsx and the office.create_docx / office.create_pptx / office.create_xlsx agent tools (tools 76→79); writes require approval, are limited to the workspace and write-granted directories (read grants never authorize writes), deny overwrite by default unless overwrite:true, and ignore renderer-supplied allowedRoots. Slash commands /docx, /pptx and /xlsx export the current conversation (default orbit-export-* files in the workspace; DOCX paragraphs, one PPTX slide per message, XLSX Messages sheet) and open the Office preview automatically. Existing files are refused by default; --overwrite (or --force) replaces them, and a duplicate export shows an already-exists message without opening a preview. Real hidden-window read-only Word/Excel COM validation opened the generated DOCX/XLSX successfully with correct paragraphs/cells; PowerPoint COM was not automated to avoid a foreground window, so PPTX compatibility rests on preview round-trips."
          },
        ]
      },
      {
        "title": {
          "zh": "模型与 Claude Code",
          "en": "Providers and Claude Code"
        },
        "items": [
          {
            "label": {
              "zh": "供应商",
              "en": "providers"
            },
            "zh": "补齐 OpenAI、Anthropic、DeepSeek、火山方舟与 OpenCode Go 双协议预设。",
            "en": "Added OpenAI, Anthropic, DeepSeek, Volcengine Ark and dual-protocol OpenCode Go presets."
          },
          {
            "label": {
              "zh": "接入",
              "en": "onboarding"
            },
            "zh": "供应商表单支持保存前测试连接与拉取模型，自动合并模型列表；新表单预填 DeepSeek 预设，目录改为三列清晰布局。",
            "en": "The provider form can test the endpoint and load models before saving, merging the results; new forms prefill the DeepSeek preset and the catalog uses a clear three-column layout."
          },
          {
            "label": {
              "zh": "Claude Code",
              "en": "Claude Code"
            },
            "zh": "修复 Windows 的 claude.cmd 启动，并新增 Orbit 欢迎页一键进入 Claude Code 终端。",
            "en": "Fixed Windows claude.cmd launch and added a one-click Claude Code terminal entry from Orbit."
          }
        ]
      }
    ]
  },
  {
    "version": "1.5.6",
    "date": "2026-12-13",
    "latest": false,
    "headline": {
      "zh": "能装完的更新、像任务列表的自动化页，以及一套字号体系",
      "en": "Updates that finish, an automation page shaped like a task list, and one type system"
    },
    "sections": [
      {
        "title": {
          "zh": "更新",
          "en": "Updates"
        },
        "items": [
          {
            "label": {
              "zh": "自检",
              "en": "check"
            },
            "zh": "每十分钟自己检查，未经询问不下载；卡片显示百分比，失败说明是哪一步。",
            "en": "Checks every ten minutes, never downloads unasked, and names the step that failed."
          },
          {
            "label": {
              "zh": "安装",
              "en": "install"
            },
            "zh": "文件落盘后才提供重启安装；便携版明说无法自我更新，设置上有更新小圆点。",
            "en": "Restart is offered once the file is on disk; portable builds say they cannot update."
          }
        ]
      },
      {
        "title": {
          "zh": "自动化",
          "en": "Automation"
        },
        "items": [
          {
            "label": {
              "zh": "列表",
              "en": "list"
            },
            "zh": "四个状态筛选、搜索、一键清除已结束；行内只显示状态、计划与下次运行。",
            "en": "Four filters, search, one action to clear ended tasks; rows show status, schedule and next run."
          },
          {
            "label": {
              "zh": "编辑器",
              "en": "editor"
            },
            "zh": "规则与记录双标签、投递目标、工作区目录；任务被别处改动时保留草稿。",
            "en": "Rules and Records tabs, destination, workspace folder; a change elsewhere keeps your draft."
          }
        ]
      },
      {
        "title": {
          "zh": "外观",
          "en": "Appearance"
        },
        "items": [
          {
            "label": {
              "zh": "字号",
              "en": "sizes"
            },
            "zh": "对话、代码、终端三个字号分开调，每个字号带自己的行高。",
            "en": "Conversation, code and terminal sizes are separate; every size carries its own line height."
          },
          {
            "label": {
              "zh": "一致性",
              "en": "consistency"
            },
            "zh": "页面标题 20px、正文 14/24、筛选开关统一尺寸。",
            "en": "Page titles 20px, body 14/24, one size for filter switches."
          }
        ]
      },
      {
        "title": {
          "zh": "记忆",
          "en": "Memory"
        },
        "items": [
          {
            "label": {
              "zh": "工具",
              "en": "tools"
            },
            "zh": "memory.remember / list / forget 按工作区保存偏好，设置里可见可清。",
            "en": "memory.remember / list / forget keep preferences per workspace; Settings shows and clears them."
          }
        ]
      },
      {
        "title": {
          "zh": "钩子",
          "en": "Hooks"
        },
        "items": [
          {
            "label": {
              "zh": "事件",
              "en": "events"
            },
            "zh": "tool.before / after、session.start / end 可挂自己的命令；可设阻断，挂住会被停止。",
            "en": "Your own command around tool and session events; blocking is opt-in and a hung hook is stopped."
          }
        ]
      },
      {
        "title": {
          "zh": "会话",
          "en": "Conversations"
        },
        "items": [
          {
            "label": {
              "zh": "文件",
              "en": "files"
            },
            "zh": "导出为 .hymnix.json，可在另一台机器导入继续；文件会校验。",
            "en": "Export as .hymnix.json and import on another machine; the file is validated."
          },
          {
            "label": {
              "zh": "搜索",
              "en": "search"
            },
            "zh": "历史页按相关度排序：每词必现、标题优先、显示命中句，中文按字。 Ctrl+K 命令面板也能按同样的排序搜索已保存的对话，并直接打开选中的那一条。 上下方向键移动高亮，回车打开选中的对话或操作，固定命令也按输入筛选。",
            "en": "History ranks results: every word present, titles first, the matched sentence shown. Ctrl+K searches saved conversations the same way and opens the chosen one. Arrow keys move the highlight, Enter opens the highlighted result or action, and fixed actions filter by the query."
          }
        ]
      },
      {
        "title": {
          "zh": "读网页",
          "en": "Reading a page"
        },
        "items": [
          {
            "label": {
              "zh": "入口",
              "en": "entry"
            },
            "zh": "输入框一键抓取地址，带来源与标题引用进消息；长页按句子截断。",
            "en": "One composer button quotes a page with its source; long pages are cut at a sentence."
          }
        ]
      },
      {
        "title": {
          "zh": "图片",
          "en": "Images"
        },
        "items": [
          {
            "label": {
              "zh": "视觉输入",
              "en": "vision input"
            },
            "zh": "输入框附带的图片现在真正送给能看图的模型：发送前校验并按 1568 px、1.15 MP 上限缩放，同一轮的工具往返也保留图片。",
            "en": "Attached pictures really reach vision-capable models: checked and fitted to the same 1568 px / 1.15 MP limits as read_image, and kept through the tool rounds of that turn."
          },
          {
            "label": {
              "zh": "纯文本",
              "en": "text only"
            },
            "zh": "已知只支持文本的本地模型仍收到文件名提示；接口明确拒绝图片时自动退回文件名并说明，不反复重试。",
            "en": "Known text-only local models still get the filename notice; a provider that refuses pictures falls back once to filenames with a clear message."
          },
          {
            "label": {
              "zh": "保存范围",
              "en": "saved copy"
            },
            "zh": "图片在当前运行期间供追问与重新生成使用；写入本机历史或导出时只保留文件名与文字标记，不把图片像素塞进存储。",
            "en": "Pictures stay available to follow-ups and regeneration for this run; the saved history and exports keep the filename and text markers, not the pixels."
          }
        ]
      },
      {
        "title": {
          "zh": "修复",
          "en": "Fixed"
        },
        "items": [
          {
            "label": {
              "zh": "安全",
              "en": "security"
            },
            "zh": "云端连通性测试不再能指向本机或内网地址。",
            "en": "The cloud connection test can no longer be pointed at a local or private address."
          },
          {
            "label": {
              "zh": "界面",
              "en": "ui"
            },
            "zh": "图标与文字同一行；窄窗设置菜单换行；1024px 以下为 56px 图标栏。",
            "en": "Icon and label share one line; the settings menu wraps; below 1024px the sidebar is a 56px rail."
          },
          {
            "label": {
              "zh": "细节",
              "en": "details"
            },
            "zh": "监控页版本行、中文会话名、更新日志标签、恢复默认的出现位置。",
            "en": "The monitor version row, Chinese session names, changelog tags, and where Reset appears."
          }
        ]
      }
    ]
  },
  {
    "version": "1.5.5",
    "date": "2026-12-02",
    "latest": false,
    "headline": {
      "zh": "四个安全修复：审批绕过、任意图片、反代越界、密钥不可撤销",
      "en": "Four security fixes: an approval bypass, any picture, a proxy boundary, a key that could not be revoked"
    },
    "sections": [
      {
        "title": {
          "zh": "严重",
          "en": "Critical"
        },
        "items": [
          {
            "label": {
              "zh": "worktree.* / job.kill",
              "en": "worktree.* / job.kill"
            },
            "zh": "在审批门禁之前执行，投毒内容可无确认改机器；现改为入口审批。",
            "en": "Ran before the approval gate; now approved at the entrance."
          },
          {
            "label": {
              "zh": "read_image",
              "en": "read_image"
            },
            "zh": "任意绝对路径可读并送入模型；现走 fs.read 同一套边界。",
            "en": "Any absolute path could be read; now follows the fs.read rule."
          }
        ]
      },
      {
        "title": {
          "zh": "网关共享",
          "en": "Gateway sharing"
        },
        "items": [
          {
            "label": {
              "zh": "代理头",
              "en": "forwarded headers"
            },
            "zh": "只查两个头，只加 X-Real-IP/CF-Ray/CF-Visitor 的反代被当成本机；现在十项清单、一个谓词。",
            "en": "Two headers were checked; now one list of ten and one predicate."
          },
          {
            "label": {
              "zh": "撤销密钥",
              "en": "revoke"
            },
            "zh": "改密码/关共享轮换密钥，旧访客立即失效。",
            "en": "Changing the password rotates the key; old guests stop working."
          }
        ]
      },
      {
        "title": {
          "zh": "加固",
          "en": "Hardening"
        },
        "items": [
          {
            "label": {
              "zh": "总是允许",
              "en": "always allow"
            },
            "zh": "总是允许与会话允许现在真的生效。",
            "en": "Always-allow and session-allow now work."
          },
          {
            "label": {
              "zh": "打码",
              "en": "redact"
            },
            "zh": "审批卡对密码、token、key 打码。",
            "en": "Approval cards redact secrets."
          }
        ]
      }
    ]
  },
  {
    "version": "1.5.4",
    "date": "2026-12-02",
    "latest": false,
    "headline": {
      "zh": "能力补齐：MCP、线性正则、免审批读仓库",
      "en": "Capability batch: MCP, linear regex, reading the repo without an approval"
    },
    "sections": [
      {
        "title": {
          "zh": "MCP",
          "en": "MCP"
        },
        "items": [
          {
            "label": {
              "zh": "MCP 工具",
              "en": "mcp__*"
            },
            "zh": "MCP 服务器的工具交给模型，信任跟随工具定义，/mcp 区分死了还是卡住。",
            "en": "MCP server tools reach the model; trust follows the definition; /mcp tells dead from wedged."
          },
          {
            "label": {
              "zh": "MCP 配置",
              "en": "mcp.json"
            },
            "zh": "热重载不必重启，重载后立刻对模型可见。",
            "en": "Hot reload without a restart."
          }
        ]
      },
      {
        "title": {
          "zh": "搜索与仓库",
          "en": "Search and repository"
        },
        "items": [
          {
            "label": {
              "zh": "正则",
              "en": "regex"
            },
            "zh": "线性时间引擎，恶意回溯表达式 6 万字符 39 ms；不支持的语法直接拒绝。",
            "en": "Linear-time engine; unsupported syntax is refused."
          },
          {
            "label": {
              "zh": "仓库工具",
              "en": "repo.*"
            },
            "zh": "status/diff/log/branches 免审批，/git 与 /diff 把结果放进对话。",
            "en": "status/diff/log/branches without approval; /git and /diff in the conversation."
          }
        ]
      },
      {
        "title": {
          "zh": "文件与运行时",
          "en": "Files and runtime"
        },
        "items": [
          {
            "label": {
              "zh": "符号链接",
              "en": "symlink"
            },
            "zh": "删除与移动只动链接本身；删除文件需先读。",
            "en": "Delete and move touch the link itself; deleting needs a read first."
          },
          {
            "label": {
              "zh": "后台任务",
              "en": "jobs"
            },
            "zh": "超时的命令与测试转为后台 job，日志可翻页。",
            "en": "Outlived timeouts become jobs with paged logs."
          },
          {
            "label": {
              "zh": "并发",
              "en": "concurrency"
            },
            "zh": "只读调用并发 8、回合上限 40、提问超时不等于同意。",
            "en": "Eight parallel reads, forty rounds, a timeout is not consent."
          }
        ]
      },
      {
        "title": {
          "zh": "发布工程",
          "en": "Release engineering"
        },
        "items": [
          {
            "label": {
              "zh": "事实清单",
              "en": "facts.json"
            },
            "zh": "发布数字由 pnpm facts 实测生成，CI 独立 job 校验。",
            "en": "Release numbers are measured into docs/facts.json and checked in CI."
          },
          {
            "label": {
              "zh": "Python",
              "en": "python"
            },
            "zh": "Python 测试全量 30 项纳入门禁。",
            "en": "All thirty Python tests are in the gate."
          }
        ]
      }
    ]
  },
  {
    "version": "1.5.3",
    "date": "2026-12-01",
    "latest": false,
    "headline": {
      "zh": "自动化交给 Agent，工具输出不再虚报",
      "en": "Automation your agent creates, and tool output that stops overclaiming"
    },
    "sections": [
      {
        "title": {
          "zh": "自动化",
          "en": "Automation"
        },
        "items": [
          {
            "label": {
              "zh": "定时工具",
              "en": "schedule.*"
            },
            "zh": "四个调度工具交给模型，任务由 Agent 创建；自动化页只负责展示与管理。",
            "en": "Four schedule tools reach the model; the page shows and manages tasks."
          },
          {
            "label": {
              "zh": "定时表达式",
              "en": "cron / RRULE"
            },
            "zh": "六种定时与 RRULE 递归，集合之外的写法直接拒绝。",
            "en": "Six timing kinds plus RRULE; anything outside the set is refused."
          },
          {
            "label": {
              "zh": "投递目标",
              "en": "target"
            },
            "zh": "三种投递目标：当前对话、复用同一个新对话、每次新对话（不低于一分钟）。",
            "en": "Three destinations, with a one-minute floor for a new conversation per run."
          },
          {
            "label": {
              "zh": "投递记录",
              "en": "receipts"
            },
            "zh": "每任务保留 200 次投递、30 天，可逐条查看状态与细节。",
            "en": "Two hundred receipts over thirty days, each with status and detail."
          }
        ]
      },
      {
        "title": {
          "zh": "更新日志",
          "en": "Changelog"
        },
        "items": [
          {
            "label": {
              "zh": "数据目录",
              "en": "data"
            },
            "zh": "由需求底表 139 条记录按完成日期构建，十个版本、最新在前。",
            "en": "Built from 139 requirement records grouped by completion date."
          }
        ]
      },
      {
        "title": {
          "zh": "修复",
          "en": "Fixed"
        },
        "items": [
          {
            "label": {
              "zh": "置顶",
              "en": "pin"
            },
            "zh": "置顶不再被几百毫秒内的待保存写入覆盖。",
            "en": "A pin survives a pending auto-save."
          },
          {
            "label": {
              "zh": "单会话复用",
              "en": "new_once"
            },
            "zh": "固定会话记录本次实际落点，不再记上一个会话。",
            "en": "A saved destination names the conversation the run landed in."
          },
          {
            "label": {
              "zh": "审批",
              "en": "approval"
            },
            "zh": "只读调度工具不再弹审批、不再阻塞五分钟。",
            "en": "Read-only schedule tools no longer prompt for approval."
          },
          {
            "label": {
              "zh": "共享",
              "en": "sharing"
            },
            "zh": "共享密码前后端统一为至少 10 个字符。",
            "en": "Sharing enforces one ten-character floor on both ends."
          },
          {
            "label": {
              "zh": "RRULE",
              "en": "rrule"
            },
            "zh": "COUNT 生效、COUNT 与 UNTIL 并存被拒、闰日表达式能触发。",
            "en": "COUNT ends the series, COUNT with UNTIL is refused, and 29 February fires."
          }
        ]
      },
      {
        "title": {
          "zh": "发布工程",
          "en": "Release engineering"
        },
        "items": [
          {
            "label": {
              "zh": "门禁",
              "en": "gate"
            },
            "zh": "6 个 Electron 行为探针进 pnpm check，CI 单独一条 job。",
            "en": "Six behaviour probes in the gate, on their own CI job."
          },
          {
            "label": {
              "zh": "换行规则",
              "en": ".gitattributes"
            },
            "zh": "每个文件一种行尾，终结整文件假 diff。",
            "en": "One line ending per file, ending whole-file diffs."
          }
        ]
      }
    ]
  },
  {
    "version": "1.5.2",
    "date": "2026-11-30",
    "headline": {
      "zh": "会话生命周期与共享边界的加固",
      "en": "Hardening the session lifecycle and the sharing boundary"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "label": {
              "zh": "会话",
              "en": "session"
            },
            "zh": "新建对话重置消息、草稿、编辑态、附件与错误状态，并分配新的 session id。",
            "en": "A new chat resets transcript, draft, edit state, attachments and errors."
          },
          {
            "label": {
              "zh": "撤销",
              "en": "undo"
            },
            "zh": "撤销删除同时恢复 session id 与 transcript，自动保存不再产生重复记录。",
            "en": "Undo restores the id together with the transcript."
          },
          {
            "label": {
              "zh": "版本号",
              "en": "updatedAt"
            },
            "zh": "以 transcript fingerprint 判定变更，重新生成或删除单轮都会推进时间戳。",
            "en": "Change is decided by a transcript fingerprint."
          },
          {
            "label": {
              "zh": "启动",
              "en": "bootstrap"
            },
            "zh": "首帧主题解析支持历史 ID 别名映射，深色启动即有完整设计令牌。",
            "en": "First paint maps legacy theme ids."
          },
          {
            "label": {
              "zh": "快捷键",
              "en": "shortcuts"
            },
            "zh": "Ctrl+1..5 与页面表一一对应；网关监控页补侧栏入口。",
            "en": "Shortcuts match the page table; the monitor gets an entry."
          },
          {
            "label": {
              "zh": "共享",
              "en": "sharing"
            },
            "zh": "启动共享与三步校验同源；网关侧强制 password ≥ 10 字符。",
            "en": "Starting a share obeys the checklist; the gateway enforces ten characters."
          },
          {
            "label": {
              "zh": "用量",
              "en": "usage"
            },
            "zh": "折叠卡携带被替换轮次的用量，sessionUsage 参与累加，会话总量单调不倒退。",
            "en": "Folded cards carry their usage, so totals stay monotonic."
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.5.1",
    "date": "2026-11-29",
    "headline": {
      "zh": "推理强度：位置、档位与标签同源",
      "en": "Reasoning effort: position, level and label share one source"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "label": {
              "zh": "推理",
              "en": "reasoning"
            },
            "zh": "连续滑条：拖动跟手、松手吸附（80 ms），档位切换带 1/3 前进、2/3 后退滞后，标签与停留点一一对应。",
            "en": "A continuous slider with 1/3-forward, 2/3-back hysteresis and an 80 ms settle."
          },
          {
            "label": {
              "zh": "历史",
              "en": "history"
            },
            "zh": "历史行内删除按钮与侧栏删除控件，均为可聚焦的真实按钮。",
            "en": "History and sidebar rows carry real, focusable delete buttons."
          },
          {
            "label": {
              "zh": "菜单",
              "en": "menu"
            },
            "zh": "右键菜单支持 Esc、滚轮、失焦与缩放关闭，并在视口内收敛。",
            "en": "The context menu closes on Escape, wheel, blur and resize."
          },
          {
            "label": {
              "zh": "终端",
              "en": "terminal"
            },
            "zh": "终端头部时间使用本地时区格式化，不再输出 ISO/UTC 串。",
            "en": "The terminal header formats local time."
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.5.0",
    "date": "2026-11-28",
    "headline": {
      "zh": "真实终端与主进程工具层",
      "en": "A real terminal and a main-process tool layer"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "label": {
              "zh": "PTY",
              "en": "PTY"
            },
            "zh": "终端页接入 ConPTY：真实光标、原始按键、TUI 程序可用；启动器按本机安装情况探测。",
            "en": "The terminal runs on ConPTY with discovered launchers."
          },
          {
            "label": {
              "zh": "CLI",
              "en": "CLI"
            },
            "zh": "内置命令行 agent，经 loopback 桥接调用模型与工具，危险工具在终端内逐次确认。",
            "en": "A built-in CLI agent reaches models and tools through a loopback bridge."
          },
          {
            "label": {
              "zh": "工具",
              "en": "tools"
            },
            "zh": "22 个文件、补丁、命令与抓取工具迁入主进程，网关停止时仍可用。",
            "en": "Twenty-two tools moved into the main process."
          },
          {
            "label": {
              "zh": "共享",
              "en": "sharing"
            },
            "zh": "共享端点同时实现 OpenAI 与 Anthropic 两种协议，推理内容以 thinking 块转发。",
            "en": "Sharing speaks both protocols, forwarding reasoning as thinking blocks."
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.4.1–1.4.3",
    "date": "2026-11-27",
    "headline": {
      "zh": "回归修复与代理能力补齐",
      "en": "Regression fixes and proxy support"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "定时任务更新先校验再落盘：automation.update() 以前是边校验边改活对象，补丁被拒时任务会停在半改状态。现在全部校验到局部变量，通过后才一次性写回。",
            "en": "定时任务更新先校验再落盘"
          },
          {
            "zh": "批准了也执行不了的问题复现：1.4.1 允许 fs.write 接受 data/text 两个别名，但归一化发生在审批摘要算完之后：用户批准的是 {\"path\",\"content\"}，回调却拿 {\"path\",\"data\"} 去比对摘要，而网关里从来没有存过这个摘要，于是「点了允许依然失败」。现在网关与工具层都在算摘要之前归一，批准的那份参数就是实际执行的那份；实测 {\"path\",\"data\"} 走完审批后真正写盘并返回结果",
            "en": "批准了也执行不了的问题复现"
          },
          {
            "zh": "非数字的 Content-Length 以前会被读成 0 并保持连接：发送方能借此让代理与服务端对「请求在哪里结束」产生分歧。现在返回 400 invalid_content_length 并关闭连接，_read_body 也不再静默退回 0。",
            "en": "非数字的 Content-Length 以前会被读成 0 并保持连接"
          },
          {
            "zh": "代理可在工作区执行命令：在主对话里直接让代理跑一条命令；超时自动掐断，连它拉起的子进程一起清掉，不会在后台空跑。",
            "en": "代理可在工作区执行命令"
          },
          {
            "zh": "代理可精确替换文件内容：只改指定的一处文字，或一次改掉全部相同文字，不再为了改一行把整个文件重写一遍。",
            "en": "代理可精确替换文件内容"
          },
          {
            "zh": "多处文件改动先校验后写入：一次提交多处改动；先逐条确认都能对上再统一写入，只要有一处对不上就一个文件都不动。",
            "en": "多处文件改动先校验后写入"
          },
          {
            "zh": "新增会话面板：对话页右侧多一个浮层，放当前目录、模型、正在干活的子代理和跑着的任务；点开关打开，按 Esc 或点外面关掉。",
            "en": "新增会话面板"
          },
          {
            "zh": "「总是允许」不再是切换：以前同一个按钮既加又删：已经自动放行的工具再点一次会被移出白名单，当前这条请求却照样被批准，等于静默失效。现在拆成两个动作——未允许时点「总是允许」需要先勾选风险确认；已允许时按钮变为「撤销总是允许」，点击只撤销，不会顺带决策任何请求",
            "en": "「总是允许」不再是切换"
          },
          {
            "zh": "审批行在作答期间禁用：此前「作答中」状态声明了却从未置位，连点两下可以对同一条请求决策两次。现在按请求 id 加锁，答完才释放，按钮同时显示「作答中…」",
            "en": "审批行在作答期间禁用"
          },
          {
            "zh": "插件 handler 只执行一次：旧逻辑在 handler 抛出 TypeError/ValueError 时会改用无参方式重试一次——如果它在抛异常前已经做了写操作，副作用就跑了两遍。现在调用方式只由签名决定，handler 内部异常直接向上抛。",
            "en": "插件 handler 只执行一次"
          },
          {
            "zh": "fs.write 只有一个契约：文档里写的是 content，schema 却要求 path 必填、content 可选，模型会照着不可满足的契约去猜。现在 data/text 在校验前归一成 content，schema 明确要求 path + content。",
            "en": "fs.write 只有一个契约"
          },
          {
            "zh": "隧道运行期间崩溃或断电：trust_proxy_headers 会以 True 留在磁盘上，下一次启动即使没有隧道也会信任 CF-Connecting-IP——客人可以互相冒充身份。现在它是纯运行时状态：_save_cfg 不写它，启动时强制关闭。",
            "en": "隧道运行期间崩溃或断电"
          },
          {
            "zh": "终端会话跨回合保持：终端关掉再打开，之前跑着的东西还在；读输出只给新出来的部分，最多同时开四个。",
            "en": "终端会话跨回合保持"
          },
          {
            "zh": "子智能体承接独立任务：把一件能独立完成的小事交给另一个上下文去做，做完把结果交回主对话，主对话不被拖长。",
            "en": "子智能体承接独立任务"
          },
          {
            "zh": "命名代理保留独立对话：最多六个有名字的代理，各自保留自己的对话；重开应用也还在，可以继续跟它聊。",
            "en": "命名代理保留独立对话"
          },
          {
            "zh": "对话目标自动续跑：给这段对话设一个目标和最多几轮，回合结束后它自己接着往下做，做完了自己说完成。",
            "en": "对话目标自动续跑"
          },
          {
            "zh": "技能按需加载：把常用规矩放在技能目录里，只有任务提到时才读进来，平时不占提示词。",
            "en": "技能按需加载"
          },
          {
            "zh": "代码符号定义与引用查找：问某个名字在哪定义、哪些地方用到，直接列出文件和行号；只扫工作区，不做类型推断。",
            "en": "代码符号定义与引用查找"
          },
          {
            "zh": "会话面板分区拖拽排序：面板里几块内容可以拖着换位置，也能用上下方向键移动，换完的位置会记住。",
            "en": "会话面板分区拖拽排序"
          },
          {
            "zh": "会话面板悬停显示详情：鼠标停在某一行上，就能看到它上次更新时间或最近的错误，不用点进去。",
            "en": "会话面板悬停显示详情"
          },
          {
            "zh": "子代理树形展开可看对话：子代理按从属关系缩进显示，展开就能看它自己的对话，路径显示成主代理与子代理两层。",
            "en": "子代理树形展开可看对话"
          },
          {
            "zh": "子代理对话内可继续发送：在面板里看完子代理的对话，可以直接在下面输入框接着说，不用回主对话绕一圈。",
            "en": "子代理对话内可继续发送"
          },
          {
            "zh": "会话面板焦点循环与关闭：打开面板后键盘焦点进入面板，Tab 在面板内循环，按 Esc 关闭并把焦点还给原来的按钮。",
            "en": "会话面板焦点循环与关闭"
          },
          {
            "zh": "修复会话面板消息数乱码：面板里子代理的消息数显示成一串乱码，现在显示正常数字。",
            "en": "修复会话面板消息数乱码"
          },
          {
            "zh": "修复任务耗时单位错误：两秒的任务显示成十几分钟，现在按真实时长显示。",
            "en": "修复任务耗时单位错误"
          },
          {
            "zh": "修复子代理明细返回文案：返回按钮上写的是英文界面名，现在改成正常的返回。",
            "en": "修复子代理明细返回文案"
          },
          {
            "zh": "修复失败状态点显示异常：失败状态的圆点没有尺寸，会渲染成一大块色块，现在按正常大小显示。",
            "en": "修复失败状态点显示异常"
          },
          {
            "zh": "移除独立代理页与代码页：不再单独开页面展示代理和代码导航，都并回对话里的能力，页面更少。",
            "en": "移除独立代理页与代码页"
          },
          {
            "zh": "子智能体移入会话面板：子智能体从上下文标签里挪出来，改到会话面板里，标题上显示有几个在跑。",
            "en": "子智能体移入会话面板"
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.4.0",
    "date": "2026-11-26",
    "headline": {
      "zh": "全面修复与自动化",
      "en": "A broad fix pass, and automation"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "工具调用与审批的前后端协议不一致修复：- Electron 主进程以 `requestId` 发送工具调用，而网关 `server/gateway_core.py:1503-1509` 只读取 `request_id`，导致调用被判为 `invalid_request`（`desktop/src/main/main.ts:318`）。\n- 网关普通工具结果的 `error` 是字符串（`gateway_core.py:1533-1535`），桌面端解析器却要求它是带 `message` 的对象（`main.ts:296-302`）。\n- 网关审批列表用 `request_id`、`args`、`created_at`、`expires_at`（`gateway_core.py:1575-1581`）；桌面端要求 `requestId`、`argsRedacted`、`createdAt`、`expiresAt`（`main.ts:304-308`）。\n- 桌面端发出决定值 `approve`/`deny`（`main.ts:320`），网关只接受 `allow`/`deny`（`gateway_core.py:1594-1596`）。即使拒绝动作在服务端完成，响应字段也与桌面解析器要求的 `id`、`approved`/`denied` 不符（`main.ts:310-311`；网关返回见 `1621-1631`）。",
            "en": "工具调用与审批的前后端协议不一致修复"
          },
          {
            "zh": "布局重构：页面头部统一  +  窗口面板化：52px  头部，切页不再变高；窗口底色等于侧栏色，内容区为  16px  圆角色块，分割线带圆角连成一条。实测九页  h=52。",
            "en": "布局重构：页面头部统一  +  窗口面板化"
          },
          {
            "zh": "插件沙箱逃逸修复（random._os → 本机命令执行）：禁止白名单模块上的模块句柄属性（_os/_sys/builtins 等）与 eval/exec/compile 等名字；真实插件加载验证返回 plugin_sandbox_escape: _os。",
            "en": "插件沙箱逃逸修复（random._os → 本机命令执行）"
          },
          {
            "zh": "远程插件安装强制 HTTPS 与 SHA-256：索引源与下载地址必须 https，插件条目必须带 sha256 且与下载包一致，否则拒绝安装。",
            "en": "远程插件安装强制 HTTPS 与 SHA-256"
          },
          {
            "zh": "网关默认监听改为 127.0.0.1：listen_host 默认回环，局域网共享改为显式开启，避免带密钥接口暴露整个局域网。",
            "en": "网关默认监听改为 127.0.0.1"
          },
          {
            "zh": "管理密钥 ?key= 仅限本机直连：_admin_key 的查询参数回退仅在 _direct_local() 成立时生效，隧道与代理转发一律拒绝。",
            "en": "管理密钥 ?key= 仅限本机直连"
          },
          {
            "zh": "三档工具权限（仅可查看/工作区内修改/完全权限）：网关新增 tool_policy 按工具分类拦截并记日志；输入框权限胶囊改为三档上拉菜单，默认工作区内修改。",
            "en": "三档工具权限（仅可查看/工作区内修改/完全权限）"
          },
          {
            "zh": "模型选择器：无模型状态与定位修复：未就绪时显示\"无模型\"并变红；点击外部/切页/按键自动关闭；按胶囊矩形 fixed 定位，不再被标签栏遮挡。",
            "en": "模型选择器：无模型状态与定位修复"
          },
          {
            "zh": "更新日志串页修复：页面容器按 active 加 key 强制重挂载，避免 React 复用上一页 DOM 导致更新日志行残留到其他页面。",
            "en": "更新日志串页修复"
          },
          {
            "zh": "计划视图（Plan 标签页）：对话页新增第四个标签「计划」：模型通过 todo_write 工具调用发布步骤，界面实时显示每步状态、耗时与证据",
            "en": "计划视图（Plan 标签页）"
          },
          {
            "zh": "计划步骤可手动收尾：每一步都能手动「完成 / 跳过 / 重新打开」；标签徽标显示 已完成/总数，进度条按已关闭步数计算",
            "en": "计划步骤可手动收尾"
          },
          {
            "zh": "审批收件箱（右侧抽屉）：标题栏徽标 + 抽屉：按危险等级排序、参数可展开、Esc 关闭、Ctrl+Shift+A 打开",
            "en": "审批收件箱（右侧抽屉）"
          },
          {
            "zh": "审批链路修复（原本从未生效）：桌面端发 approve/deny，网关只认 allow/deny，返回体形状也对不上。改为 allow/deny 并把执行结果带回，通过审批的调用不再重发",
            "en": "审批链路修复（原本从未生效）"
          },
          {
            "zh": "后台任务页（统一 job 中心）：新增「任务」页：长命令、模型下载、网关重启进同一列表，实时输出、耗时、退出码、可取消",
            "en": "后台任务页（统一 job 中心）"
          },
          {
            "zh": "全局快捷键统一调度：所有全局按键改由一个绑定表分发（不再散落 if 分支）；新增 审批/任务/计划/聚焦输入框 四条，保留 Alt+← 习惯",
            "en": "全局快捷键统一调度"
          },
          {
            "zh": "版本与文档升 1.4.0：NSIS + 便携版产出 Hymnix-Orbit-1.4.0-Setup.exe / Hymnix-Orbit-1.4.0-Portable.exe",
            "en": "版本与文档升 1.4.0"
          },
          {
            "zh": "“推理强度”选择值没有传到主进程修复：聊天调用确实传了 `reasoningEffort`（`desktop/src/renderer/main.tsx:446`），主进程也读取该值（`desktop/src/main/main.ts:235`），但 preload 的 IPC 参数对象没有转发该字段（`desktop/src/preload/preload.ts:96-104`）。因此低/中/高按钮只是界面状态，切换后不会改变请求参数。",
            "en": "“推理强度”选择值没有传到主进程修复"
          },
          {
            "zh": "diff 应用过程不是原子写入修复：server/hxcore/diffx.py:166-185` 先备份文件，然后用 `open(target, \"w\")` 直接截断并重写目标；捕获到 `OSError` 时直接返回失败，没有从备份自动恢复。若写入中断/磁盘错误，目标文件可能只剩部分内容。函数文档声称 atomic，但实现没有临时文件加原子替换。",
            "en": "diff 应用过程不是原子写入修复"
          },
          {
            "zh": "退出时没有清理终端子进程修复：终端命令通过 `spawn(command, [], {shell:true})` 启动并记入 `terminalProcesses`（`desktop/src/main/main.ts:252-276`）。取消仅对 shell 子进程调用 `child.kill()`；退出清理只停止桥接、聊天请求和网关（`544-554`），没有遍历并终止终端进程。Windows 上 shell 的后代程序可能在应用退出后继续运行，与 1.3.2 更新说明中“退出后不残留后台进程”不符。",
            "en": "退出时没有清理终端子进程修复"
          },
          {
            "zh": "设置页的“数据文件夹”实际是工作区修复：desktop/src/renderer/main.tsx:1229` 的“Data folder”值取自 `filesRoot`，按钮调用 `chooseWorkspace()`。该选择只影响文件 IPC 的工作区根目录，并不修改网关配置、日志或应用数据路径。用户容易误以为已迁移数据目录，实际配置与日志仍在原位置。",
            "en": "设置页的“数据文件夹”实际是工作区修复"
          },
          {
            "zh": "/health的五秒缓存永远不会被填充修复：server/gateway_core.py:1442-1456` 在构建响应后立即 `return`（`1445-1450`），所以设置 `HEALTH_CACHE[\"payload\"]` 和 `at` 的代码（`1451-1455`）不可达。每次健康检查都会再次访问 Ollama。桌面端在服务未就绪时每 1.5 秒轮询一次（`desktop/src/renderer/main.tsx:385-388`）；Ollama 响应慢时会增加连接与线程负担。",
            "en": "/health的五秒缓存永远不会被填充修复"
          },
          {
            "zh": "更新检查按钮是假动作，且提示版本写死为 1.3.0修复：设置页“Check for updates”点击处理器只是显示 `You are running Hymnix Orbit 1.3.0.`（`desktop/src/renderer/main.tsx:1230`），没有检查网络或读取当前版本；当前项目版本为 1.3.2。旁边的自动更新开关也被禁用（`1219`）。这会让用户误判更新状态。",
            "en": "更新检查按钮是假动作，且提示版本写死为 1.3.0修复"
          },
          {
            "zh": "文档架构与当前桌面包不一致修复：docs/ARCHITECTURE.md` 仍描述两个 EXE、Tkinter 服务端 UI 与旧目录结构；根目录 README 和 1.3.x 变更记录则描述合并后的 Electron + headless gateway。`docs/OPERATIONS.md` 也保留 1.3.0 安装说明。文档不一致会让用户照错旧流程配置网络和数据路径，也让维护者无法判断哪些功能仍受支持。",
            "en": "文档架构与当前桌面包不一致修复"
          },
          {
            "zh": "审批卡显示脱敏后的调用参数：审批 trace 行与工具卡展示 args_redacted，用户不再盲批。",
            "en": "审批卡显示脱敏后的调用参数"
          },
          {
            "zh": "配置写盘全部原子化：五处 open(CONFIG_PATH,\"w\") 改为 _write_text_atomic，崩溃不再截断配置文件。",
            "en": "配置写盘全部原子化"
          },
          {
            "zh": "推理滑轨重做：自绘控件：连续拖动、松手吸附四档、主题色渐变随档位加速流动、支持键盘与点击刻度。",
            "en": "推理滑轨重做"
          },
          {
            "zh": "更新日志页改为时间线：直接读取 CHANGELOG.md（打包为资源），左侧版本与日期、右侧按新增/变更/修复分组，去掉圆点列表。",
            "en": "更新日志页改为时间线"
          },
          {
            "zh": "会话列表仅在发送消息后置顶：打开与切换会话不再改变顺序，只有新消息追加时才移动到顶部。",
            "en": "会话列表仅在发送消息后置顶"
          },
          {
            "zh": "删除组件陈列页与首次设置欢迎页：页面、设置入口、组件文件与测试清单全部移除。",
            "en": "删除组件陈列页与首次设置欢迎页"
          },
          {
            "zh": "默认窗口尺寸改为 1294×830 DIP：与参考实现一致，并按屏幕工作区自动收敛。",
            "en": "默认窗口尺寸改为 1294×830 DIP"
          },
          {
            "zh": "标题栏三键修复 + 面板图标：拖拽区不再吞点击，window:control 分支修正（最小化/最大化切换/关闭），左上角换成面板图标。",
            "en": "标题栏三键修复 + 面板图标"
          },
          {
            "zh": "计划证据链：每一步挂载证据（工具调用、审批等待、计划重写），可展开看参数与耗时；证据总量限 80 条",
            "en": "计划证据链"
          },
          {
            "zh": "工具循环（模型→工具→模型）：编码回合最多 6 轮：向模型广告网关只读工具（fs/repo/web/calc/time/sysinfo），结果回填后继续推理",
            "en": "工具循环（模型→工具→模型）"
          },
          {
            "zh": "工具调用流式解析：同时兼容 OpenAI 分片（index + 字符串参数）与 Ollama 一次性返回（对象参数）；抽成独立纯函数并加单测",
            "en": "工具调用流式解析"
          },
          {
            "zh": "工具调用流式解析：模型回报 tool 不支持时自动去掉 tools 重试一次，不再整回合失败",
            "en": "工具调用流式解析"
          },
          {
            "zh": "审批批量与「记住决定」：批量允许/拒绝；按工具「总是允许」（写盘持久化）与「本次会话允许」；处理结果归档可回看",
            "en": "审批批量与「记住决定」"
          },
          {
            "zh": "审批提醒：窗口在后台时新审批触发系统通知；待审批徽标脉冲提醒",
            "en": "审批提醒"
          },
          {
            "zh": "审批过期看门狗：网关 60 秒 TTL 到期时结束等待、清掉该行并提示，避免回合与输入框永久挂起",
            "en": "审批过期看门狗"
          },
          {
            "zh": "Job 注册表与事件流：主进程 JobCenter + jobs:start/stop/list/clear + jobs:update/jobs:data；输出环形缓冲（单任务 64KB，列表快照 24KB",
            "en": "Job 注册表与事件流"
          },
          {
            "zh": "终端命令并入任务列表：终端与任务页是同一进程的两个视图；从任一侧取消都会杀掉整棵进程树",
            "en": "终端命令并入任务列表"
          },
          {
            "zh": "可编辑快捷键设置页：设置 → 快捷键：21 条命令分 4 组，就地录制改键，冲突时点名占用命令，Escape/Enter 锁定，支持重置单项/全部并持久化",
            "en": "可编辑快捷键设置页"
          },
          {
            "zh": "快捷键参考面板（Ctrl+/）：任意页面按 Ctrl+/ 打开全量绑定表，可直接跳转设置改键",
            "en": "快捷键参考面板（Ctrl+/）"
          },
          {
            "zh": "英文系统提示词修复：英文会话此前把字面键 CODE_MODE_PROMPT 当系统提示词发出；改为真正的英文编码提示 + 中文翻译",
            "en": "英文系统提示词修复"
          },
          {
            "zh": "中文文案补全 + i18n 扫描升级：新增 96 条中文；扫描器覆盖三元分支里的文案，排除用于比较的字面量，缺一条即红",
            "en": "中文文案补全 + i18n 扫描升级"
          },
          {
            "zh": "布局修复（任务页 / 计划页）：任务详情头部状态胶囊与取消按钮被挤成竖排；不足 10ms 的耗时不再显示 0ms；徽标移到标题栏全局可见",
            "en": "布局修复（任务页 / 计划页）"
          },
          {
            "zh": "类型与工具函数收敛：JobView 以 protocol 为单一来源；抽出 workspaceCwd 供终端与任务启动共用，避免两套目录校验漂移",
            "en": "类型与工具函数收敛"
          },
          {
            "zh": "测试与端到端验证：VERSION/package.json 1.4.0、后端产物改名 hymnix-server-1.4.0-x64、README 徽章与「实际包含什么」、CHANGELOG 中英、ARCHITECTURE、HANDOFF、release notes",
            "en": "测试与端到端验证"
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.3.3",
    "date": "2026-11-24",
    "headline": {
      "zh": "安全修复与代理能力",
      "en": "Security fixes and proxy support"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "联网搜索功能",
            "en": "联网搜索功能"
          },
          {
            "zh": "工具调用接口",
            "en": "工具调用接口"
          },
          {
            "zh": "语音输入功能",
            "en": "语音输入功能"
          },
          {
            "zh": "会话桥接器模拟接口代理",
            "en": "会话桥接器模拟接口代理"
          },
          {
            "zh": "公开隧道可直接访问未鉴权的管理接口修复：server/gateway_core.py:1422-1439` 将 `/admin/network`、`/admin/config`、`/admin/cloud`、`/admin/cloud/test`、`/admin/tunnel`、`/admin/ollama` 直接分派给处理函数；这些函数（`1174-1183`、`1196-1213`、`1215-1262`、`1264-1318`、`1321-1357`）没有先调用 `_admin_ok()`。管理密钥校验只在另一些通用管理路由和审批接口里执行。",
            "en": "公开隧道可直接访问未鉴权的管理接口修复"
          },
          {
            "zh": "普通 API 密钥可调用 Ollama 管理接口修复：_dispatch` 对未命中的路径回落到 `_proxy`（`server/gateway_core.py:1460-1461`）。`_proxy` 只校验普通 API 密钥，之后把原 HTTP 方法、路径和请求体转发给 Ollama（`2326-2343, 2434-2450`）。因此普通访客可直接请求 `/api/delete`、`/api/pull` 等管理路径，而不需要 `/admin/*` 管理密钥。项目又通过 `/connect` 把同一个全局 API 密钥发给访客。",
            "en": "普通 API 密钥可调用 Ollama 管理接口修复"
          },
          {
            "zh": "访客模式与云端模式的聊天请求会被主进程拒绝修复：desktop/src/main/main.ts:126` 的 `gatewayUrl()` 只接受 `http:` 且主机为 `127.0.0.1` 或 `localhost`。聊天 IPC 在 `233-235` 对所有请求都调用该函数。可是 `desktop/src/renderer/main.tsx:443-446` 在访客模式传入朋友的 HTTPS 隧道 URL，在云端模式传入外部服务 URL。二者都会在请求发出前被 `gatewayUrl()` 抛错拒绝。",
            "en": "访客模式与云端模式的聊天请求会被主进程拒绝修复"
          },
          {
            "zh": "每日配额在 Electron/headless 网关中不生效修复：`_quota_block()` 读取的是 `RUNTIME[\"daily_quota_tokens\"]`，其初始值固定为 `0`（`server/gateway_core.py:174, 203-205`）。桌面端 `/admin/config` 更新只改 `CFG`（`1253`），headless 启动路径没有把持久化 `CFG` 同步进 `RUNTIME`；旧 Tk 界面另有一段同步代码，但桌面打包使用的是 `headless_gateway.py`。因此设置页面/终端报告配额已保存，实际请求仍不受配额限制。即使补上同步，当前计数 `_IP_USAGE` 也只在进程内，重启网关会清零。",
            "en": "每日配额在 Electron/headless 网关中不生效修复"
          },
          {
            "zh": "统一组件语言",
            "en": "统一组件语言"
          },
          {
            "zh": "Anthropic 适配：POST /v1/messages，系统提示提到顶层，同角色合并，thinking_delta 映射推理区，max_tokens 可配",
            "en": "Anthropic 适配"
          },
          {
            "zh": "OpenClaw 适配：默认 127.0.0.1:18789，模型写成 openclaw/<agent>，带 x-openclaw-agent-id，未开启时提示配置键",
            "en": "OpenClaw 适配"
          },
          {
            "zh": "个性化主题增加：增加暗亮各色主题",
            "en": "个性化主题增加"
          },
          {
            "zh": "个性化主题明暗主题分类：统一语义令牌层，每套预设独立主题文件，Inter 与 JetBrains Mono 本地随包",
            "en": "个性化主题明暗主题分类"
          },
          {
            "zh": "多条会话记录实际都指向最后保存的同一段对话修复：saveChat()` 每次只覆盖一个 `localStorage` 项 `hymnix.chat.saved`，另一个 `hymnix.chat.history` 只保存列表元数据（`desktop/src/renderer/main.tsx:780-788`）。历史页和侧栏点击任意会话时，都读取同一个 `hymnix.chat.saved`（`967、1269`），而不按会话 ID 取内容。保存多次后会显示多条历史记录，但打开它们都会得到最后一次保存的对话；单条删除也没有入口。",
            "en": "多条会话记录实际都指向最后保存的同一段对话修复"
          },
          {
            "zh": "多个已宣传的功能在桌面端没有可访问的实际页面修复：导航只列出 Chat、History、Gateway、Models、Terminal、Monitor、Changelog、Support、Settings（`desktop/src/renderer/main.tsx:51-55`）。Tools 和 Approvals 虽有渲染函数，却没有导航入口；Files 有渲染函数但 `renderView()` 不调用它；Plugins/Logs 等则落入“尚未接入真实工作流”的占位页（`1236-1248`）。根目录 README 宣传了文件、插件、审批、OCR、Git、diff、用量等完整功能，实际 Electron 界面与承诺不一致。`desktop/README.md` 自己仍称此项目为迁移基础并列出功能缺口，这进一步说明发布说明与桌面体验没有统一口径。",
            "en": "多个已宣传的功能在桌面端没有可访问的实际页面修复"
          },
          {
            "zh": "访客连接后没有可用的“断开/切回本地”动作修复：访客连接成功后唯一设置连接模式的位置是 `guestConnect()` 中的 `setMode(\"remote\")`（`desktop/src/renderer/main.tsx:1192-1196`）。代码中没有切回 `local` 的调用；欢迎面板选择“作为主机”后只关闭面板（`1077-1098`），不会清除访客状态。用户连接朋友后会持续把模型列表和聊天请求发往远端，直到重启应用，或重新连接到其他主机。",
            "en": "访客连接后没有可用的“断开/切回本地”动作修复"
          },
          {
            "zh": "插件“沙箱”不是进程隔离，超时也不会停止插件代码修复：插件代码通过 `exec(code, ns, ns)` 在网关 Python 进程内执行（`server/hxcore/plugins.py:253-255, 283-294`）。导入白名单和受限 builtins 不是操作系统安全边界，插件代码与网关共享进程权限。所谓超时只是 `Future.result(timeout=...)` 返回超时，线程池里的 Python 代码仍继续运行；目前 AST 检查只拦截测试表达式恰好是常量 `True` 的 `while`，不能构成可靠的资源限制。加载恶意或有缺陷的插件可持续占 CPU、卡住插件线程池，或尝试利用 Python 对象访问越权。",
            "en": "插件“沙箱”不是进程隔离，超时也不会停止插件代码修复"
          },
          {
            "zh": "清理对话日志时先删原记录，后写归档修复：_admin_cleanup()` 先把过滤后的内容覆盖原日志（`server/gateway_core.py:1810-1814`），之后才创建并写入归档（`1816-1826`）。如果归档写入失败，接口只返回 `archive_error`，原始匹配记录已经删掉。此行为违背文档中“删除前归档”的承诺，在磁盘满、权限异常等情况下会造成不可恢复的数据丢失。",
            "en": "清理对话日志时先删原记录，后写归档修复"
          },
          {
            "zh": "输入框新增「对话 / 代码」模式切换，代码模式注入编程代理提示",
            "en": "输入框新增「对话 / 代码」模式切换，代码模式注入编程代理提示"
          },
          {
            "zh": "对话自动保存可搜索历史，支持置顶/删除/撤销",
            "en": "对话自动保存可搜索历史，支持置顶/删除/撤销"
          },
          {
            "zh": "对话与管理页明确显示服务状态与配置步骤",
            "en": "对话与管理页明确显示服务状态与配置步骤"
          },
          {
            "zh": "桌面插件中心：隔离式插件管理，新插件默认停用需审权限，撤销权限立即卸载",
            "en": "桌面插件中心"
          },
          {
            "zh": "修复文件与日志页导航，原生窗口背景跟随外观模式",
            "en": "修复文件与日志页导航，原生窗口背景跟随外观模式"
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.3.2",
    "date": "2026-11-20",
    "headline": {
      "zh": "主题系统、对话跟随、下载暂停与启动提速",
      "en": "Themes, chat follow, pausable downloads and a faster start"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "新增主题系统：纯白与纯黑两套基准主题，按主题着色的滑块与更新日志时间线。",
            "en": "Adds the theme system with pure white and pure black baselines."
          },
          {
            "zh": "对话自动跟随与下载暂停：长回复滚动跟随，模型下载可暂停续传。",
            "en": "Chat follow and pausable downloads."
          },
          {
            "zh": "终端桥接：渲染层可经主进程与终端会话通信。",
            "en": "A terminal bridge from the renderer to the main process."
          },
          {
            "zh": "启动优化：窗口 42 ms 可见，取消 9.7 s 的端口预检，网关健康结果缓存。",
            "en": "Startup: the window shows in 42 ms, the 9.7 s port preflight is gone, health is cached."
          },
          {
            "zh": "应用退出后台占用完全解决：退出后后台内存占用留存问题",
            "en": "应用退出后台占用完全解决"
          },
          {
            "zh": "开源模型下载功能优化：下载功能人性化管理功能优化",
            "en": "开源模型下载功能优化"
          },
          {
            "zh": "模型管理功能优化：管理功能优化",
            "en": "模型管理功能优化"
          },
          {
            "zh": "复现本机服务调用失败BUG并修复：网关造成的逻辑错误修复",
            "en": "复现本机服务调用失败BUG并修复"
          },
          {
            "zh": "模型下载优化：可视化进度条",
            "en": "模型下载优化"
          },
          {
            "zh": "模型下载暂停功能：下载暂停功能增加",
            "en": "模型下载暂停功能"
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.3.1",
    "date": "2026-11-18",
    "headline": {
      "zh": "网关安全与启动加固：固定端口移除，网关故障不再拖垮应用",
      "en": "Gateway security and startup hardening"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "移除固定网关端口：改为回环地址上的动态端口分配，启动时探测空闲端口，消除端口冲突与固定端口暴露面。",
            "en": "Removes the fixed gateway port in favour of a dynamic loopback port chosen at startup."
          },
          {
            "zh": "主进程与网关解耦：建窗不再等待网关，网关不可用时应用照常启动并给出可操作提示，而不是退出。",
            "en": "The window no longer waits for the gateway; the app starts even when the gateway is unavailable."
          },
          {
            "zh": "网关故障降级：启动失败不再触发进程退出，改为错误态呈现并提供重启入口。",
            "en": "A failed gateway surfaces as an error state with a restart action instead of terminating the app."
          },
          {
            "zh": "新增无头网关入口，供 CI 与无界面环境拉起同一套网关。",
            "en": "Adds a headless gateway entry for CI and other windowless environments."
          },
          {
            "zh": "新版界面语言适配：5 种语言收缩为 2 种，法／俄／西界面暂时缺失。",
            "en": "新版界面语言适配"
          }
        ]
      }
    ],
    "latest": false
  },
  {
    "version": "1.3.0",
    "date": "2026-11-17",
    "headline": {
      "zh": "从 Tk 到 Electron：客户端重建，宿主与访客双模式",
      "en": "从 Tk 到 Electron：客户端重建，宿主与访客双模式"
    },
    "sections": [
      {
        "title": {
          "zh": "本次更新",
          "en": "In this release"
        },
        "items": [
          {
            "zh": "客户端技术栈替换：Tk 客户端废弃，Electron+React 重建，新增 111 文件。",
            "en": "客户端技术栈替换"
          },
          {
            "zh": "客户端与服务端合并：取消双程序发布，单应用承载 Host／Guest／Local。",
            "en": "客户端与服务端合并"
          },
          {
            "zh": "宿主分享与公网隧道：共享名称／密码加一键隧道，无密码拒绝启动。",
            "en": "宿主分享与公网隧道"
          },
          {
            "zh": "访客接入模式：凭地址与凭据接入他人主机，模型与对话跟随对方。",
            "en": "访客接入模式"
          },
          {
            "zh": "云端 API 对话来源：OpenAI 兼容端点作为第二来源，密钥掩码保存。",
            "en": "云端 API 对话来源"
          },
          {
            "zh": "应用内预览窗格：内嵌 Chromium 预览本地文件与 URL。",
            "en": "应用内预览窗格"
          },
          {
            "zh": "窗口外观重构：自绘标题栏、移除原生菜单栏、统一品牌图标。",
            "en": "窗口外观重构"
          },
          {
            "zh": "构建与 CI 切换：移除 Tk 构建，改 PyInstaller 网关 + Electron 桌面。",
            "en": "构建与 CI 切换"
          },
          {
            "zh": "本地模式鉴权缺省值：未配置密钥时回退本机网关密钥，恢复模型列表与对话可用性。",
            "en": "本地模式鉴权缺省值"
          },
          {
            "zh": "网关地址可视化与重启：bootstrap 回传实际监听地址与端口，提供重启能力。",
            "en": "网关地址可视化与重启"
          },
          {
            "zh": "模型目录：30+ 可下载条目、搜索、与已安装列表分离。",
            "en": "模型目录"
          },
          {
            "zh": "聊天渲染增强：Markdown、代码块复制、思考过程折叠。",
            "en": "聊天渲染增强"
          },
          {
            "zh": "右侧控制栏：模型／推理强度／会话读写／GPU 与内存遥测。",
            "en": "右侧控制栏"
          },
          {
            "zh": "终端控制台：状态条、隧道实时日志、gateway 命令集。",
            "en": "终端控制台"
          },
          {
            "zh": "设置项扩展：测试通道、开机／全屏启动、缩放、GPU 加速、缓存位置等。",
            "en": "设置项扩展"
          },
          {
            "zh": "导航结构重组：17 页收敛为 9 页，Gateway 升为一级页面。",
            "en": "导航结构重组"
          },
          {
            "zh": "历史页语义变更：由网关请求记录改为本机保存的对话。",
            "en": "历史页语义变更"
          },
          {
            "zh": "交互缺陷修复：回车发送、移除注入时间戳、隧道状态一致、Ollama 一键启动。",
            "en": "交互缺陷修复"
          },
          {
            "zh": "文档与品牌更新：双语 README、中文变更日志、9 张截图、SignPath 说明。",
            "en": "文档与品牌更新"
          },
          {
            "zh": "健康探测容错增强：上调探测超时与总等待时长，版本判定改前缀匹配。",
            "en": "健康探测容错增强"
          },
          {
            "zh": "健康检查结果缓存：/health 响应施加 5 s TTL 缓存。",
            "en": "健康检查结果缓存"
          },
          {
            "zh": "Ollama 可执行文件解析：按标准安装路径优先级解析，返回结构化未安装错误。",
            "en": "Ollama 可执行文件解析"
          },
          {
            "zh": "后端路径双态解析：区分打包态与开发态可执行文件路径，同步打包资源配置。",
            "en": "后端路径双态解析"
          },
          {
            "zh": "头部连接栏规范化：限定 Chat／Gateway 渲染，单行不换行并补充窄屏断点。",
            "en": "头部连接栏规范化"
          },
          {
            "zh": "启动遥测日志：启动阶段耗时、子进程输出、就绪／失败原因落盘 startup.log。",
            "en": "启动遥测日志"
          },
          {
            "zh": "版本标识单一事实源：版本号由 package.json 经构建注入，剥离界面硬编码。",
            "en": "版本标识单一事实源"
          },
          {
            "zh": "Unix 域套接字监听能力：支持经 HYMNIX_SOCKET 仅监听本地套接字、不绑 TCP 端口。",
            "en": "Unix 域套接字监听能力"
          },
          {
            "zh": "测试、CI 与发布物同步：契约测试更新，CI 锁定 pnpm 10，产物重命名并附校验值。",
            "en": "测试、CI 与发布物同步"
          },
          {
            "zh": "更新日志覆盖缺口：CHANGELOG.md 缺 1.3.1 段落，应用内置条目无中文译文。",
            "en": "更新日志覆盖缺口"
          }
        ]
      }
    ],
    "latest": false
  }
];
