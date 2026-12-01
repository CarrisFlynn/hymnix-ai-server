# 对标 DSH 的自主改进循环 · 常驻读本

> 每轮都是新上下文。前 48 轮（夜间循环，2026-11-29）记在 `docs/AUTONOMOUS-NIGHT.md`，
> 那份文件里的 P0–P3 清单和红线仍然有效；本文件只记「对标 DSH 源码、补一处真实差距」的轮次，
> 以免和旧日志混在一起。

## 一、红线（与夜间循环一致，任何一条都不碰）

1. **不上传**：不 `git push`、不打 tag、不建 release、不打包安装程序、不动远端；只本地 `git commit`。
2. **不碰美化/外观**：主题、配色、间距、圆角、阴影、动效、字体、终端页视觉、`docs` 里的 A1–A8 一律不动；发现外观问题只记录。
3. **不删测试、不放宽断言**；不用占位符、假数据、注释掉的代码交差。
4. **不改用户数据存储格式**（除非同批写迁移）。
5. 门禁必须绿才提交：`pnpm check` EXIT=0（typecheck + JS 测试 + 设计令牌 + 工具下发 + 快速探针 + 生产构建 + 页面冒烟 + Python 测试）。

## 二、每轮标准动作

1. 读本文件 → 读 `docs/AUTONOMOUS-NIGHT.md` 的清单与轮次日志 → `git log -10`，确认不重复。
2. 在 DSH 源码里找一处**我们缺失或做得更差**的真实能力（参考实现只读：`E:\DEEP\resources\app.asar\dsh`）。
3. 选**价值最高、改动面最小、一轮内能做完并验证**的那一个；宁可小，不可半成品。
4. 行为验证优先：探针写到 `desktop/scripts/audit/*-probe.mjs`，并注册进 `run-all.mjs`（快的进 `FAST`）。
5. `pnpm typecheck` + 受影响测试 → 收尾 `pnpm check`；红了且本轮修不好就 `git checkout -- .` 回滚并记录原因。
6. 在本文件《轮次日志》追加一行，再本地提交。

## 三、轮次日志

| 轮次 | 时间 | 提交 | 更新了什么 | 为什么（DSH 的哪处行为） | 改了哪些文件 | 怎么验证的 | 未完成 |
|---|---|---|---|---|---|---|---|
| 1（DSH 首轮） | 2026-12-01 11:14 | `1e62285` | `shell.run` 的超长输出不再「只回前 64 KB、其余丢掉」：现在回**最后** 64 KB（每流），带真实 `stdout_bytes`/`stderr_bytes`，并把完整输出写到 `<userData>/tool-output/`（每流上限 4 MB，超出时日志里写明丢了多少字节）；答案带 `log_path`，写不进去时带 `log_unavailable`。`fs.read` 可以打开这些日志（工作区外只放开这一个目录，其余路径仍是 `out_of_scope`），旧日志保留最新 40 个 | 两处真实差距：① `dsh/node_modules/@deepseek-ai/dsh-tool-pwsh/README.md` 写明渲染的是 `stdout`/`stderr` 的**尾巴**，并附 `[output truncated; full output: <path-or-(unavailable)>]`；② 完整文本由 `@deepseek-ai/dsh-spill` + `dsh-spill-local` + `dsh-spill-policy` 保管，返回 locator、精确字节数与取回提示（各自的 README 在 `dsh/node_modules/@deepseek-ai/` 下）。我们原来的 `desktop/src/main/agent-shell.ts` 是 `stdout.slice(0, OUTPUT_LIMIT)`——失败构建的原因行在末尾，永远进不了上下文，被截掉的部分也没有落盘 | `desktop/src/main/agent-shell.ts`（尾巴/字节数/落盘）、`desktop/src/main/agent-tools.ts`（`configureToolOutputDir`、`writeToolLog`、`pruneToolLogs`、`safeReadPath`、`displayPath`）、`desktop/src/main/main.ts`（2 行：日志目录指到 `userData/tool-output`；用 `[IO.File]::WriteAllText` 保住原文件 CRLF，diff 只有 2 行）、`desktop/tests/shell-output.test.mjs`（新，7 项）、`desktop/scripts/audit/shell-spill-probe.mjs`（新探针）、`desktop/scripts/audit/run-all.mjs`（进 ASSERTING + FAST）、`desktop/package.json`（测试清单）、`docs/AUTONOMOUS-DSH.md`（本文件） | `node --test tests/shell-output.test.mjs` → 7 pass / 0 fail；`node scripts/audit/shell-spill-probe.mjs` → `SHELLSPILL {"ok":true,"problems":[],"tailKept":true,"stdoutBytes":278914,"answerChars":65536,...}`；反向对照：把 `tail()` 换回 `slice(0, OUTPUT_LIMIT)` 并关掉落盘，探针 exit 1、6 个 problems（tail kept / head dropped / log path / log keeps / log names / fs.read opens），还原后 exit 0；`node scripts/audit/run-all.mjs --group fast` → 6/6；`pnpm typecheck` → 0；`pnpm check` → `CHECK_EXIT=0`（含 10 页渲染冒烟与 22 个 Python 测试） | ① 清理按「数量 40」，DSH 是「30 天 + 启动时一次清扫」（`dsh-spill-local` 的 startup cleanup），也没按会话分目录（DSH 是 `session-<hash>`），因为 `shell.run` 不知道会话 id；② `fs.read` 只读前 200 KB（`READ_LIMIT`），日志超过 200 KB 时只能看头部，中间段读不到（要改 `start` 跳读）；③ `test.run`、`web.fetch` 仍是头截断、没接同一套落盘；④ 探针走 `callLocalTool`（模型用的同一条路），没在真机 Electron 里跑一次长命令；⑤ 记录提交比代码提交晚一条（代码哈希 `1e62285`） |
| 2（DSH 第二轮） | 2026-12-01 11:27 | 见本条提交（单提交规则：记录与代码同一次提交，哈希看 `git log --oneline -1`） | `fs.read` 的区间读取不再只在文件前 200 KB 里切片：大于 200 KB 的文件用 `readLineWindow()` 按行流式定位，`start`/`lines` 能读到第 5 万行；每次窗口自带 200 KB 字符预算，单行超预算时截断并标 `clipped`，读到文件尾才报真实 `totalLines`（窗口中途填满时为 `null`，不假装知道），返回带 `windowed: true` | DSH 的 read 是 `file_path` + `offset` + `limit`，并附分页脚注 `(Output capped. Showing lines <start>-<end>. Use offset=<next> to continue.)`（`dsh/node_modules/@deepseek-ai/dsh-tool-fs/README.md`：「Line-numbered UTF-8 content with a pagination footer; offset is 1-based」，上限 `readLimit` 2000 行）。我们的 `desktop/src/main/agent-tools.ts` 先把整个文件读进内存再 `subarray(0, READ_LIMIT)`，然后拿这份 200 KB 副本切行——200 KB 之后的每一行都不可达，而 `truncated` 还在建议「用 start/lines 取区间」，那个区间根本取不到；上一轮落盘的完整日志（可达数 MB）同样只能读头 | `desktop/src/main/agent-tools.ts`（新增 `readLineWindow()`、fs.read 的大文件分支、`fs.read` 描述补一句区间可达任意行）、`desktop/tests/fs-read-window.test.mjs`（新，7 项）、`desktop/scripts/audit/fs-read-window-probe.mjs`（新探针）、`desktop/scripts/audit/run-all.mjs`（进 ASSERTING + FAST）、`desktop/package.json`（测试清单）、`docs/AUTONOMOUS-DSH.md`（本文件） | `node --test tests/fs-read-window.test.mjs` → 7 pass / 0 fail；`node scripts/audit/fs-read-window-probe.mjs` → `READWINDOW {"ok":true,"problems":[],"deep":{"returned":3,"totalLines":null,"truncated":true},"tail":{"returned":3,"totalLines":60000}}`；反向对照：把大文件分支关掉（`size > READ_LIMIT && false`），探针 exit 1、7 个 problems，旧路径只看到 3,865 行（200 KB 边界）且第 50,000 行取不到，还原后 exit 0；`node scripts/audit/run-all.mjs --group fast` → 7/7；`pnpm typecheck` → 0；`pnpm check` → `CHECK_EXIT=0`（含 7 个快速探针、10 页渲染冒烟与 22 个 Python 测试）。注：本轮第一次 `pnpm check` 在 `rename-strict-probe.mjs` 上偶发失败（LSP 启动超时），单跑与整组重跑均 7/7 通过、未改任何断言，随后整套门禁重跑 EXIT=0 | ① 小文件（≤200 KB）仍走整文件路径，按行长度截断（DSH `readMaxLineLength`）只在大文件窗口里做；② 没有 DSH 的「`readLimit` 2000 行」上限，也没有分页脚注文案（用 start/returned/totalLines 结构化字段代替）；③ 窗口预算按字符而非字节，中文会多算；④ 窗口中途填满时 `totalLines` 是 `null`，不会为了总数再扫一遍；⑤ `web.fetch`/`test.run` 仍是头截断（上一轮已记录） |


