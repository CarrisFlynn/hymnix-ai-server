## Hymnix Orbit 1.5.3

修补版：工具不再对看不见的东西下结论。

### 工具

- `shell.run`：输出保留尾部（每流 64 KB），完整 stdout/stderr 落盘，返回体带 `stdout_bytes`、`stderr_bytes`。
- `fs.read`：区间读取按行窗口推进，大文件深行可达；读到末尾时返回 `totalLines`。
- `web.fetch`：响应上限 2 MB，触顶时显式返回 `capped`；HTML 经 `htmlToText` 归一化为纯文本并保留 `title`。
- `repo.search`：新增 `include`（单 glob）与 `path`（子树）过滤；文件列表触顶时返回 `filesCapped` 与 `candidates`。
- 工作区根目录的指令文件（AGENTS.md 等四个）纳入 system prompt，长度截断并标注来源。

### 上下文

- 每轮注入本地时间与时区。
- `/compact` 按需折叠上下文，幂等可重复。
- 同一工具调用重复 3/5/8 次时各提示一次。

### 验证

- 376+ 条 JavaScript 测试、22 条 Python 测试、typecheck、设计令牌、279/279 对比度、56 个工具、8/8 快速探针、9 页渲染。
