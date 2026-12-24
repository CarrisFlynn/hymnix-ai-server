# 更新日志

本项目所有值得记录的变更都写在这里。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

[English](CHANGELOG.md) | **简体中文**









## 1.7.0

### 界面与交互

- 重做应用外壳：280px 侧栏、圆角主面板、两行会话头部、主题色下划线页签和最大 880px 的居中阅读列。
- Orbit 与普通 AI 在侧栏改成常驻双模式切换。Orbit 显示工作区、读写改跑验等能力、工具策略和 Claude Code 入口；普通 AI 只保留日常对话、附件和模型选择，隐藏工具策略与执行页签。
- 输入区改成 20px 圆角悬浮卡片，工具按钮、模型面板、按钮按压与焦点反馈统一成轻量一致的节奏，并保留减少动态效果的系统偏好。
- 模型未就绪时，欢迎页仍保留 Orbit / AI 的身份与能力说明，只把启动本地服务或配置云端供应商作为次级提示。
- 界面主字体改为内置 DM Sans，英文问候使用 Source Serif 4；会话正文与输入框统一 14px/24px，侧栏行与控件 14px/20px。
- 顶栏新增「应用 / 编辑 / 视图 / 帮助」可用菜单，全局功能在 Workspace 之上完整展开，会话列表位于下方。
- 中文界面内置 Noto Sans SC 全量字体，中文问候改为「今天想做点什么？」，不再使用宋体或衬线字体，整个界面只用一套无衬线字体。
- 全站统一一套字号和字重：页面标题 20/28、区块标题 15/22、正文与标签 14/22、按钮与输入 14/20、辅助信息 12/18、会话 14/24、终端 14/24、代码 12/20；字重只用 400/500/600，清掉 10/10.5/11/12.5/13/13.5/14.5 等零碎字号与 450/550/650 等中间字重。
- 所有表单控件统一 36px 高、8px 圆角与同一焦点环，覆盖设置、模型发现、供应商表单、共享和自动化弹窗；行距按同角色对齐，不再出现原生 26px 输入框、尖锐直角与混杂行距。
- 新增跨页字号探针与全界面文字普查探针，逐页读取实际渲染值，任何页面偏离统一标准都会直接报错。
- 新增回退功能：每条用户消息操作行新增回退按钮，在当前会话内就地撤回该消息及之后的对话，并可一并恢复这些轮次里 Orbit 文件工具改过的文件；支持 `/rewind` 与 `/undo` 选择消息。每个会话保留最近 50 个检查点，文件备份仅保存在本机用户数据目录。
- 新增上下文页：侧栏新增一级「上下文」页，包含 7 天 token/费用/对话 KPI、7 天柱状图、最近 28 天活动热力图、提问与回复占比环图，以及可按时间筛选、搜索并跳转到对应会话 Context 标签页的会话卡片；Context 标签页显示占用条、系统提示词/工具定义/对话组成、剩余 token、折叠消息数与最近 8 条上下文演变；`/context` 在对话里输出同样的报告。
- 内化搜索核心：`web.search` 支持 Bing、百度、DuckDuckGo、360、SearXNG 自动顺序回退；设置新增「搜索」分区，可启停引擎、调整顺序、填写 SearXNG 地址并测试已启用引擎；工具结果返回实际生效引擎、失败尝试与回退说明；401/402 冷却 10 分钟、403/429 冷却 60 秒、5xx/超时重试一次。
- 内化右侧分聊：`/side`、Ctrl+Alt+S、选中对话文字后的「分聊」按钮，以及右侧栏分聊列表/输入框；分聊从当前主会话分叉、独立保存且不出现在左侧列表。分聊接入共享流式 agent 执行器，代码模式下可调用 Orbit 工具并通过统一审批，工具结果回到分聊；右侧栏为与主对话并排的独立列，消息、分叉分隔线和圆角输入框与主聊天统一。边界：分聊里的工具改动暂不进入 rewind 检查点。
- 界面收敛：空态改为问候语 + 输入框 + starter 胶囊，模型服务状态合并为输入框上方单行状态条；移除底部 GPU/VRAM/RAM 数据；侧栏保持全部 10 个全局入口常驻（双列网格，不折叠任何入口）；阅读列 780px、输入框等宽；模型面板收窄为 400px 浮层；去掉重复 Orbit 胶囊并新增可见「分聊」按钮。
- 修复网关与远程连接：local/cloud/remote 显式路由解决本地 complete 401 与本地网关 key 泄露；远端明文 HTTP 禁发密码/token；网关崩溃退避重启、外部失败回退自有进程、Sharing 页错误与重启、真实在线人数；共享网关支持主机云 provider；Ollama 工具消息转换、断开即临时封禁、客户端断开停止上游、配置热更新/密钥轮换、隧道并发与原子写配置、provider 探测与流式完整性修复。
- 媒体检查已接成只读工具：`media.read_image`/`media.read_video`/`media.read_audio` 返回结构化证据，视频有界抽帧且不返回 base64，音频可选转写；缺 ffmpeg/provider 明确报错并保留 attempts/failures；路径受工作区与授权目录约束。
- 搜索后端新增 Exa/Tavily/Firecrawl/Parallel 付费适配与多引擎并发合并（并发≤3、URL 去重、来源保留、≤20 条）；设置页新增四个付费引擎密钥输入并随设置保存，新增 multi_search 工具与 web:multi IPC 供模型并发合并多引擎结果。
- 图像/视频生成已接通主进程 IPC、设置 → 图像与视频面板（接口地址/API 密钥/模型 + 生成按钮与预览）和 media.generate_image / media.generate_video 工具；数据图保存在工作区 .orbit/generated/，缺失配置明确 provider_unconfigured。
- 图像参考图/图生图：设置页可选 PNG/JPEG/WebP ≤8MB 参考图，带参考图走 /images/edits multipart；media.generate_image 支持 referenceImagePath（工作区/授权目录 + 类型/大小校验）；新增 10 个单测与 Electron 探针验证。
- 视频首尾帧：设置页可选择首帧/尾帧（PNG/JPEG/WebP ≤8MB），带帧走 multipart first_frame/last_frame，无帧保持 JSON；media.generate_video 支持 firstFramePath/lastFramePath；新增 12 个单测并扩展 Electron 探针。
- Office 只读预览已接通主进程 IPC、office.preview 工具与 /office <路径> 内嵌预览弹窗（DOCX 段落 / PPTX 幻灯片文本 / XLSX 表格）；slash 带参数 Enter 直接执行。
- Office 创建已接主进程 IPC、preload 与 3 个 agent 工具（office.create_docx/pptx/xlsx，需审批，仅工作区与 write 授权目录可写，默认不覆盖）；真实厂商/Office 打开兼容性待验证。
- 新增 /docx /pptx /xlsx：把当前对话导出为 Office 文件（默认写入工作区 orbit-export-*），并自动用 Office 预览打开；office-export-probe 覆盖三种格式。
- Office 导出支持 `--overwrite`/`--force` 覆盖；默认拒绝覆盖并提示已存在。真实 Word/Excel COM（隐藏窗口只读）验证生成文件可打开且内容正确；PowerPoint COM 未自动化。
- Windows 桌面自动化已接主进程 IPC 与 6 个工具（只读窗口枚举/UIA 控件树；截图、点击、输入、按键需审批），脚本经 EncodedCommand + base64 环境变量隔离；真实桌面调用待受控手测。
- 侧聊气泡/输入栏重复 CSS 已去重；真实 UIA 只读 outline 手测通过（真实 Windows 应用窗口 14 个节点）。
- Sub2API 已接通主进程 IPC 与 设置 → Sub2API 面板：中转站地址、邮箱/密码登录（失败自动注册）、密钥轮换、模型同步与 deepseek-flash 回退、余额/兑换码、退出登录、应用到对话（保存并选中 Sub2API provider）；token/完整 key 只留主进程内存。
- 侧栏保持全部 10 个全局入口常驻，不折叠任何入口；Remote 连接校验网关版本兼容性，心跳 15 秒并在失败时退避到 60 秒。
- 输入栏新增上下文占用环（点击进 Context 页）；分聊快捷键 Ctrl+Alt+S 可在快捷键设置中重绑定；设置新增「高级」分组，成本/钩子/记忆移出常规；会话搜索常驻侧栏，会话列表按已置顶/最近分组；Jobs 空态单卡；≤1024px 侧栏缩为 248px，全部入口/工作区/搜索/会话保持可见、不折叠不覆盖主内容；Remote 页显示连接错误与实时 Connected 状态，连接时校验网关版本兼容性，remote 心跳 15 秒并在失败时退避到 60 秒；Sharing 页展示网关错误并可重启。
- 清理标题、按钮和表单下方的重复解释小字：页面说明、卡片副标题、模型/共享/插件/监控/设置中的冗余提示均移除，只保留必要状态与操作。
- 补齐终端、设置、插件、自动化与推理等级的中文文案，修复中文下拆分按钮出现两个红块、更新日志英文标签被强制大写的问题。

### 模型与供应商

- 供应商目录集中补齐 OpenAI、Anthropic Claude、DeepSeek、火山引擎·火山方舟和 OpenCode Go；OpenCode Go 同时提供 OpenAI 兼容与 Anthropic 协议两种入口。
- OpenCode Go 使用官方 `/inference/go` 的协议路径，自动发送稳定的 `x-opencode-session` 会话头，并从 `/inference/go/v1/models` 读取模型目录。
- 火山方舟使用 `https://ark.cn-beijing.volces.com/api/v3` 的 OpenAI 兼容接口，支持直接填写模型 ID 或推理接入点 ID，也支持从供应商读取可用模型。
- 供应商表单新增保存前「检测连接」与「拉取模型」：直接验证当前地址和密钥，结果合并进模型列表，失败显示具体原因；新表单默认预填 DeepSeek 预设。
- 供应商目录改为三列布局，仅显示名称与简短域名，表单项加宽，减少截断与视觉拥挤。

### Claude Code 任务

- 修复 Windows 上 npm 安装的 Claude Code 启动失败：优先解析 `claude.cmd` 而不是无扩展名的 sh 脚本，并通过 `cmd.exe /d /c` 正确启动完整 TUI。
- 同一修复覆盖 Codex CLI 与 Gemini CLI 的 Windows 启动器。
- Orbit 欢迎页新增「用 Claude Code 执行这个工作区的任务」入口，点击后直接进入已选中 Claude Code 的真实终端，可在工作区里运行完整交互任务。



- 分聊工具调用拥有独立 rewind 检查点（主会话/分聊并行），用户消息可点「回退文件」；审批弹窗不再关闭分聊面板，审批清空后抽屉自动收起。

- 分聊重新支持 read_image：图片进入分聊独立下一轮上下文（最多 4 张，超出提示），不污染主会话；sidechat-image-probe 验证工具列表与图片隔离。

- 分聊 todo_write 已恢复：计划写入 side-<id> 独立槽位并持久化，不污染主会话计划；sidechat-todo-probe 验证。

- 分聊 goal.write 已恢复：目标持久化在 side-<id> 槽位，主会话 goal 与 goal.read 不受影响；sidechat-goal-probe 验证。

- 分聊 present 已恢复：交付物保存在分聊记录并在分聊面板显示（最多 4 个），主会话 deliverables 不受影响；sidechat-present-probe 验证。

- 分聊 ask_user_question 已恢复：共享提问弹窗不关闭分聊面板，回答后分聊继续；并发提问返回 ask_in_progress；分聊排除工具列表清空；sidechat-ask-probe 验证。

- 设置页图像生成结果自动保存到工作区 `.orbit/generated/` 并返回 `path`；media-generation-probe 断言新文件生成并清理。
- 真实桌面截图函数 smoke：computer-use screenshot 成功输出 1707×1067 PNG（临时文件已删除）；点击/输入/按键仍未做受控手测。

- 图像生成支持 MiniMax 原生协议自动识别：`/image_generation`、aspect_ratio、base64/url 与 subject_reference、base_resp 错误；`minimax-image.test.mjs` 3 项通过。

- 图像生成支持 DashScope Wan 同步协议自动识别（仅 dashscope 主机 + wan* 模型）：multimodal-generation/generation、尺寸映射、output.choices 图片与错误解析；`dashscope-image.test.mjs` 3 项通过。

- 支持 DashScope Qwen 异步图像协议：qwen-image / qwen-image-plus 异步提交并轮询任务，解析结果 URL 与失败/超时；`dashscope-async-image.test.mjs` 4 项通过。

- 视频生成支持 MiniMax 原生 text-to-video：自动配置 submit/poll/file-retrieve，成功状态经 file_id 取 download_url；首尾帧明确校验拒绝；`minimax-video.test.mjs` 4 项通过。

- MiniMax 原生视频支持首尾帧：以 data URL 写入 first_frame_image / last_frame_image（JSON），沿用 8MB 单帧限制；minimax-video 测试已更新。

- DashScope 同步协议扩展到 qwen-image-max / qwen-image-2*：支持 referenceImage 以 image data URL 写入 messages content；dashscope-image 测试 4 项通过。

- media.generate_image 支持 referenceImagePaths 多参考图（最多 4 张，单张 8MB）：OpenAI 兼容多图 multipart 用 image[]、单图仍用 image；Qwen 同步编辑写入多个 image content；MiniMax 限 1 张并明确报错；`media-generation-multi-ref.test.mjs` 4 项通过。

- 设置页多参考图：多选文件、缩略图列表逐张清除、最多 4 张提示；IPC media-gen:image 与协议类型支持 referenceImages；media-generation-probe 验证两图缩略图与 image[] 字段。

- computer.screenshot 支持 windowHandle：通过 PrintWindow 截取指定窗口（不抢前台）；实测对离屏 WinForms 窗口输出 420×240 PNG；computer-use-win/ipc 测试更新通过。

- 新增 computer.invoke_element（UIA Invoke/Toggle/SelectionItem/ValuePattern，不抢焦点不移动鼠标，需审批）；真实离屏 WPF 窗口手测：按钮 invoke 成功、TextBox 经 ValuePattern 设为 hello orbit；computer-use 单测通过。

- 新增 computer.get_element（只读）：读取 UIA 控件类型/automationId/bounds/可用与离屏标记、ValuePattern 值（密码脱敏），真实离屏 WPF 窗口读取 TextBox=abc 与 Button 元数据通过；工具总数 81。

- computer.invoke_element 新增 action：invoke/toggle/select、expand/collapse（ExpandCollapsePattern）、scroll_*/page_*（ScrollPattern）；真实离屏 WPF ScrollViewer 手测 page_down 后 VerticalOffset=160、page_up 后回 0；单测通过。

- DashScope wan2.6-image 同步编辑支持 referenceImages（1-4 张）：content 为 text 后接 images，size 1K/2K/4K 映射，enable_interleave=false；dashscope-image 测试 5 项通过。

- computer.invoke_element / get_element 支持按 automationId 匹配控件（elementName/automationId 至少一个，可组合）；真实离屏 WPF 以 automationId InputBox/ClickMe 读取、点击、设值通过；单测通过。

- computer.invoke_element / get_element 新增 index（0-99）选择第 n 个 enabled 匹配；真实离屏 WPF 双同名按钮 fixture 以 index=1 命中第二个并写 second 文件；单测通过。

- 设置页新增图片/视频协议覆盖（imageGenProtocol / videoGenProtocol）：图像可选自动、OpenAI 兼容、MiniMax 原生、DashScope 同步、DashScope Qwen 异步；视频可选自动、通用异步、MiniMax 原生；mediaGenerationProviderConfig 统一应用；media-protocol-override 测试 3 项与 media-generation-probe 通过。

- 设置侧栏搜索：按分组名过滤并自动跳到首个匹配分组，无匹配显示提示；media-generation-probe 与 type-census 通过。

- 命令面板补齐 Context/Monitor/Sharing 页面，并索引全部设置分组（设置 · 图像与视频 等）可直达；新增 palette-pages-probe，UI 探针 28 个。

- 设置页 Ctrl/Cmd+F 聚焦并全选搜索框；切换设置分组时内容滚回顶部；palette-pages-probe 断言聚焦搜索框，type-census 通过。

- computer.invoke_element action 新增 scroll_into_view（ScrollItemPattern）与 focus（SetFocus，可能激活窗口）；工具 schema 与单测更新通过。

- 视频生成支持 DashScope Wan 原生异步协议：dashscope 主机 + wan* 模型自动识别，也可用 videoGenProtocol=dashscope 强制；X-DashScope-Async 提交、/tasks/{id} 轮询、resolution 映射与 video_url 解析；首尾帧明确拒绝；dashscope-video 测试 3 项通过。

- 远程 /health 轮询新增 gateway 版本兼容校验：不匹配时状态 degraded 并提示版本不兼容；gatewayCompatible 抽到 renderer/lib/gateway-version.js，新增单测通过。

- 记忆存储新增 Windows 原子写重试：renameSync 遇到 EPERM/EBUSY/EACCES 最多重试 4 次（20/40/60/80ms），最终失败清理临时文件；修复测试期间偶发 rename EPERM。

- 设置页已保存的生成图改为可点击按钮（title 为保存路径），点击通过 preview.open 打开图片；media-generation-probe 与 type-census 通过。

- computer.invoke_element / get_element 新增 windowHandle（1-4294967295，优先于 windowTitle）：用 AutomationElement.FromHandle 直接定位窗口；工具 schema、IPC、protocol 透传；真实离屏 WPF fixture 通过 windowHandle + automationId 读到 InputBox value=abc 并触发 ClickMe 写 clicked；单测通过。

- computer.list_windows 新增可选 processName（最多 128 字符，大小写不敏感子串过滤，空串不过滤）；schemas/handler 更新，新增单测，computer-use-win 18 项通过。

- computer.get_ui_outline 也支持 windowHandle（1-4294967295，优先于 windowTitle），schema/protocol/IPC 透传；真实离屏 WPF fixture 通过 windowHandle 读出 title 与 6 个节点（含 InputBox/Click Me）；单测通过，computer-use-win 19 项。

- 新增 /html 导出：sessionToHtml 生成自包含 HTML（标题/元信息、转义正文、``` 代码围栏转 pre/code、折叠/错误/工具活动），safeHtmlExportName + writeSessionHtmlExport 写入安全 .html 文件，新增 IPC session:export-html、preload sessionExport.writeHtml 与 protocol 类型；session-export-html 测试 2 项通过。

- 历史对话行新增「导出为 HTML」图标按钮与右键菜单项，exportConversationHtml 可导出任意历史会话；新增 html-export-probe（第 29 个 Electron UI 探针）通过真实 /html 斜杠导出并校验生成文件内容。

- 命令面板动作区新增「Export as Markdown」与「Export as HTML」，可导出当前会话；palette-pages-probe 断言搜索「导出为 HTML」能找到该动作并通过。

- HTML 导出新增轻量行内 Markdown：**粗体** 转 strong、`行内代码` 转 code、http(s) 链接转安全锚点（rel=noopener noreferrer target=_blank），先转义后渲染防脚本注入；session-export-html 测试与 html-export-probe 同步验证通过。

- 上下文窗口查询 fetchContextLength 对非 abort/timeout 的瞬时网络错误重试一次（50ms）；timeout 不重试，context-window 测试 7 项通过并修复全量测试偶发 context_unavailable。

- /html 支持可选文件名参数（/html 自定义名），文档标题保持会话名、文件名经 safeHtmlExportName 清理；html-export-probe 改为 /html probe-report 并断言生成文件名前缀 probe-report- 通过。

- /export 支持可选文件名参数（/export 自定义名），文档标题保持会话名、文件名由 safeExportName 清理；exportConversation(record, activity, fileName?) 与 exportChat(fileName?) 支持；html-export-probe 追加 /export probe-md 并断言 markdown 文件名前缀与标题/内容；修正按钮 onClick 直接引用 exportChat 的类型问题。

- 测试稳定性：cron-window 不可能日期测试改为测量进程 CPU 时间（<180ms）并保留 5s 墙钟上限；test-run-promote 轮询等待从 6s 提升到 20s；media-generation-ipc 断言附带失败结果细节；HTML 导出、设置/命令面板/UIA 与媒体协议等近期迭代同步写入应用内 1.7.0 更新日志。

- computer.get_element 新增 toggleState（读取 TogglePattern.ToggleState：Off=0→off、On=1→on、Indeterminate=2→indeterminate；不支持的控件省略）；工具描述更新；新增单测与真实离屏 WPF CheckBox 手测（toggle 前 on，invoke action=toggle 后 off），computer-use-win 20 项通过。

- computer.get_element 新增 isSelected（SelectionItemPattern.Current.IsSelected，不支持时省略）；工具描述更新；新增单测与真实离屏 WPF ListBox 手测（SelectedIndex=1：One=false、Two=true），computer-use-win 21 项通过。

- computer.get_element 新增 rangeValue/rangeMinimum/rangeMaximum（RangeValuePattern，三个字段均为有限数字时才写入；否则省略）；工具描述更新；单测与真实离屏 WPF Slider 手测（Min 0/Max 10/Value 4 → 4/0/10）通过，computer-use-win 22 项、JS 单测 956。

- UIA get_element 新增 isReadOnly（ValuePattern.Current.IsReadOnly）与 helpText（HelpText trim/空省略/限 512）；单测 + 真实 WPF 只读 TextBox 手测通过（computer-use-win 23 项）。
- HTML 导出新增块级 Markdown：## → h3、### → h4、> 连续引用合并 blockquote，转义与代码围栏保持；测试 3 项通过。
- 设置侧栏搜索与历史搜索支持 Escape 清空；palette-pages-probe 扩展断言筛选重置与分组恢复并通过。

- 品牌徽标换新：使用「未来轨道」青白徽标替换旧红色星标；深色背景抠除并置白底，同步应用侧栏/欢迎页/关于页/托盘/窗口图标与 Windows 安装包 ICO；源图与透明/白底处理稿保存在 `assets/brand/`。

- UIA get_element 新增 `text` / `selection.text` 读取（TextPattern，正文最多 4096 字符并标 `textTruncated`，选区最多 512，密码字段跳过）；新增真实离屏 WPF TextBox 探针 `uia-text-probe.mjs`（选择 world → 文本 Hello world、selection.text world）并注册 run-all；computer-use-win 测试 24 项通过。

- 新增「复制会话为 Markdown」：命令面板与对话菜单/历史右键菜单直达，复用 sessionToMarkdown 生成带标题/模型/时间的 Markdown，通过 navigator.clipboard.writeText 写入剪贴板并 toast 反馈；palette-pages-probe 种子会话并拦截剪贴板验证内容完整。

- 命令面板与设置侧栏新增 `rankSearch` 统一模糊评分（NFKC、去变音、空格分词 AND、整串/前缀/词首/子串/子序列五级评分+稳定排序）；palette probe 增加「图像 视频」「cxt」子序列命中断言，search-rank 单测 10 项。
- compaction 摘要增强：每段保留最后一条助手结论（最多 6 条/140 字符）与工具证据 title/detail（最多 6 条/48+100 字符），总预算 2200 字符，二次折叠继承；新增 compaction-evidence 测试，相关压缩测试 26 项通过。
- `computer.invoke_element` 新增 `action="set_range"`（RangeValuePattern.SetValue，有限数字字符串校验、范围/只读/不支持结构化错误）；真实 WPF Slider 4→7、7→2.5 手测通过，computer-use-win 25 项。

- 徽标融入界面：应用内改用透明抠图（侧栏 30px、欢迎页 96px、关于 46px，带轻量投影），去掉白底贴片感；窗口/托盘/安装包继续使用白底 1024 PNG 与多尺寸 ICO，历史空态也去掉文字星号。

- computer.click 新增可选 clickCount：1（默认）或 2（双击）；脚本循环按下/抬起并在两次点击间 35ms，wrapper 对 0/3/1.5/字符串/NaN 等在运行前返回 invalid_argument；computer-use-win 单测 26 项通过。

- computer.click 新增可选 holdMs（0–3000ms，默认 30ms）：按住时长传入 PowerShell `Start-Sleep -Milliseconds $holdMs`；0/3001/1.5/字符串/NaN 均在运行前返回 invalid_argument；computer-use-win 单测 27 项通过。

- 修复共享页网关版本在直连模式显示 `direct`：`health.gateway === "direct"` 时回退 `__APP_VERSION__`（1.7.0），远程已连接 pill 不再追加 `v direct`。

- 压缩摘要真实接入：main.tsx 将当前对话实时 `evidence`（kind=tool）转成 title/detail/status 传入 `/compact` 的 forceCompact 与自动 compactConversation；依赖项补 evidence，使此前 compaction-evidence 摘要中的工具证据在应用中生效。

- computer.click 新增可选 modifiers（ctrl/shift/alt/meta 数组，去重、最多 4 个）：脚本用 keybd_event 按住并在 finally 释放，异常也恢复修饰键；computer-use-win 单测 28 项。

- 新增 computer.scroll（需审批）：定位屏幕坐标并按 deltaX/deltaY（-10..10 整数，至少一个非零）发送 Windows 滚轮事件；正 deltaY 向上、正 deltaX 向左；computer-use-win 单测 29 项。

- 新增 computer.drag（需审批）：起点/终点坐标 + 可选 left/right/middle 与 durationMs（50–5000ms，默认 400）；脚本按住鼠标逐步插值移动并在 finally 释放，35 项 computer-use 相关单测通过。

- 新增 computer.hover（需审批）：仅移动光标到屏幕坐标（不发送鼠标按键），用于悬停/提示；接入 DANGER_LOCAL_TOOLS/ADVERTISED_TOOLS 与 gateway _TOOL_WRITE；相关单测 36 项。

- computer.get_element 新增 acceleratorKey/itemStatus/isRequiredForForm 读取（trim/空省略/长度上限；computer-use-win 单测 32 项）。

- HTML 导出新增 Markdown 无序/有序列表（`- `/`* `/`1. ` 转 `<ul>`/`<ol>` 列表项，行内加粗/代码/链接继续生效；代码围栏内列表标记保持字面量，注入内容转义；session-export-html 测试 4 项通过。

- computer.keypress 新增可选 modifiers（ctrl/shift/alt/meta，最多 4 去重）：单键按键时用 keybd_event 按住并在 finally 释放；不允许与 Ctrl+ 组合键同时传；computer-use-win 单测 33 项。

- HTML 导出行内渲染新增 *斜体* → `<em>`、~~删除线~~ → `<del>`，块级新增 `---` 分隔线 → `<hr>`；代码围栏保持字面量，session-export-html 测试 5 项。

- 新增 computer.toggle_mouse（需审批）：在当前光标位置按下/释放 left/right/middle 鼠标键，不移动光标；接入 DANGER_LOCAL_TOOLS/ADVERTISED_TOOLS 与 gateway _TOOL_WRITE；computer-use-win 单测 35 项、danger/gates 通过。

- 命令面板新增「刷新网关」与「重启网关」两项快捷动作（复用 loadHealth 与 window.hymnix.restartGateway，i18n 增加 Refresh gateway）；palette probe 增加两项命中检查。

- computer.get_element 新增 isKeyboardFocusable/hasKeyboardFocus 布尔字段（非布尔输入忽略）；computer-use-win 单测 37 项。

- computer.get_element 新增 processId（0-4294967295 安全整数），与 list_windows 进程号对应；computer-use-win 单测 38 项。

- HTML 导出项目列表支持 `- [ ]` / `- [x]` 任务复选框（disabled/checked，转义并保留代码围栏字面量）；session-export-html 单测 6 项。

- 新增 renderer/lib/clipboard.js copyText：navigator.clipboard.writeText 不可用或拒绝时回退只读隐藏 textarea + document.execCommand('copy')，并在 finally 清理；copyConversation 接入；clipboard 单测 3 项，JS 单测总数 +3。

- copyLastReply 改用 copyText 剪贴板回退并给出「已复制/复制此回复失败」toast；命令面板新增「复制上一条回复」入口；palette probe 增加命中检查。

- chat.tsx、components.tsx 与 main.tsx 的所有复制入口（代码块、消息复制、错误详情、终端日志、共享链接/密码、联系邮箱、二维码弹窗 Copy link）全部改走 copyText 回退，renderer 不再直接调用 navigator.clipboard。

- 新增 JSON 会话导出：sessionToJson 输出 hymnix-session v1（导出时间、名称/模型/时间、消息角色与内容/折叠元数据/错误、工具活动）；主进程 writeSessionJsonExport 校验 JSON/大小/安全文件名并写 .json；支持 `/json [名称]` 与命令面板「导出为 JSON」；session-export-html 单测 8 项。

- 新增 /copy 斜杠命令：复制最后一条助手回复（复用 copyLastReply 回退与 toast），SLASH_COMMANDS 同步；html-export-probe 通过 stub clipboard 验证 /copy 复制内容。

## 1.5.6

### 更新

- 应用每十分钟自己检查新版本，未经询问不会下载。
- 更新卡片显示下载百分比，文件落盘后才提供重启安装；失败时说明是检查、下载还是安装出了问题。
- 便携版会明说无法自我更新，而不是给一个按了没反应的按钮。有更新等待安装时，设置上会有一个小圆点。

### 自动化

- 这一页是任务列表：已开启、已暂停、已结束、全部，可按标题、指令与会话搜索，已结束的任务可一次清除。
- 可以在会话里让 Agent 创建任务，也可以自己写。
- 编辑器分「规则」与「记录」，含投递目标、工作区目录和版本校验——任务在别处被改动时保留你的草稿，由你复核或丢弃。
- 每行显示未运行时的状态、计划与下次运行；立即执行、暂停、恢复放在任务里。

### 外观

- 对话文字（10–22px）、代码（10–16px）、终端（10–20px）分别可调。
- 每个字号都带自己的行高；页面标题 20px，正文 14/24，侧栏 14/20。
- 筛选开关统一尺寸，设置行里的开关保持自身宽度。

### 记忆

- `memory.remember`、`memory.list`、`memory.forget` 为一个工作区保存长期笔记，说过一次的偏好不必每次重说。
- 笔记存在应用数据目录、按工作区隔离，两个项目不会看到彼此的笔记；设置里能看到记住了什么，也能一次清空。

### 钩子

- `tool.before`、`tool.after`、`session.start`、`session.end` 可以运行你自己的命令，配置写在一个 JSON 文件里。
- `tool.before` 上设 `onFailure: "block"` 会拦住这次调用，并说明是哪个钩子拒绝的；挂住的钩子会被停止，不会把 Agent 卡死。
- 钩子默认关闭，需要你打开。

### 会话

- 「保存为会话文件」写出一个 `.hymnix.json`；「导入会话」在另一台机器上把它作为新对话打开。
- 文件会被检查：别的格式、更高版本、空对话都会带着原因被拒绝。
- 历史页搜索按相关度排序：每个词都要出现，标题命中优先，每行显示真正命中的那句话；中文按字匹配。 Ctrl+K 命令面板也能按同样的排序搜索已保存的对话，并直接打开选中的那一条。 上下方向键移动高亮，回车打开选中的对话或操作，固定命令也按输入内容筛选。

### 读取网页

- 输入框一个按钮，走与 Agent 相同的受保护通道抓取地址，把正文连同来源与标题引用进消息。
- 长页面按句子截断，并注明保留了多少。

### 修复

- 云端接口的连通性测试不再能被指向本机或内网地址，并区分「地址是内网」与「地址无法解析」。
- 输入框附带的图片现在真正送给能看图的模型：发送前校验图片内容，并按与 `read_image` 相同的上限缩放；已知只支持文本的本地模型仍只收到文件名提示，接口明确拒绝图片时也会退回文件名并明确告知。
- 文件丢在窗口任何位置都能添加；丢偏了也不会让应用把文件当成页面打开。
- 窄窗口下设置仍可用：分类菜单换行显示，语言开关保持自身宽度。
- 1024px 以下侧栏是 56px 的图标栏，而不是 280px 宽的图标列。
- 监控页不再把连接方式显示在版本的位置。
- 中文界面下新会话不再叫 "New chat"。
- 更新日志标签改为中文；「恢复默认」只出现在确实有设置的分类里。

## 1.5.5

四个安全修复。每一个都是靠真实攻击打出来的，每一个都配了会失败的测试。

### 严重

- **一条投毒的网页内容就能改你的机器，全程没人被问。** `worktree.create`、`worktree.remove`、`job.kill` 在审批门禁之前就执行了：模型只要听从网页或仓库文件里夹带的指令，就能在工作区之外创建 git worktree 与分支、删掉一个 worktree、或停掉后台任务。现在它们在分发入口就审批，先于任何分支，卡片写明将发生什么。
- **机器上任意一张图片都能被读走并送给模型。** `read_image` 与交付物检查接受任意绝对路径，完全跳过工作区规则；一条注入指令就能打开私人截图并附到下一轮请求里——如果用的是云端模型，这张图已经离开本机。现在绝对路径遵循 `fs.read` 同一套规则：工作区、工具日志目录、或你授权过的目录，其余一律 `out_of_scope`。

### 网关共享

- **反向代理能读到你的工作区。** 工具门禁原本只看两个转发头来判断"是不是本机的人"，只加 `X-Real-IP`、`CF-Ray` 或 `CF-Visitor` 的代理就被当成本机，只读工具免审批执行。现在是一份十项的转发头清单加一个谓词：loopback 请求只要带**任何**转发头，就说明它经过代理，无论代理是否受信，都不是坐在这台机器前的人。
- **改分享密码踢不掉已经进来的人。** 访客用分享密码换到的就是网关密钥，而此前没有任何地方轮换它。现在改密码、关闭共享、或发送 `revoke_tokens` 都会轮换密钥，新密钥只在宿主机面板返回一次；共享关闭期间，非本机来源携带旧密钥一律拒绝。

### 加固

- **"总是允许"和"本次会话允许"真的生效了。** 这两个开关以前只被网关审批路径读取，本地审批不读，所以勾了还会继续弹卡片。
- **审批卡脱敏。** 密码、token、key、cookie 参数在展示与归档前打码。

### 验证

- 两个测试文件加一个真机探针覆盖这些边界：工作区外的图片返回 `out_of_scope`；`worktree.create` 停在审批卡上；十个转发头逐个被拒、本机直连放行；共享关闭时远程持有效密钥也被拒。具体数字见 `docs/facts.json`。

## 1.5.4

重写以来最大的一次能力补齐：Agent 能接 MCP 服务器、能用不回溯的引擎做正则搜索、能免审批读仓库，而且每个工具的回答都会说清自己到底做了什么。

### MCP

- **MCP 服务器把工具交给模型。** `mcp.json` 里的服务器以 stdio JSON-RPC 拉起，工具以 `mcp__server__tool` 出现。
- **信任跟随工具定义。** 主进程标为危险的工具先问；`trusted: true` 让服务器不必每次调用都弹审批。
- **`/mcp` 区分"死了"和"卡住"**，列出存活状态，并说明某个服务器为什么停了。
- **`mcp.json` 热重载**，不必重启应用；重载后的服务器立刻对模型可见。
- **答案有上限**：32 KB 内联，其余落到工作区外可翻页的日志。

### 搜索

- **正则在 O(n·m) 的线性引擎上跑。** Thompson/Pike VM，不回溯：恶意 `(a+)+$` 跑 6 万字符只需 39 ms。
- **不支持的语法直接拒绝，不做近似** —— 前瞻、反向引用、命名组、Unicode 属性返回 `regex_unsupported`；超长重复返回 `regex_too_complex`。
- **字面搜索可忽略大小写、可整词匹配**；预览被截断时会说明。
- **搜索会说哪些文件没读、哪些目录没进**，不再暗示结果完整。

### 读仓库，不用审批

- **`repo.status`、`repo.diff`、`repo.log`、`repo.branches`** 回答工作区状态、改动内容、近期历史与分支列表 —— 只读，不再弹审批抽屉。
- **`/git` 与 `/diff`** 把同样的答案放进对话，包含暂存区与工作区两列。
- **`repo.diff` 能回答"自上次提交以来的全部改动"**。

### 文件操作更安全

- **删除或移动链接只动链接本身**，不碰它指向的东西；目标已消失的断链仍可删。
- **删除文件和写文件同一套"先读再改"规则。**
- **`fs.write` 区分新建与覆盖**；大于一次调用上限的文件可以分块写入。
- **目录树会点名没列出的目录**，标注每项类型，链接目录按目录显示。
- **读取要么给真文本，要么说明不是文本**；预览、文件窗口与被截断的答案都在字符边界切开，不切半个字。

### 回答更诚实

- **`shell.run` 报告命令是否成功**，不只说"有回显"。
- **`test.run` 报告套件结论**，不再返回第二个 `ok`。
- **`todo_write` 报告合并了什么、丢弃了什么。**
- **`session.search` 报告搜了多少会话。**
- **被委派的子代理报告自己是否还在工作。**

### 运行时

- **超时的命令或测试套件转为后台 job 继续跑**，日志可翻页而不只能看尾部。
- **只读调用并发上限 8**，结果仍按模型请求的顺序返回。
- **回合不再六轮就截断**，上限改为 40。
- **提问有截止时间，超时不等于同意。**
- **Escape 可以关掉提问**，不再困住键盘。
- **存储写满会明说**，不会悄悄丢掉这一轮。

### 技能与图片

- **模型知道有哪些技能**，能按名字调用；运行中安装的技能会立刻出现在斜杠菜单。
- **图片先缩放再进模型** —— 长边 1568 px、1.15 MP，只缩不放。

### 发布工程

- **发布数字改为实测。** `pnpm facts` 跑测试、工具检查与页面检查，写入 `docs/facts.json`；CI 有独立 job 在文件过期时失败，文档不会再漂移。
- **Python 测试全量纳入**：发现式运行覆盖全部 30 项，包括此前在门禁之外的网关生命周期。
- **本地门禁约 1.8 分钟**（642 条 JS、30 条 Python、63 个工具、56 个快速探针、6 个行为探针、10 个页面）。

## 1.5.3

这一版两件事：自动化交给 Agent 创建、你负责审阅；工具输出不再声称自己没有的东西。

### 自动化

- **任务由 Agent 创建。** `schedule.create`、`schedule.list`、`schedule.view`、`schedule.edit` 四个工具交给模型，背后是宿主自己的任务存储。自动化页只负责展示与管理，主按钮改为开一段对话，不再弹表单。
- **六种定时与 RRULE。** 一次性时刻、固定间隔、每日／每周墙钟时间、五段 cron 表达式、相对延迟，以及 DTSTART + RRULE 递归规则（DAILY／WEEKLY／MONTHLY／YEARLY，支持 INTERVAL、COUNT、UNTIL、BYDAY（含序数）、BYMONTHDAY、BYMONTH、BYHOUR、BYMINUTE）。集合之外的写法直接拒绝，不做近似。
- **三种投递目标。** 当前对话、首次运行创建后复用同一个对话、每次运行新建对话——最后一种不允许快于一分钟一次。
- **投递记录。** 每个任务保留最近 200 次、30 天内的投递，弹窗逐条列出状态、时间与细节。

### 更新日志

- **从汇总改成发布记录。** 应用内更新日志由需求底表的 139 条记录构建，按每条完成日期归入版本，再用底表尚未覆盖的版本续上。十个版本、最新在前，每个版本只列自己交付的内容。
- **版式按产品文档来做。** 版本号、日期、标题，条目以等宽字体标注技术主体，描述用正文。

### 工具

- **`shell.run` 保留每路输出尾部**，完整日志落盘，长构建事后仍可读。
- **`fs.read` 按行窗口深入大文件**，读到末尾时返回 `totalLines`。
- **`web.fetch` 不再把截断的页面说成完整。** 上限 2 MB，触顶显式返回 `capped`，HTML 归一化为纯文本并保留 `title`。
- **`repo.search` 支持 `include` 与 `path` 收窄**，文件列表触顶时返回 `filesCapped` 与 `candidates`。
- **工作区指令文件纳入 system prompt** —— 根目录的 AGENTS.md 等四个，限长并标注来源。

### 修复

- **置顶不再被待保存的写入覆盖。** 消息排队自动保存的几百毫秒内点置顶，以前会被旧快照覆盖丢失。
- **固定会话真的固定。** `new_once` 以前记的是上一个会话 id，导致每次都新开；现在记录本次实际落点。
- **只读工具不再要审批。** 列出定时任务原本落在危险集合里，会弹审批抽屉并可能阻塞五分钟。
- **共享密码只有一个门槛。** 校验清单、Start 按钮与网关现在都要求至少 10 个字符。
- **有限次数的递归会结束。** `COUNT` 以前只解析不生效；`COUNT` 与 `UNTIL` 并存按规范直接拒绝。
- **闰日表达式能触发。** cron 搜索窗口原本只有一年，2 月 29 日返回空；现在看五年。

### 发布工程

- **门禁重新覆盖界面。** `pnpm check` 末尾串行跑 6 个 Electron 行为探针——标题跟随、共享校验、Agent 建任务、投递目标、置顶竞态、只读工具审批——CI 里单独一条 job。
- **CI 在 Windows 上跑完整门禁**，行为探针作为第二个 job，界面回归独立失败。
- **每个文件一种行尾。** `.gitattributes` 终结了 CRLF/LF 反复造成的整文件 diff。

### 验证

- 各项实测数字（JavaScript 测试、Python 测试、工具数、探针数、页面数）由 `pnpm facts` 生成到 `docs/facts.json`，并由 `pnpm check` 校验，不再手写在文档里。

## 1.5.2

修补版。修掉 1.5.1 引入的回归、一直标着“未触及”的 backlog，以及一处"显示了却没执行"的共享校验。没有新功能。

### 修复

- **新对话真的是空的。** 按钮只换了会话 id，上一轮对话还留在屏幕上并被存成第二个会话，下一条消息还带着用户没选过的上下文。
- **撤销恢复的是被删掉的那条对话。** 删除当前会话时 id 被换掉，撤销只还原消息，下一次自动保存就多出一条。
- **窗口标题跟着对话走。** 名字写进了存储却没进窗口，新聊天会一直显示 "New chat" 直到刷新。
- **历史时间按内容变化。** 原来比的是消息条数，重新生成回复、删掉一轮都改了内容却不动时间。
- **草稿不等于对话。** 发不出去的消息原来会在历史里留一条空记录；现在只有真实消息或已有会话才会落盘。
- **首屏有主题了。** React 挂载前的引导脚本还写着已退役的深色主题，全新深色启动和从 1.5.0 升级在挂载前没有颜色变量。
- **快捷键落到表上写的地方。** Ctrl+4 去了终端、Ctrl+5 去了任务，而表上承诺的网关监控页存在却没有任何入口。现在表和侧栏一致，监控页也有了入口。
- **共享三步真的生效。** "设置共享密码"在强度不足时显示未完成，但 Start sharing 只要求非空，一个字符的密码就能把机器放到网络上。按钮现在要求与清单一致，并说明缺哪一步；网关保存时也拒绝少于十个字符。
- **侧栏删除是真按钮**，淡出状态下也能用 Tab 聚焦。
- **历史右键菜单可以关掉**：Esc、滚轮、失焦、缩放；也不会再开在屏幕外。
- **终端头部显示本地时间**，不再是看起来像时钟坏了的 ISO/UTC 串。
- **没有模型在应答时不宣称推理档位**，发送按钮禁用并说明原因。

### 底层

- **折叠不再让用量倒退。** 折叠卡记录它替换掉的轮次，统计时加回来；重复折叠不会重复计算。
- **折叠卡不再改变组件的 Hook 数量。** 早退在 useState 之前，复用的实例会抛错；现在先声明 Hook。
- **慢盘上工具超时真的会触发。** `fs.read`、`repo.search` 原来是同步读，钉住事件循环；现在异步，搜索在文件之间让出。
- **POSIX 上超时也能杀死进程树。** `shell.run`、`test.run` 原来没有进程组。
- **tar 解包会解析目标目录。** 原来只做字符串前缀判断，目标里预置的链接能把写入带到外面。
- **终端重附着不会抢走会话。** 异步链可能在新会话开始后返回并覆盖它；现在用代次号取消，且只有屏幕上的会话能清空面板。

### 验证

- 316 条 JavaScript 测试、22 条 Python 测试、typecheck、设计令牌、九套主题 279/279 对比度、56 个工具、6 个浏览器探针、9 个侧栏页面。
- 数据层回归与键盘路径都在运行中的构建里验过，不只靠单元测试。
- CI 现在对每次 push 与 PR 在 Windows 上跑完整门禁。

## 1.5.1

这一版全在你手能碰到的地方：要多少推理、怎么删一条对话、以及两套配色——主题色终于铺开成面，而不只是几个字。

### 安全

- **路径检查先解链接，再判边界。** 工作区里一个指向外部的 junction，原来能通过包含性检查——因为检查只做了规范化，没有跟随链接。现在每个工具都先解析最近一个存在的祖先，再对它判边界，返回的仍是用户写的那条路径：错误信息不该泄露文件真实位置。
- **网络抓取挡得更全。** 原来的黑名单漏了地址族：IPv4 映射的 IPv6、NAT64 写法、保留段，都能换个写法摸到同一个内网地址。现在一律拒绝，而且**校验通过的地址就是真正连接的地址**，第二次 DNS 应答无法把请求转走。
- **畸形请求回 400，不是 500。** 共享端点收到无法解析的请求体时返回了服务器错误——一个客户端 bug 就变成一屏失败日志。
- **访客碰不到磁盘。** 接入别人机器的会话，在工具与文件端点上直接拒绝：宿主提供的是算力，不是存储。
- **错误 key 不能再清零自己的封禁计数。** 某些路径上重复使用无效 key 会重置计数；现在计数只往前累加，直到时间窗过期。
- **重命名是全有或全无。** 跨文件重命名里有一处落不下去，整个操作一个字节都不写，并说明是哪个文件拒绝——而不是留下半改完的代码树。
- **补丁保留文件原本的换行。** 给 CRLF 文件打补丁原来可能留下混合换行，一次编辑在别人 review 里变成整文件 diff。

### 功能

- **推理等级控件重做。** 按住时旋钮跟着指针走，松手缓落到档位——既不是不理你的滑条，也不是点一下就飞过去。档位标签和被选档位出自同一份列表，读到哪一档就落在哪一档，标签正好压在旋钮能停的位置下面。能量层、扫光、星尘在每个非最低档都在动；即使应用开了「减少动态效果」，这个控件也保留自己的动效——一个没有任何反馈的死滑条，比它想规避的那点运动更糟。
- **删对话是一个按钮。** 历史页每行有垃圾桶（悬停变红），侧栏每行悬停时出现一个，右键菜单仍然保留。删除后仍保留几秒的撤销。
- **历史时间不再说谎。** 只是打开一条旧对话，不会把它标成「刚刚」；时间只在对话本身发生变化时才走。
- **两套主题重画。** 极光青是纯黑加一个冷青主色，按两色主题该有的方式构建：主色进入边框、色块和选中行，而不是只挂在文字和按钮上。茶花白改成柔奶白——暖奶油底、暖描边、暖白卡片，浅色主题不再像一张空文档。

### 底下

- 行为门禁覆盖 304 条 JavaScript 测试、18 条 Python 测试、九套主题 279 对颜色的对比度检查、工具暴露检查和四个浏览器探针。

## 1.5.0

这一版讲的是「活到底该在哪台机器上干」：模型可以待在任何地方，工具回到文件所在的那台机器，终端也终于是个真终端。

### 终端
- 终端页外观不变，新增 COMMAND / TERMINAL 两个标签。TERMINAL 是经 node-pty 的 ConPTY 预编译跑起来的真 PTY，147×33；启动器是探测出来的，不是写死的：Hymnix Agent、PowerShell、Claude Code、Codex、Gemini、Ollama、Git Bash，各自标注可用与否。
- Hymnix Agent 是本应用内核的 CLI 形态。它自己不带工具、不带 provider 逻辑，全部通过一个每次启动换令牌的回环桥交给主进程，所以模型是本地、云端还是别人共享的，它都不需要知道。危险工具在终端里问 y/N。
- 内置 node.exe：PTY 子进程没法把 Electron 当 node 用（ConPTY 会忽略那个环境变量，进程零输出），要求用户先装 Node 是个坑，所以直接随包带。

### 工具
- 22 个文件、补丁、仓库、命令、终端、抓网页工具从 Python 网关搬进主进程。网关关着照常能用——那本来就是常态，网关只为共享而生。
- 搬的是功能，也是边界：路径先取 realpath 再判包含（快捷方式带不出工作区）、web.fetch 拒绝私网含 IPv4 映射地址并把校验过的 IP 钉在连接上、超时命令连进程树一起杀、控制台字节按代码页解码。

### 共享
- 模型在宿主，手在调用方。/api/tools 与 /api/files 只接受裸本机连接，访客无法让宿主去读宿主自己的磁盘。
- 共享会话立刻切到 Orbit 且切不回去；断开后还原原来的选择。
- POST /v1/messages 支持 Anthropic Messages，Claude Code 或 Anthropic SDK 可以直接用本机共享的模型，推理内容以 thinking 块转发。该端点错误 key 计入封禁、遵守每日配额、畸形请求回 400 而不是 500。

### 修复
- 一处自引用的 CSS 自定义属性让终端内该变量失效，选中标签的文字因此看不见。
- 退出时关闭 PTY 会话与 agent 桥；原子写失败不再留下目标文件的完整副本。

### 验证
- 143 项 JS 测试 + 14 项 Python 测试、typecheck、设计令牌、9 套主题 279/279 对比度，生产构建不含 dev 钩子。
## [1.4.3] - 2026-11-27

模型终于能用上那些已经 advertise 给它的工具，文件工具也不再毁文件。

### 新增

- **二十一个模型工具**，全部在真实运行的应用里验证过：`job.start/list/output/kill`、`schedule.list/create/update/remove`、`web.search`、`ask_user_question`、`present`、`read_image`、`session_search`、`list_session`、`worktree.list/create/remove`、`lsp`、`run_code`、`agent.wait`、`agent.interrupt`。
- **真正的图片输入**：贴进去的截图不再退化成一个文件名，图片按各家方言的形状送给模型（OpenAI `image_url`、Anthropic image block、Ollama `images`），`read_image` 也能从磁盘取图。
- **真正的语言服务器**：`lsp` 驱动 `typescript-language-server` 做定义、引用与结构，解析 import 与类型。服务器随包发布在 `resources/lsp-server`。
- **能调用工具的程序**：`run_code` 在独立进程里跑 Node 程序，唯一出口是回到审批队列的 `tools.call` 桥。
- **并发代理**：`agent.send` 立即返回，`agent.wait` 用共享 deadline 收集，`agent.interrupt` 真的中断请求。

### 修复

- **编辑大文件会毁掉它**：`fs.edit` / `patch.apply` 只读前 256 KB 再整份写回，且文本模式把每个 LF 变成 CRLF——380,000 字节的文件变回 270,882 字节。现在整份读、按字节写，返回体给出 before/after。
- **文件工具被限制在安装目录**：打包后网关的根是 `resources/`，`fs.*`、`shell.run`、`term.*` 只能碰应用自身。桌面端现在会把用户选的工作区告诉网关。
- **已经 advertise 的工具被永久拒绝**：`patch.apply`、`web.fetch`、`term.read`、`term.list` 未分类，默认策略一律拒绝；插件工具更是对策略不可见。
- **`lsp` 传目录会崩主进程**（未捕获 `EISDIR`），现在拒绝一切非普通文件。
- **审批显示得比执行的少**：`run_code` 只显示 20,000 字符里的 600，`job.start` 只显示 4,000 里的 600，网关把参数裁到 512 字符还不作声。
- **「本次会话允许」不批当前这条**，55 秒后它自己过期。
- **子代理树会被一个名字打崩**：叫 `__proto__` 的代理带子节点就会让面板崩溃。
- 中文 Windows 上 `shell.run` 与终端的中文输出按 UTF-8 解码，全是乱码。

### 安全

- 联网检索的响应体按 2 MB 预算读取；携带内容的工具参数上限从 8 KB 提到 1 MB，不再把合法写入当成「太大」。
- 开发钩子已从发布构建里彻底编译掉，并有冒烟测试断言它不存在。

### 已验证

- `pnpm check`：138/138 测试、typecheck、设计令牌、279/279 对比度、生产构建。
- `pnpm smoke:prod`：发布包能启动、不含开发钩子、界面正常渲染——同一项检查对开发构建会失败。

## 已并入 1.4.3 · 可继续的代理与面板可访问性（2026-11-27）

### 新增

- **子代理详情是可继续的子会话**：记录视图底部有输入框，发送会把这一轮追加到该代理的历史里，走的是与模型相同的补全通道；委派出去的代理可以从面板继续对话。
- **键盘排序**：每个分区把手是可聚焦按钮，除拖拽外还支持 ↑ / ↓ 移动分区。
- **面板按对话框处理**：打开时焦点进入面板，Tab 在面板内循环，Esc 关闭并把焦点还给头部开关。

### 已验证

- 方向键能换位（顺序持久化）；Tab 不跑出面板；Esc 把焦点还给开关；详情视图里出现「给 lead 发消息」的输入框。

## 已并入 1.4.3 · 分区排序、行详情、树与任务（2026-11-27）

补齐会话面板剩下的四项。

### 新增

- **分区拖拽排序** —— 每个标题带拖拽把手，顺序存在 `hymnix.panel.order.v1`，重开应用保持你排的版面。
- **行悬停详情** —— 悬停时显示更新时间与最近错误，不打开任何东西也能看到事实。
- **子智能体树与详情** —— 代理支持可选 `parent`，子级按缩进嵌套并有展开箭头；点名字在面板内打开它的对话记录，带路径面包屑（`lead/reviewer`）与返回链接。
- **任务分区** —— 面板里最多显示四个任务的状态与耗时，与环境、子智能体并列。

### 修复

- 树行里的消息数显示成 `[object Object]`：把数组而不是长度转成了字符串。
- 任务耗时用毫秒计算却按秒格式化（两秒的任务显示成 17 分钟）。
- 详情页返回链接写成了“会话面板”，应为“返回”。

## 已并入 1.4.3 · 会话面板（2026-11-27）

### 变更

- **子智能体从「上下文」移出。** 会话面板是聊天视图右侧的浮层面板，由会话头部的按钮开关，不是设置标签。会话菜单旁有「会话面板」开关，右侧浮层里先是「环境」（工作目录、模型、模式），再是「子智能体」。按 Esc 或点击面板外关闭；开关按钮本身不算“外面”。
- 「上下文」标签恢复为系统提示词与会话信息。

### 已知差距（如实）

- 还没有分区拖拽排序、行悬停详情、嵌套子代理树，面板里也还没放「任务」分区。

## 已并入 1.4.3 · 子智能体并入会话面板（2026-11-27）

### 变更

- **子智能体改成会话面板里的分区，不再单独占一页。** 删掉了自建的「代理」页：现在它位于「上下文」标签顶部，标题为「子智能体」，头部显示运行中数量，运行中的行排在前面、其余按最近活动排序，超过 5 行折叠；每行有状态点、活动状态（正在运行 / 未运行 / 失败）与消息数。
- **「代码」页删除。** 导航属于模型的能力而不是一个页面，所以 `code.outline` / `code.definition` / `code.references` 只保留给模型。

### 修复

- 状态点原先是个没有盒模型的 `<i>`，宽高被忽略，失败的代理渲染成一大块；现在改用 `data-state`，不再借用全局 `error` 类。

## 已并入 1.4.3 · 补丁与面板（2026-11-27）

### 新增

- **`patch.apply`** —— 跨文件的多个精确替换作为一次事务：写入前先校验每一条，找不到文件或匹配不唯一时整批不生效。走审批。
- **代理页** —— 列出命名代理、轮次数、最近错误与关闭按钮；状态持久化，委派关系重启后仍在。
- **代码页** —— 符号输入配「查找定义 / 查找引用」，文件路径配「列出结构」；结果显示文件:行号与对应源码行，并标出扫描的工作区根。

### 已验证

- `patch.apply`：两个文件原子修改；第二条无法匹配时，第一个文件保持原样。
- 代码页：真实界面里 `streamTurn` 定位到 `src/renderer/main.tsx:931`；代理页渲染出持久化的 reviewer 与其两条消息。

## 已并入 1.4.3 · 命名代理与符号导航（2026-11-27）

又补了两块：多个各有历史的代理，以及不依赖语言服务器的代码导航。

### 新增

- **`agent.spawn` / `agent.send` / `agent.list` / `agent.close`** —— 命名代理各自保留对话历史（最多 6 个、每个 40 条），随应用持久化。回复失败时保留用户那一轮并记录错误，下一轮仍有上下文。传输复用 `subagent.run` 的非流式通道，现在可以传整段历史。
- **`code.outline` / `code.definition` / `code.references`** —— 对 Python、TypeScript、JavaScript 做符号扫描：文件里声明了什么、某个名字在树里哪里定义、哪些行提到它。工作区外的路径会被拒绝；返回扫描根，模型据此拼正确路径。这是扫描而非语言服务器：没有类型信息，也不解析 import。

### 已验证

- 导航：`streamTurn` 定位到 `src/renderer/main.tsx:927`；`consumeRound` 有 8 处引用；`code-nav.ts` 的 outline 返回了带行号的声明。
- 代理：带完整历史的补全对本地 Ollama 返回 `代理在线`；3 项单测覆盖命名唯一、上限、失败保留与关闭。

## 已并入 1.4.3 · 持久终端（2026-11-27）

一个能跨工具调用存活的 shell，多步命令序列不再丢状态。

### 新增

- **`term.start` / `term.write` / `term.read` / `term.stop` / `term.list`** —— 持久会话（Windows 用 cmd，其他平台用 sh），输出有上界。读取只返回上次之后的新输出；停止会结束整棵进程树并交回剩余输出。最多同时四个会话。
- 会改动机器或执行命令的调用走审批；读取与会话列表是只读。

### 已验证

- 真实网关：启动 → 审批 → 写入 `echo term-approved` → 读取 → 停止；标记出现在输出里（`SAW True`），停止后会话列表为空。

## 已并入 1.4.3 · 子代理、目标与技能（2026-11-27）

能力切片的其余部分，都只在本机：委派、持久目标、按需加载的领域知识。

### 新增

- **`subagent.run`** —— 把一个自包含任务交给全新上下文。子代理没有工具，只推理并返回文本，父级把它当作工具结果。走新的非流式补全通道，上限 180 秒。
- **`goal.write` / `goal.read`** —— 给对话一个持久目标与轮次预算（1–20）。一轮结束后若目标仍在进行，壳子会自己发下一轮的续跑提示；是否完成由模型决定（`status: complete`）。
- **`skill.list` / `skill.load`** —— 主进程扫描 `skills/<id>/SKILL.md`（先用户数据，再应用目录），只有任务点名时才加载，领域知识不必塞进每一次提示。

### 已验证

- 技能：磁盘上的目录被发现（`Demo Skill`），并通过真实 IPC 读回内容。
- 子代理：`gateway.complete` 对本地 Ollama 返回 `收到`。
- 目标：4 项单测覆盖创建、校验、消耗轮次与停止条件。

## 已并入 1.4.3 · 代理侧工具（2026-11-27）

第一个能力切片：模型现在能改动这台机器，而不只是读。

### 新增

- **`shell.run`** —— 在工作区内执行一条命令，带超时、输出上限、退出码，超时会结束整棵进程树。危险工具：网关先审批，只读策略直接拒绝。
- **`fs.edit`** —— 精确替换文件里的某个字符串（`all` 为全部），小改动不再整文件重写，同样走审批。
- 两者都加入工具循环的广告列表，代码模式的回合能真正动手。

### 已验证

- 真实网关：`shell.run {"command":"echo agent-ok"}` → 审批 → `exit_code 0, stdout "agent-ok"`；`fs.edit` 把 `before value` 改成 `after value`。

## [1.4.2] - 2026-11-27

修掉 1.4.1 引入的回归，以及第五轮复审发现的两处边界问题。

### 修复

- **用 `data`/`text` 发起的 `fs.write` 批准后仍然失败。** 1.4.1 在审批摘要生成之后才归一别名，回调比对的摘要网关从未存过。现在两层都在算摘要之前归一；真实审批 `{"path","data"}` 能执行并返回结果。
- **转发头信任标志被持久化。** 隧道运行中崩溃会让磁盘上的值停在 `True`，下次启动即使没有隧道也会信任 `CF-Connecting-IP`。现在它是纯运行时状态：`_save_cfg` 不写它，启动时强制置 False。

### 安全

- **单个非法 `Content-Length`**（非数字）此前会被当成 0 读取，连接也不关闭。现在返回 `400 invalid_content_length` 并关闭连接；`_read_body` 不再静默回退到 0。

### 清理

- 删除 `i18n.ts` 里残留的 `translateText` / `ATTRS` / `observer` 死代码。
- HANDOFF 不再声称工具循环只读、任务只在内存。

## [1.4.1] - 2026-11-27

第四轮复审的修复：1.4.0 已发布的代码里的四个缺陷，以及两处请求边界漏洞。

### 修复

- **「总是允许」会把自己撤销掉。** 确认按钮执行的是切换，已自动放行的工具再点一次会从白名单移除，同时批准当前请求。现在增删分离：已允许的工具显示**撤销总是允许**，点击只撤销，不决策任何请求。
- **审批行在作答期间从未禁用。** `answering` 状态只声明没赋值，连点会对同一请求决策两次；现在决策前后会设置与清除。
- **插件 handler 可能执行两次副作用。** 若 handler 在产生副作用后抛 `TypeError`/`ValueError`，包装器会用无参方式重跑。现在只按函数签名决定调用方式，内部异常直接抛出。
- **`automation.update()` 先改后校验。** 被拒的规则会让任务对象处于半修改状态；现在先校验到局部变量，全部通过后再赋值。

### 安全

- **重复 `Content-Length`** 直接 `400 conflicting_content_length` 并关闭连接（原始 socket 实测只回 1 个响应）。
- **GET / HEAD / DELETE 带 body** 直接 `400 body_not_allowed`；此前未读字节可能被当成 keep-alive 上的下一条请求。
- **`_save_cfg()` 根本不存在。** 隧道代码在 `try/except: pass` 里调用它，转发头开关从未落盘；现在原子写入配置。
- **隧道信任不再提前开启。** 只有 cloudflared 成功启动后才置位，启动失败保持关闭。
- **`fs.write` 只暴露一个契约。** `data`/`text` 在校验前归一成 `content`，schema 要求 `path` + `content`，模型不会再看到自相矛盾的声明。

## [1.4.0] - 2026-11-26

补上桌面端缺的六件事，把接口层扩展到四套方言，并关闭三轮安全复核发现的全部问题。

### 新增

- **自动化任务。** 新增定时提示页：一次、每隔 N 分钟、每天、每周。到点自动新开一个对话并发送提示词；错过的任务只补最近一次，不会成串重放（采用「规则 + 下次触发时刻」的模型）。
- **计划标签页。** 对话的第四个视图。Orbit 通过 `todo_write` 工具调用发布步骤，界面显示实时状态、每步耗时，以及每一步背后的证据（调用过哪些工具、审批等了多久、计划被重写过几次）。任何一步也可以手动标记完成或跳过，标签徽标显示 `完成/总数`。
- **审批收件箱。** 标题栏徽标（Ctrl+Shift+A）打开右侧抽屉：按危险等级排序，可展开脱敏参数，支持批量允许/拒绝，以及对某个工具「总是允许」（持久化）或「本次会话允许」。处理过的记录会归档；窗口在后台时新到的审批会发系统通知。
- **后台任务。** 长命令、模型下载、网关重启统一进「任务」页：实时输出、耗时、退出码，取消会清掉整棵进程树。
- **可改快捷键。** Ctrl+/ 打开全部全局命令的参考表；设置 → 快捷键可就地录制新组合，重复的组合会指出已被哪条命令占用（含固定键），并且只保存改动。
- **四套模型接口。** Ollama 原生 `/api/chat`（逐帧流式、结构化 `tool_calls`、无需 Key）、OpenAI 兼容 `/v1/chat/completions`、Anthropic `/v1/messages`（`tool_use`/`tool_result` 块）、OpenClaw（带 agent 头）。粘贴地址会按形态自动识别，四套都支持工具调用。
- **风险确认。** 开启「完全权限」或对某个工具「总是允许」时，先弹确认框说明影响面，勾选后才生效。
- **监控并入共享。** 服务详情、已连接客户端、最近活动移到「共享」页；导航从 9 项减为 8 项。

### 变更

- **网关变成可选项。** 健康检查、模型列表、加载/卸载/删除、启动 Ollama、本地聊天全部直连 Ollama，停掉网关不再影响应用。
- **「总是允许」改为对当前请求的一次回答。** 它同时批准待审调用并记住偏好，与审批卡一致；处理期间该行按钮禁用。
- **语言切换可逆。** 删除了改写 DOM 的翻译器，所有文案都走 `t()`。
- **文档如实描述签名状态。** README 与 `docs/SIGNING.md` 明确写明当前构建未签名。

### 修复

- **1.4.0 的构建起不来自己的网关。** 就绪闸门只认 1.3.x，任何 1.4.0 安装都会报无效的就绪记录。已修并加回归测试。
- **桌面端审批从未真正生效。** 发出的判定词与网关期望不一致，返回体也按另一种形状解析；`fs.write` 还缺 `import tempfile`，批准后的写入必抛异常。整条链路现在能跑通并带回工具结果。
- **网关的自动放行分支写成 `if True:`**，所有工具不问就执行，审批队列成了死代码。
- **本地模型被误发 `reasoning_effort`**、选中的模型必须先预加载、文本形式的工具调用不被识别。
- **未安装 Ollama 时点「启动」**会让主进程闪退，现已处理错误事件。
- **英文界面把 `CODE_MODE_PROMPT` 这个字面键当系统提示词**发出去，现在是真正的英文提示词。
- **审批等待窗口是 90 秒，网关 TTL 只有 60 秒**；改为 55 秒。
- **快捷键冲突忽略固定键**；批量审批空选择等于全部批准；停止回复没有标记；重启跳过清理。
- **安全（三轮复核）**：插件沙箱可经异常回溯逃逸（沙箱内也已移除 `type`/`object`）；管理端点可被编码路径绕过，现在循环解码并以归一化路径转发；分块请求与带 body 的 OPTIONS 走私，现于入口拒绝并关闭连接；错误响应不读 body 会污染下一条 keep-alive 请求；cloudflared 改为整文件哈希；转发头默认不信任、代理时剥离；MCP 命令只允许已知运行时且拒绝 shell 元字符；预览限制在应用自己的目录；token 不再发往明文远端；`terminal.unsubscribe` 不再杀掉进程。
- **遗留 Tk 控制台**改回监听 `127.0.0.1`。

## [1.3.3] - 2026-11-24

### 新增

- 2.0 重构第一阶段：统一的语义令牌层（`--bg`、`--text`、`--accent-fill`、状态色与终端色），每套预设一个主题文件，并把 Inter 与 JetBrains Mono 作为本地 woff2 随包（不走 CDN）。
- 新增三套主题：**墨绿 · 象牙白**、**蜜绯 · 蜂蜜**、**石墨 · 金**。共计九套预设，每套都声明自己属于亮色还是暗色。
- 主题接入独立的管理器：主题下拉列出全部九套预设，并记住上次的选择。
- 重构工作区外壳：可收起侧边栏、响应式对话检查器和统一的扁平组件样式。
- 全应用统一组件语言：六级按钮、标签与状态胶囊、显示快捷键的悬浮/聚焦提示，以及列表加载时的骨架行。
- 模型选择器改为可搜索的下拉框，并标注哪些模型适合你的显卡。
- 共享页新增密码强度条、本机生成公网链接二维码，以及已连接人员列表（可一键断开某人）。
- 连接朋友的电脑时，失败原因会用日常语言说明（密码错误、主机不可达、版本不一致），并收藏常用主机。管理密钥与云端密钥改存入 Windows 凭据保险箱，不再明文写入 JSON。
- 对话显示生成时与每条回复的 token 速度；可从任意回复分出新的对话分支；连接中断时保留已收到的内容并提供就地重试。
- 支持按钮、拖放和粘贴三种方式添加附件，附件以可移除的标签展示。
- 输入框支持斜杠命令：/model、/clear、/export、/system。
- 代码块支持自动换行，并可保存为文件。
- 模型下载前检查磁盘剩余空间，完成后发出系统通知，侧边栏显示进度环。
- 首次使用时用三步卡片引导：启动模型服务 → 下载模型 → 发出第一条消息。
- 设置新增每个分区的「恢复默认」、「需要重启」标记与常驻重启条，以及自动保存提示。
- 每个版本首次启动显示一次「新版变化」卡片。
- **一套对话内核，三种接口协议**：除了原有的 OpenAI 兼容接口，现在还能直接接入 **Anthropic（Claude Code 那套 Messages 协议）** 和 **OpenClaw 网关**。协议在「共享与连接 → 模型接口」里用一排按钮切换，切换时会带出各自的默认地址与模型名。
- Anthropic 适配：请求发到 `POST /v1/messages`，带 `anthropic-version: 2023-06-01` 与 `x-api-key`；系统提示自动提到顶层字段，连续同角色消息合并，思考块（`thinking_delta`）映射成界面上已有的推理区，支持自定义 `max_tokens`。
- OpenClaw 适配：默认地址 `http://127.0.0.1:18789`，模型字段按网关约定写成 `openclaw/<agent>`，并附带 `x-openclaw-agent-id`；可以单独填 agent 名，不填时按 `openclaw/default` 走。端点没开启时会直接提示去 `gateway.http.endpoints.chatCompletions.enabled` 打开。
- 三种协议共用一套流式事件：文本、推理、错误都在主进程里归一，界面与对话管线不需要知道上游说哪种方言。
- 「拉取模型」会按协议去读对方的模型列表，结果以可点的标签展示；「测试」会先列模型，列不出来时退化成一次一 token 的探测，并显示往返耗时。
- 对话页改为参照 Claude 的版式：会话与输入框统一成居中的 760px 阅读栏，新会话时标题、输入框、示例提示自上而下居中排列，右侧检查器默认收起（点「对话设置」再展开）。
- 输入框内新增「对话 / 代码」模式切换：代码模式会给模型注入一段编程代理的提示（先给路径与最小改动、破坏性操作先确认），其余功能（附件、斜杠命令、停止、速度显示）两种模式完全一致。

- 对话会自动保存到可搜索历史，支持置顶、删除和撤销；消息支持复制、编辑重发、重新生成和删除轮次。
- 对话及管理页面会明确显示服务状态和配置步骤，并提供专门的模型、共享与监控视图。
- 新增桌面插件中心，连接服务端隔离式插件管理器；新安装插件默认保持停用，需先审查权限。
- 撤销插件权限时会立即卸载并停用插件。
- 修复文件与日志页面导航，并让原生窗口背景跟随所选外观模式。

### 变更

- 侧边栏重做：新建对话、工作区、页面导航在上，最近会话在下方并占满剩余高度；整栏只有一条滚动，标题与会话行不再互相压字。
- 用户消息改为右对齐气泡，助手回复改为左对齐正文，不再有左右两个大头像。
- 外观设置去掉「浅色 / 深色 / 自动」开关与鼠标悬停的整页预览：点主题卡片即切换到该主题，卡片缩略图用各主题的真实配色，每行只选中一张。
- 输入框移除模型与推理强度下拉，这两项由右侧面板统一提供。
- 侧边栏折叠后只保留居中图标，不再出现竖排文字或被裁掉的标签。
- 移除标题栏、侧边栏、聊天头部与设置页的搜索框，以及命令面板。
- 空状态标识去掉自加的圆形底板与两道轨道环，恢复原始星标。
- 界面字体改用 Windows 原生文字字体，整体字号上调约 1px，长文本更易辨认。
- 侧边栏的会话列表改为 Claude、ChatGPT 的做法：整栏一个滚动区、单行标题，不再是一个会裁切条目的内嵌滚动框；工作区选择变成安静的一行，底部区域固定在侧栏底部。
- 文字缩放在 150% 以内保持可读，长标签会换行而不是被裁切；触摸屏上的点击区域放大到 44px。
- 对话完成只向屏幕阅读器播报一次，而不是每个 token 播报一次；全局遵循「减少动效」与「强制颜色」设置。
- 原有六套预设通过兼容层保留 1.3.2 的色值，本次升级不会改变任何现有配色。
- 主导航只留真正在用的页面：对话、模型、共享与连接、插件、更新日志、赞助，以及开发者的监控与终端；文件、工具、审批三页整页删除。
- 终端、监控不再折叠在「开发者」分组里，始终展开。
- 帮助菜单取消：更新日志与赞助直接放进主导航，快捷键留在设置里。
- 每个页面都有「返回」按钮（Alt+← 同效），回到上一页而不是无路可退。
- 文字大小改为真正缩放全部字号（100% → 130% 时标签从 12px 变 15.6px），上限 150%，不再只撑开行距。
- 启动与运行只保留三项：参与客户端测试、开机时运行、以全屏模式启动。
- 缓存目录与数据目录直接显示真实路径并提供「打开文件夹」；「预览时使用的方式」改为「文件预览」并说明打开方式。

### 修复

- 状态胶囊不再裁掉文字、旁边也不再有细缝：窗口窄于 1360px 时，标题栏与连接栏改为换行，而不是把胶囊切掉。
- 终端底部的命令提示不再被窗口底边裁切。
- 开关的关闭态恢复可见（加深轨道底色）。
- 修复主题迁移时残留的多余右花括号——它会让样式表构建失败。
- 两行主题卡片同时打勾的问题：全应用只有一个主题处于选中态，选亮色会自动取消暗色勾选，反之亦然。

### 工程

- 令牌契约纳入检查：组件 CSS 里出现任何硬编码颜色都会让构建失败；对比度检查覆盖九套主题各 21 组配色，全部达到 WCAG AA。
- 新增组件陈列页（设置 → 组件陈列），把每个组件在每种状态下的样式集中展示；Playwright 视觉基线为每套主题的每个页面各截一张（共 99 张），便于对比改动。

## [1.3.2] - 2026-11-20

### 新增

- 两套配色主题：**深海蓝 · 柔奶白**（#122E8A / #F5EFEA）接替「日光」作为亮色主题；**萤草绿 · 纯黑**（#00FE92 / #000000）作为高对比暗色主题。共六套预设，保存的主题不存在时自动回退到默认主题。
- 聊天停留在底部时自动跟随流式回复，向上翻看时保留阅读位置，并提供「回到最新回复」按钮；右侧轮次短横可跳到对应轮次，当前轮次加粗高亮。
- 本机 Ollama 模型下载显示实时进度与速度，支持暂停、继续和取消。继续时复用 Ollama 保留的下载数据；取消后重新拉取会以新的请求开始。
- 扩充 Ollama 模型目录：按发布方、许可证、下载大小和估算显存筛选，并可按名称或发布方搜索。
- 实验性：内置终端可接收本机脚本通过回环地址与轮换令牌推送的回复文本。应用只在终端里展示这段文本，不会把它转给模型，也不会读取或控制产生它的第三方客户端。

### 变更

- 退出 Windows 桌面应用时，应用启动的后端网关和其他进程一并停止，退出后不残留后台进程。
- Windows 覆盖安装前自动关闭旧版及其残留网关，不影响你自行启动的 Ollama。
- 支持从应用内启动 Ollama；之后单独启动的 Ollama 会被自动连接，不必重启应用。

## [1.2.1] - 2026-11-15

### 修复

- **客户端收到的回复是乱码**：没有携带 `charset` 的响应（尤其是 `text/event-stream`）此前会被按 ISO-8859-1 解码。现在客户端对 JSON 与流式回复一律强制 UTF-8；服务端所有 `subprocess` 调用统一以 UTF-8 加 `errors="replace"` 解码输出。
- **侧栏点开的是别的页面**：导航列表漏了「模型」一项，导致它之后的每个页面整体错位一格。现在导航按页面 ID（page key）取页，不再依赖顺序，标签与页面不会对不上。
- **窗口与任务栏图标丢失**：图标查找现在会回退到 `assets/icon.ico`，源码运行和打包产物都能取到。
- **终端字号过大**：去掉了重复的字体缩放系数——它在高 DPI 屏幕上把每个尺寸又放大了一次；同时恢复 1.2.0 的紧凑控制台字号与工具条布局。
- **聊天记录被截断**：历史记录改为全量流式读取，保持时间正序，并支持搜索与 JSON / Markdown 导出。
- **工具与回复轨迹丢失**：终端轨迹持久化保存，并在重启后自动去重。
- **切换更新通道时的竞态**：为某个通道发起的下载，在通道改变后不会再被应用；每个安装包安装前都会校验。
- **数据目录被拆散**：服务端数据统一由单一数据根解析，不再在安装包目录与用户目录之间漂移。

### 新增

- 终端主题（neon / matrix / amber），支持 ANSI SGR 渲染与按级别过滤日志。
- 感知 ARM64 的构建矩阵，带每架构门禁，并支持自动获取 `cloudflared`。
- 审批门控的工具执行，带授权校验、可信插件安装与插件来源标记。
- 用量与更新视图新增请求指标、批量回滚与带重试的下载。
- 九个重新设计的页面完成五语言全覆盖。

### 变更

- 打包产物按版本与架构命名：`hymnix-client-1.2.1-x64.exe`、`hymnix-server-1.2.1-x64.exe`。

## [1.2.0] - 2026-11-06

### 新增

- OCR 集成，可检测本地引擎是否可用；新增文件树浏览、仓库搜索，以及基于 hunk 的差异预览、应用与回滚。
- 插件内核：清单（manifest）、权限白名单、包校验、生命周期控制与受限执行。
- 内置工具：参数 schema 校验、更安全的文件系统边界，以及 MCP stdio / HTTP 传输。
- 多会话历史、上下文压缩、对话搜索，以及删除前自动备份。
- 面向敏感命令、工具与插件操作的审批流程。
- 用量视图：token、延迟、硬件信号与预估成本，并支持云端用量对账。
- Git 代理配置、更新通道与发版准备流程。
- 改进的聊天卡片、终端控制台与长列表渲染。

### 变更

- 桌面工作流扩展：新增文件、差异、OCR、工具、审批、用量与会话历史等独立页面。
- 上游错误统一归一化，可选云端集成在离线时行为更清晰。
- 强化工具与仓库的访问边界、网络检查与插件包处理。
- 全部页面、对话框与状态行实现完整英文覆盖；所有截图与文档以英文为主，并提供中文镜像。

### 修复

- 压缩长上下文时保留系统指令。
- 拦截不安全或未声明的工具参数，并在受保护的工具请求中阻断私有网络 / 环回地址。
- 删除前先备份数据，提升会话清理的安全性。

## [1.1.0] - 2026-11-05

### 新增

- **终端控制台**：一块深色仪表盘风格的终端页——实时时钟、信号波形、LINK / TUN / PROC 状态灯、按颜色分级的日志流、遥测条，以及可用的命令行（历史记录、Tab 补全、危险操作二次确认）。
- **19 个终端命令**：`help`、`status`、`version`、`models`、`model <name>`、`sharemodel <name>`、`config get|set`、`path`、`tunnel on|off|restart|status`、`quota <n>`、`billing on|off`、`lang <code>`、`service start|stop|restart`、`hardware`、`export [file]`、`history`、`logtail`、`clear`、`ps`。完整参考见 `docs/terminal-commands.md`，应用内亦可 `help`。
- **终端页内的隧道详情**：状态、公网地址、复制 / 打开按钮、手机扫码二维码、隧道引擎切换、自定义 ngrok 域名与最新隧道日志，可折叠。
- **一键更新**：检查新版本、展示更新说明、带进度条下载、校验 SHA-256，并重启进入新版本，且不会覆盖正在运行的可执行文件。
- **五语言界面**：简体中文、English、Français、Русский、Español，欢迎页提供语言宫格，终端内也可用语言命令切换。
- **DPI 自适应窗口**：窗口跟随显示器缩放，始终位于可用桌面区域内，125% / 150% / 200% 下文字清晰。

### 变更

- 扁平化视觉体系：统一圆角与 1 px 描边，默认控件不再有凸起感。
- 页面切换：280 ms ease-out 平滑过渡；页面首帧跳过动画，进入时不跳动。
- Windows 上小字号统一使用同一套 UI 字体。
- 侧栏：品牌图标、分组标题，以及带状态点的三行状态块。
- 冷启动更快（约 2.0 s → 0.7 s）。

### 修复

- 插件页与赞助页首帧不再重排。
- 终端输出留在自己的标签页内，不再溢出窗口。
- 窗口不再默认最大化打开；欢迎页在任何语言下按钮都可见。
- 更新检查会自动选择服务端构建。

## [1.0.0] - 2026-11-05

### 新增

- 本地 AI 网关，提供 OpenAI 兼容 API（`/v1/chat/completions`）
- Ollama 透传端点（`/api/chat`、`/api/tags`）
- 按需启动的 Cloudflare Tunnel 与 ngrok 支持
- 桌面服务端控制台：终端轨迹与请求监控
- 模型空闲 60 秒后自动卸载（可配置），释放显存
- 客户端兼容模式：`auto`、`openai`、`text_tools`、`plain`、`json_only`
- 支持 OpenAI 风格的客户端工具调用
- 桌面客户端：可配置端点、API Key 与模型
- 客户端与服务端控制台均支持语言切换
- 数据保存在 `%LOCALAPPDATA%\Hymnix`（适配 Microsoft Store）
- 改为按需下载 `cloudflared.exe`，不再随包分发二进制
- MSIX 清单、商店素材与隐私政策

### 安全

- 首次运行时随机生成 API Key 与管理 Key
- 管理端点使用独立密钥保护
- 401 / 429 / 5xx 响应使用结构化错误码

[未发布版本]: https://github.com/CarrisFlynn/hymnix-ai-server/compare/v1.2.1...HEAD
[1.2.1]: https://github.com/CarrisFlynn/hymnix-ai-server/releases/tag/v1.2.1
[1.2.0]: https://github.com/CarrisFlynn/hymnix-ai-server/releases/tag/v1.2.0
[1.1.0]: https://github.com/CarrisFlynn/hymnix-ai-server/releases/tag/v1.1.0
[1.0.0]: https://github.com/CarrisFlynn/hymnix-ai-server/releases/tag/v1.0.0
