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
    "version": "1.5.6",
    "date": "2026-12-13",
    "latest": true,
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
              "zh": "自动检查",
              "en": "auto check"
            },
            "zh": "每 10 分钟自检，±20% 抖动，失败退避到 1 小时；不擅自下载。",
            "en": "Checks every ten minutes with jitter and backoff; never downloads on its own."
          },
          {
            "label": {
              "zh": "下载",
              "en": "download"
            },
            "zh": "检查 → 下载（带百分比）→ 重启安装，失败说明是哪一步。",
            "en": "Check → download with progress → restart to install."
          },
          {
            "label": {
              "zh": "便携版",
              "en": "portable"
            },
            "zh": "便携版明说无法自我更新。",
            "en": "A portable build says it cannot update."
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
              "zh": "筛选",
              "en": "filters"
            },
            "zh": "已启用/已暂停/已结束/全部 + 搜索；已结束可一键清除。",
            "en": "Enabled/Paused/Ended/All with search; ended tasks clear in one action."
          },
          {
            "label": {
              "zh": "编辑器",
              "en": "editor"
            },
            "zh": "规则与记录双标签、工作区目录、版本冲突时草稿保留。",
            "en": "Rules and Records tabs, workspace folder, drafts kept on conflict."
          }
        ]
      },
      {
        "title": {
          "zh": "字体与行距",
          "en": "Typography"
        },
        "items": [
          {
            "label": {
              "zh": "刻度",
              "en": "scale"
            },
            "zh": "每个字号带自己的行高：11/14 到 24/32；页面标题统一 20px、字重 500。",
            "en": "Each size carries its own line height, 11/14 through 24/32; page titles are 20px at weight 500."
          },
          {
            "label": {
              "zh": "正文",
              "en": "body"
            },
            "zh": "对话正文与输入框 14/24，侧栏 14/20。",
            "en": "Body copy and the composer are 14/24; the sidebar 14/20."
          },
          {
            "label": {
              "zh": "字号",
              "en": "sizes"
            },
            "zh": "对话、代码、终端三个字号各自可调，启动即生效并夹取越界值。",
            "en": "Conversation, code and terminal sizes are separate, applied at start and clamped."
          }
        ]
      },
      {
        "title": {
          "zh": "一致性",
          "en": "Consistency"
        },
        "items": [
          {
            "label": {
              "zh": "页壳",
              "en": "shell"
            },
            "zh": "更新日志并回共享页头；筛选开关统一 12px、28px。",
            "en": "The changelog joins the shared page header; filter switches are 12px in a 28px row."
          },
          {
            "label": {
              "zh": "设置",
              "en": "settings"
            },
            "zh": "语言开关不再拉满卡片。",
            "en": "The language switch no longer stretches across the card."
          }
        ]
      },
      {
        "title": {
          "zh": "修复",
          "en": "Fixes"
        },
        "items": [
          {
            "label": {
              "zh": "监控",
              "en": "monitor"
            },
            "zh": "版本号不再显示连接方式。",
            "en": "The version row no longer shows the connection kind."
          },
          {
            "label": {
              "zh": "更新",
              "en": "updates"
            },
            "zh": "检查走同一个状态机，进度与失败能到达界面；设置上有更新小圆点。",
            "en": "Checks go through one state machine, progress and failures reach the UI, and Settings carries a dot."
          },
          {
            "label": {
              "zh": "会话名",
              "en": "session name"
            },
            "zh": "中文界面不再出现 New chat。",
            "en": "A Chinese window no longer shows New chat."
          },
          {
            "label": {
              "zh": "窄屏",
              "en": "narrow"
            },
            "zh": "1024px 以下是 56px 图标栏，不再有横向溢出；空状态插画不再被裁。",
            "en": "Below 1024px the sidebar is a 56px rail with no overflow; the empty-state illustration is no longer cropped."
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
            "zh": "memory.remember / list / forget，按工作区保存偏好，不必每次重说。",
            "en": "memory.remember / list / forget keep preferences per workspace."
          },
          {
            "label": {
              "zh": "设置",
              "en": "settings"
            },
            "zh": "设置里可见已记住的内容，可一键清空。",
            "en": "Settings shows what is remembered and clears it in one action."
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
            "zh": "tool.before / tool.after / session.start / session.end，一个 JSON 文件配置。",
            "en": "tool.before, tool.after, session.start, session.end from one JSON file."
          },
          {
            "label": {
              "zh": "阻断",
              "en": "block"
            },
            "zh": "tool.before 可设 block；挂住的钩子连进程树一起杀掉。",
            "en": "tool.before can block; a hung hook is killed with its tree."
          }
        ]
      },
      {
        "title": {
          "zh": "会话文件",
          "en": "Conversation files"
        },
        "items": [
          {
            "label": {
              "zh": "导出",
              "en": "export"
            },
            "zh": "保存为 .hymnix.json，标题、模型与消息一并带走。",
            "en": "Save as .hymnix.json with name, model and messages."
          },
          {
            "label": {
              "zh": "导入",
              "en": "import"
            },
            "zh": "历史页一键导入，作为新对话继续；格式与版本都校验。",
            "en": "Import from History as a new conversation; format and version checked."
          }
        ]
      },
      {
        "title": {
          "zh": "读取网页",
          "en": "Reading a page"
        },
        "items": [
          {
            "label": {
              "zh": "入口",
              "en": "entry"
            },
            "zh": "输入框一键读页，走受保护的 web.fetch，带来源与标题引用进消息。",
            "en": "One composer button reads a page through guarded web.fetch and quotes it with its source."
          },
          {
            "label": {
              "zh": "截断",
              "en": "limits"
            },
            "zh": "长页按句子截断并注明保留字数。",
            "en": "Long pages are cut at a sentence and say how much was kept."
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
      "zh": "审计回归与代理能力补齐",
      "en": "审计回归与代理能力补齐"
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
      "zh": "全面审计修复与自动化",
      "en": "全面审计修复与自动化"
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
      "zh": "安全审计修复与代理能力",
      "en": "安全审计修复与代理能力"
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
