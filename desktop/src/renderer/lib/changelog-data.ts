/**
 * The in-app changelog.
 *
 * Written for the person using the app and phrased in the terms the app itself
 * uses: a technical label first, then what it does for them. The repository's
 * CHANGELOG.md stays the development history; this page is a product document.
 */

export type ChangelogItem = { label?: string; zh: string; en: string };
export type ChangelogSection = { title: { zh: string; en: string }; items: ChangelogItem[] };
export type ChangelogRelease = {
  version: string;
  date: string;
  latest?: boolean;
  headline: { zh: string; en: string };
  sections: ChangelogSection[];
};

const NEW = { zh: "新增", en: "New" };
const IMPROVED = { zh: "改进", en: "Improved" };
const FIXED = { zh: "修复", en: "Fixed" };
const SECURITY = { zh: "安全", en: "Security" };

export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "1.5.3",
    date: "2026-12-01",
    latest: true,
    headline: { zh: "工具输出：完整、可追溯、不虚报", en: "Tool output that is complete, traceable and honest" },
    sections: [
      {
        title: NEW,
        items: [
          { label: "shell.run", zh: "输出按尾部保留（每流 64 KB），完整 stdout/stderr 落盘；返回体携带 stdout_bytes、stderr_bytes 与溢出偏移。", en: "Output is kept from the tail (64 KB per stream) while the full stdout/stderr is spilled to disk; the reply carries stdout_bytes, stderr_bytes and the overflow offset." },
          { label: "web.fetch", zh: "HTML 响应经 htmlToText 归一化为纯文本并保留 <title>，降低上下文占用。", en: "HTML responses are normalised to plain text by htmlToText with the <title> kept, so the context window is not spent on markup." },
          { label: "AGENTS.md", zh: "工作区指令文件纳入 system prompt：按目录层级合并、长度截断、来源标注。", en: "Workspace instruction files enter the system prompt: merged per directory level, length-bounded and attributed." },
        ],
      },
      {
        title: IMPROVED,
        items: [
          { label: "fs.read", zh: "区间读取改为按行窗口推进，大文件深行可达；返回真实总行数而非截断位置。", en: "Ranged reads advance window by window, so deep lines in a large file are reachable and the reply reports the real line count." },
          { label: "web.fetch", zh: "响应上限提升至 2 MB；触顶时显式返回 capped 与原始字节数，正文同时落盘。", en: "The size ceiling is 2 MB, and a capped response says so explicitly, with the byte count and the body spilled to disk." },
          { label: "repo.search", zh: "新增 include（单 glob）与 path（子树）过滤；文件列表截断时返回 dropped 计数。", en: "Adds include (one glob) and path (subtree) filters, and reports a dropped count when the file list is truncated." },
          { label: "time context", zh: "每轮注入本地时间与时区，替代模型自行推断日期。", en: "Each turn carries the local time and zone instead of leaving the model to infer the date." },
          { label: "/compact", zh: "按需触发上下文折叠，不再等待预算耗尽；折叠幂等，可重复执行。", en: "Context compaction runs on demand instead of waiting for the budget to overflow, and is idempotent." },
          { label: "RepeatGuard", zh: "同一工具调用重复 3 / 5 / 8 次时各提示一次，抑制无效循环。", en: "Repeated identical calls are flagged once at three, five and eight repetitions to break unproductive loops." },
          { label: "retention", zh: "截断类返回统一给出 dropped 计数，不再默认结果完整。", en: "Truncating replies always report a dropped count instead of assuming the result was complete." },
        ],
      },
    ],
  },
  {
    version: "1.5.2",
    date: "2026-11-30",
    headline: { zh: "会话生命周期与共享边界的加固", en: "Hardening the session lifecycle and the sharing boundary" },
    sections: [
      {
        title: FIXED,
        items: [
          { label: "session", zh: "新建对话重置消息、草稿、编辑态、附件与错误状态，并分配新的 session id。", en: "A new chat resets messages, draft, edit state, attachments and errors, and takes a fresh session id." },
          { label: "undo", zh: "撤销删除同时恢复 session id 与 transcript，自动保存不再产生重复记录。", en: "Undo restores the session id together with the transcript, so autosave cannot create a duplicate." },
          { label: "updatedAt", zh: "以 transcript fingerprint 判定变更，重新生成或删除单轮都会推进时间戳。", en: "Change is decided by a transcript fingerprint, so a regenerated or removed turn advances the timestamp." },
          { label: "bootstrap", zh: "首帧主题解析支持历史 ID 别名映射，深色启动即有完整设计令牌。", en: "First-paint theme resolution maps legacy ids, so a dark start has complete design tokens before React mounts." },
          { label: "shortcuts", zh: "Ctrl+1..5 与页面表一一对应；网关监控页补上侧栏入口。", en: "Ctrl+1..5 match the page table one to one, and the gateway monitor gets a sidebar entry." },
        ],
      },
      {
        title: SECURITY,
        items: [
          { label: "sharing", zh: "启动共享与三步校验同源：名称与密码强度必须同时满足；网关侧强制 password ≥ 10 字符。", en: "Starting a share obeys the same checks the checklist shows, and the gateway refuses a password shorter than ten characters." },
        ],
      },
      {
        title: IMPROVED,
        items: [
          { label: "usage", zh: "折叠卡携带被替换轮次的用量，sessionUsage 参与累加，会话总量单调不倒退。", en: "Folded cards carry the usage they replaced, so session totals stay monotonic." },
        ],
      },
    ],
  },
  {
    version: "1.5.1",
    date: "2026-11-29",
    headline: { zh: "推理强度：位置、档位与标签同源", en: "Reasoning effort: position, level and label share one source" },
    sections: [
      {
        title: NEW,
        items: [
          { label: "reasoning", zh: "连续滑条：拖动跟手、松手吸附（80 ms），档位切换带 1/3 前进、2/3 后退滞后，标签与停留点一一对应。", en: "A continuous slider that follows the pointer and settles in 80 ms, with 1/3-forward and 2/3-back hysteresis and labels on the exact stops." },
          { label: "history", zh: "历史行内删除按钮与侧栏删除控件，均为可聚焦的真实按钮。", en: "History rows and sidebar rows carry real, focusable delete buttons." },
        ],
      },
      {
        title: FIXED,
        items: [
          { label: "menu", zh: "右键菜单支持 Esc、滚轮、失焦与缩放关闭，并在视口内收敛。", en: "The context menu closes on Escape, wheel, blur and resize, and stays inside the viewport." },
          { label: "terminal", zh: "终端头部时间使用本地时区格式化，不再输出 ISO/UTC 串。", en: "The terminal header formats local time instead of printing an ISO/UTC string." },
        ],
      },
    ],
  },
  {
    version: "1.5.0",
    date: "2026-11-28",
    headline: { zh: "真实终端与主进程工具层", en: "A real terminal and a main-process tool layer" },
    sections: [
      {
        title: NEW,
        items: [
          { label: "PTY", zh: "终端页接入 ConPTY：真实光标、原始按键、TUI 程序可用；启动器按本机安装情况探测。", en: "The terminal page runs on ConPTY: real cursor, raw keys, TUI programs, with launchers discovered on this machine." },
          { label: "CLI", zh: "内置命令行 agent，经 loopback 桥接调用模型与工具，危险工具在终端内逐次确认。", en: "A built-in command-line agent reaches models and tools through a loopback bridge, and confirms dangerous calls in the terminal." },
        ],
      },
      {
        title: IMPROVED,
        items: [
          { label: "tools", zh: "22 个文件、补丁、命令与抓取工具迁入主进程，网关停止时仍可用。", en: "Twenty-two file, patch, command and fetch tools moved into the main process and work with the gateway stopped." },
          { label: "sharing", zh: "共享端点同时实现 OpenAI 与 Anthropic 两种协议，推理内容以 thinking 块转发。", en: "The sharing endpoint speaks both the OpenAI and Anthropic protocols, forwarding reasoning as thinking blocks." },
        ],
      },
    ],
  },
];
