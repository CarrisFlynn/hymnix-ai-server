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
