import { searchSessions as rankSessions } from "../shared/session-search.ts";
import { formatWebContext } from "../shared/web-context.ts";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ApprovalRecord, AutomationTask, DesktopApi, GatewayHealth, OfficePreviewResult, PluginDescriptor, ProviderKind, ProviderProfile, RewindPreview, Sub2apiClientState, Sub2apiModel, TerminalBridgeReply, ToolDescriptor, JobView, ScheduleRule } from "../shared/protocol";
import "../styles/index.css";
import "./styles.css";
import "./orbit-v2.css";
import "./dsh-shell.css";
import { transcriptFingerprint } from "./lib/fingerprint";
import { copyText } from "./lib/clipboard.js";
import { rankSearch } from "./lib/search-rank.js";
import { clampFontSize } from "../shared/type-scale.ts";
import { buildGatewayTurn } from "../shared/message-content.ts";
import { buildStars, KNOB_INSET, energyFor, fillBackgroundFor, KNOB_RADIUS, KNOB_SIZE, knobLeft, particleCountFor, starTiming, valueColorFor } from "./effort-slider";

/** Pointer x → 0..1 across the travel the knob actually has (one radius in from each end). */
function effortRatioFrom(rect: { left: number; width: number }, clientX: number): number {
  const travel = Math.max(1, rect.width - KNOB_SIZE);
  return Math.min(1, Math.max(0, (clientX - rect.left - KNOB_RADIUS) / travel));
}

/** Built once at module load: deterministic layout, no hook buried in a render helper. */
const STARS = buildStars();

/**
 * Which stop a pointer position selects, with the hysteresis the Codex slider uses:
 * moving right takes effect a third of a gap past the stop, moving back needs two
 * thirds, so a hand resting on a boundary does not flicker between two levels.
 */
function effortHysteresis(ratio: number, current: number, stops: number): number {
  const span = stops - 1;
  const pointer = ratio * span;
  if (pointer >= current + 1 / 3) return Math.min(span, Math.round(pointer));
  if (pointer <= current - 2 / 3) return Math.max(0, Math.round(pointer));
  return current;
}
import brandIcon from "./assets/hymnix-future-orbit.png";
import { THEMES, readStoredTheme, readStoredMode, applyTheme, persistTheme, persistAppearanceMode, activeMode, selectedTheme, systemMode, type AppearanceMode } from "../theme/themeManager";
import { t, tf, getLang, setLang, type Lang } from "./i18n";
import { applyGoalPatch, consumeRound, continuationPrompt, createGoal, shouldContinue, type Goal } from "./lib/goals.js";
import { agentPath, appendExchange, closeAgent, emptyAgents, listAgents, mapWithLimit, normalizeFanout, spawnAgent, summarizeFanout, treeRows, wireMessages, type AgentMap } from "./lib/agents.js";
import { Markdown, type ChatMessage } from "./chat";
import { ChatViewport } from "./chat-navigation";
import { pullErrorMessage, trackDownloadProgress } from "./model-download";
import { ModelCatalog } from "./ModelCatalog";
import { DEFAULT_CATALOG_FILTERS, type CatalogFilters } from "./model-catalog";
import { CHANGELOG } from "./lib/changelog-data";
import { MODEL_CATALOG } from "./model-catalog-data";
import { ModelCombobox, PasswordMeter, QrCode, SkeletonList, ErrorPanel, TooltipLayer, passwordStrength } from "./components";
import { estimateTokens, parseSlashCommand, classifyConnectError, downloadBytes, stripControl } from "./lib/pure.js";
import { DEFAULT_SHORTCUTS, bindingKeycaps, eventBinding, findConflicts, matchesBinding, resolveShortcuts, shortcutGroups, withOverride, withoutOverride, type ShortcutOverrides } from "./lib/shortcuts.js";
import { activeStep, applyTodos, attachEvidence, createPlan, todosDiff, formatDuration as formatPlanDuration, markStep, planPercent, planStats, type PlanState, type PlanStep, type PlanStatus } from "./lib/plan.js";
import { PLAN_STORE_KEY, clearPlans, forgetPlan, loadPlan, savePlan } from "./lib/plan-store.js";
import { automationRunDecision, automationRunLabel, recentRuns } from "./lib/automation-run.js";
import { buildWire, compactConversation, forceCompact } from "./lib/compaction.js";
import { RepeatGuard } from "./lib/loop-guard.js";
import { timeContextText } from "./lib/time-context.js";
import { environmentContextText } from "./lib/environment-context.js";
import { buildInstructionsBlock } from "./lib/project-instructions.js";
import { buildSkillCatalog } from "./lib/skill-catalog.js";
import { needsApproval } from "./lib/approval-gate.js";
import { CONTEXT_BUDGET_TOKENS, contextBudgetFor } from "./lib/context-window.js";
import { sessionToMarkdown, sessionToHtml, sessionToJson } from "./lib/session-export.js";
import { gatewayCompatible as isGatewayCompatible } from "./lib/gateway-version.js";
import { buildDiffReport } from "./lib/diff-report.js";
import { approvalPreview, previewText } from "./lib/diff.js";
import { lastSessionId, rememberSession, recoverInterrupted } from "./lib/session-resume.js";
import { formatTokenCount, sessionUsage, usageTotals } from "./lib/usage.js";
import { costOf, formatCost, readPricePerMillion, writePricePerMillion } from "./lib/cost.js";
import { retryPlan, shouldRetryStream, wait } from "./lib/retry.js";
import { activeJobCount, filterJobs, findJob, formatElapsed, jobElapsed, jobForModel, jobStatusLabel, mergeJob, sliceJobOutput, sortJobs, summarizeJob, tailOutput } from "./lib/jobs.js";
import { buildSchedulePatch, isEmptyPatch, scheduleForModel, summarizeTask } from "./lib/schedule-view.js";
import { allSkipped, buildAnswers, normalizeQuestions, type AskQuestion } from "./lib/ask.js";
import { leafName, normalizeDeliverables, type Deliverable } from "./lib/deliverables.js";
import { listSessionsView, searchSessions } from "./lib/session-view.js";
import { createToolCallCollector } from "./lib/tool-stream.js";
import { toolFailurePayload } from "./lib/tool-failure.js";
import { TerminalPane } from "./TerminalPane";

declare const __DEV_BUILD__: boolean;
declare global { interface Window { hymnix: DesktopApi } }

type Message = ChatMessage;
type Entry = { time: string; tag: "sys" | "out" | "err" | "warn"; text: string };
type LocalChatSession = { id: string; name: string; createdAt: string; updatedAt: string; movedAt?: string; count: number; model: string; draft: string; messages: Message[]; pinned: boolean; fingerprint?: string };
type ModelInfo = { name: string; loaded?: boolean };
type ToolInfo = ToolDescriptor;
type ToolArgs = Record<string, unknown>;
type ToolResult = { status: "idle" | "running" | "approval" | "success" | "error"; message: string; value?: unknown };

const SAFE_TOOL_PRESETS: Record<string, ToolArgs> = {
  "time.now": {},
  sysinfo: {},
  "fs.list": { path: "." },
};

/** One recorded piece of work behind a plan step. */
type Evidence = {
  id: string;
  kind: "tool" | "plan" | "approval";
  title: string;
  detail: string;
  at: number;
  durationMs: number | null;
  status: "ok" | "error" | "denied";
};

/** One tool call assembled from the stream (arguments arrive in fragments). */
type ToolCallPart = { id: string; name: string; arguments: string };

/** The wire message the provider sees: assistant turns may carry tool calls. */
type WireMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: Array<{ mime: string; data: string }>;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
};

/** A decided approval kept for the "processed" list. */
type ApprovalArchiveRow = ApprovalRecord & { decided: "approved" | "denied"; decidedAt: number };

/** Command-Control on macOS; the app is Windows-first but the table is portable. */
const PLATFORM = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || "") ? "darwin" : "win32";

/** How many model→tool→model rounds one send may take before it stops. */
const SUBAGENT_TOOL_SPEC = { type: "function", function: { name: "subagent.run", description: "Delegate a self-contained task to a fresh context. The subagent cannot call tools; it reasons and returns text.", parameters: { type: "object", properties: { prompt: { type: "string" }, system: { type: "string" } }, required: ["prompt"], additionalProperties: false } } };
const GOAL_TOOL_SPEC = { type: "function", function: { name: "goal.write", description: "Set the objective of this conversation's goal, or update its status/budget.", parameters: { type: "object", properties: { objective: { type: "string" }, status: { type: "string", enum: ["active", "paused", "complete"] }, maxRounds: { type: "number" } }, additionalProperties: false } } };
const GOAL_READ_SPEC = { type: "function", function: { name: "goal.read", description: "Read the current goal, its status and remaining rounds.", parameters: { type: "object", properties: {}, additionalProperties: false } } };
const RUN_CODE_SPEC = { type: "function", function: { name: "run_code", description: "Run one Node.js ES module and let it call your tools. Put `export default <value>` at the top level of the module; inside the program `await tools.call(name, args)` runs any tool you can call, including fs.*, shell.run and web.search; each call goes through the normal approval check, except for tools the user has chosen to always allow. Use it to loop, branch or join many tool calls in one step instead of one call at a time. The user approves the program before it runs.", parameters: { type: "object", properties: { code: { type: "string", description: "ES module source; use export default for the value to return" }, timeoutMs: { type: "number", description: "1000-120000, default 20000" } }, required: ["code"], additionalProperties: false } } };
const LSP_SPEC = { type: "function", function: { name: "lsp", description: "Ask a real language server for a definition, references, a file outline or a rename plan. Unlike code.*, which scans text, this follows imports and types. Hymnix ships typescript-language-server, so it works out of the box for .ts/.tsx/.js.", parameters: { type: "object", properties: { operation: { type: "string", enum: ["definition", "references", "symbols", "rename"] }, file: { type: "string", description: "Workspace-relative path" }, line: { type: "number", description: "1-based, default 1" }, character: { type: "number", description: "1-based, default 1" }, newName: { type: "string", description: "rename only: the new name; the tool returns the edits and writes nothing" } }, required: ["operation", "file"], additionalProperties: false } } };
const READ_IMAGE_SPEC = { type: "function", function: { name: "read_image", description: "Look at an image file (png, jpeg, gif, webp; max 4 MB). The picture is attached to your next turn, so this is how you read screenshots, diagrams and UI captures. Paths may be workspace-relative or absolute.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false } } };
const WORKTREE_LIST_SPEC = { type: "function", function: { name: "worktree.list", description: "List the git worktrees of the current repository, with their branch and head commit. The first row is the main checkout.", parameters: { type: "object", properties: {}, additionalProperties: false } } };
const WORKTREE_CREATE_SPEC = { type: "function", function: { name: "worktree.create", description: "Create a sibling git worktree on a new branch, so an experiment can run without touching the current checkout. The name becomes both the branch and the folder.", parameters: { type: "object", properties: { name: { type: "string", description: "Lowercase letters, digits and dashes, 2-41 chars" }, from: { type: "string", description: "Commit, branch or tag to start from; default HEAD" } }, required: ["name"], additionalProperties: false } } };
const WORKTREE_REMOVE_SPEC = { type: "function", function: { name: "worktree.remove", description: "Remove a worktree created by worktree.create. The main checkout is refused.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false } } };
const LIST_SESSION_SPEC = { type: "function", function: { name: "list_session", description: "List saved conversations with id, title, message count and when they were last used. Newest first.", parameters: { type: "object", properties: { pinnedOnly: { type: "boolean" }, limit: { type: "number", description: "1-50, default 20" } }, additionalProperties: false } } };
const SESSION_SEARCH_SPEC = { type: "function", function: { name: "session_search", description: "Search the text of every saved conversation. Returns the matching conversations with a short snippet around each hit, so you can point the user back to earlier work without them re-explaining it.", parameters: { type: "object", properties: { query: { type: "string" }, perSession: { type: "number", description: "Matching messages per conversation, 1-10, default 3" }, limit: { type: "number", description: "1-50, default 10" } }, required: ["query"], additionalProperties: false } } };
const AGENT_WAIT_SPEC = { type: "function", function: { name: "agent.wait", description: "Wait for delegated agents to finish and collect their replies. Call it after agent.send when you need the result. Returns still_running for anything that outlasted the timeout.", parameters: { type: "object", properties: { names: { type: "array", items: { type: "string" }, description: "Agent names; omit to wait for every running agent" }, timeoutSeconds: { type: "number", description: "1-600, default 120" } }, additionalProperties: false } } };
const AGENT_INTERRUPT_SPEC = { type: "function", function: { name: "agent.interrupt", description: "Stop a running agent and discard its answer. Use it when the task changed, not to retry.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false } } };
const AGENT_FANOUT_SPEC = { type: "function", function: { name: "agent.fanout", description: "Run several named agents at the same time and collect every answer in one call. Each task gets its own agent; the call waits for all of them under one deadline and returns the answers together. Use it instead of agent.send in a loop when the tasks do not depend on each other. Max 8 tasks.", parameters: { type: "object", properties: { tasks: { type: "array", items: { type: "object", properties: { name: { type: "string" }, task: { type: "string" } }, required: ["task"] } }, system: { type: "string", description: "Shared instructions for every agent" }, waitSeconds: { type: "number", description: "1-600, default 120 for all of them together" }, maxParallel: { type: "number", description: "How many run at once, 1-8, default 3" } }, required: ["tasks"] } } };
const ASK_USER_SPEC = { type: "function", function: { name: "ask_user_question", description: "Ask the user up to 4 questions and wait for the answer. Use it when a choice changes what you do next and you cannot decide it from the code. Each question may offer options (multi_select allows several); the user can always answer in their own words instead. timeout_s (default 300, -1 waits forever) keeps an unattended run from waiting for a person who is not there; a timeout skips the questions and is not consent.", parameters: { type: "object", properties: { questions: { type: "array", items: { type: "object", properties: { id: { type: "string" }, question: { type: "string" }, header: { type: "string", description: "Short label, 1-3 words" }, options: { type: "array", items: { type: "object", properties: { label: { type: "string" }, description: { type: "string" } }, required: ["label"] } }, multi_select: { type: "boolean" } }, required: ["question"] } }, timeout_s: { type: "number", description: "Seconds to wait for an answer, 1-3600, default 300; -1 waits forever. A timeout skips the questions and is never consent." } }, required: ["questions"], additionalProperties: false } } };
const PRESENT_SPEC = { type: "function", function: { name: "present", description: "Declare up to 4 files as the finished deliverables of this turn, so the user can open them. Paths may be workspace-relative or absolute and must already exist. Use it once at the end instead of listing files in prose.", parameters: { type: "object", properties: { files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, description: { type: "string" } }, required: ["path"] } } }, required: ["files"], additionalProperties: false } } };
const WEB_SEARCH_SPEC = { type: "function", function: { name: "web.search", description: "Search the web and get titles, URLs and snippets. Use it when you do not already know the address; follow up with web.fetch for a full page. Auto follows the engine order in Settings and falls back when an engine fails; provider forces one engine.", parameters: { type: "object", properties: { query: { type: "string" }, count: { type: "number", description: "1-20, default 8" }, provider: { type: "string", enum: ["auto", "bing", "baidu", "ddg", "so360", "searxng", "exa", "tavily", "firecrawl", "parallel"] } }, required: ["query"], additionalProperties: false } } };
const MULTI_SEARCH_SPEC = { type: "function", function: { name: "multi_search", description: "Search several web engines concurrently and merge results by URL. Partial failures are reported per engine; use for broader research when one engine may miss results.", parameters: { type: "object", properties: { query: { type: "string" }, count: { type: "number", description: "1-20 merged hits, default 8" }, engines: { type: "array", items: { type: "string" } } }, required: ["query"], additionalProperties: false } } };
const JOB_START_SPEC = { type: "function", function: { name: "job.start", description: "Run a shell command in the background and return a job id. The user must approve the command before it runs. Read the log with job.output and stop it with job.kill; the Jobs page shows the same rows.", parameters: { type: "object", properties: { command: { type: "string" }, title: { type: "string", description: "Short label for the Jobs page" }, cwd: { type: "string" } }, required: ["command"], additionalProperties: false } } };
const JOB_LIST_SPEC = { type: "function", function: { name: "job.list", description: "List background jobs (shell commands, model downloads, gateway restarts) with status, elapsed time and exit code. Filter with status=running or status=finished.", parameters: { type: "object", properties: { status: { type: "string", enum: ["all", "running", "finished"] }, limit: { type: "number", description: "1-100, default 20" } }, additionalProperties: false } } };
const JOB_OUTPUT_SPEC = { type: "function", function: { name: "job.output", description: "Read the tail of one background job\u0027s output. Use job.list first to get the id.", parameters: { type: "object", properties: { id: { type: "string" }, maxChars: { type: "number", description: "200-64000, default 8000" } }, required: ["id"], additionalProperties: false } } };
const JOB_KILL_SPEC = { type: "function", function: { name: "job.kill", description: "Cancel a running background job and kill its process tree. Finished jobs cannot be killed.", parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } } };
const SKILL_LIST_SPEC = { type: "function", function: { name: "skill.list", description: "List installed skills (id, name, one-line description).", parameters: { type: "object", properties: {}, additionalProperties: false } } };
const SKILL_LOAD_SPEC = { type: "function", function: { name: "skill.load", description: "Load one skill's full instructions by id before doing a task it covers.", parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } } };
const AGENT_SPAWN_SPEC = { type: "function", function: { name: "agent.spawn", description: "Create a named agent with its own conversation history. Set parent to nest it under another agent so the panel can show a tree.", parameters: { type: "object", properties: { name: { type: "string" }, system: { type: "string" }, parent: { type: "string", description: "Existing agent name to nest under" } }, required: ["name"], additionalProperties: false } } };
const AGENT_SEND_SPEC = { type: "function", function: { name: "agent.send", description: "Send one message to a named agent. Returns immediately with status running; call agent.wait to collect the reply. The agent keeps the transcript.", parameters: { type: "object", properties: { name: { type: "string" }, message: { type: "string" } }, required: ["name", "message"], additionalProperties: false } } };
const AGENT_LIST_SPEC = { type: "function", function: { name: "agent.list", description: "List named agents: turns, last error, and whether each is working right now (running).", parameters: { type: "object", properties: {}, additionalProperties: false } } };
const AGENT_CLOSE_SPEC = { type: "function", function: { name: "agent.close", description: "Drop a named agent and its history. A working agent is refused (agent_running): stop it with agent.interrupt first, or its answer would arrive for nobody.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false } } };
const CODE_OUTLINE_SPEC = { type: "function", function: { name: "code.outline", description: "List the declarations in one source file with line numbers.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false } } };
const CODE_DEFINITION_SPEC = { type: "function", function: { name: "code.definition", description: "Find where a symbol is declared in the workspace.", parameters: { type: "object", properties: { symbol: { type: "string" } }, required: ["symbol"], additionalProperties: false } } };
const CODE_REFERENCES_SPEC = { type: "function", function: { name: "code.references", description: "Find every line that mentions a symbol.", parameters: { type: "object", properties: { symbol: { type: "string" } }, required: ["symbol"], additionalProperties: false } } };
// A runaway guard, not a working budget: a real refactor can need twenty tool
  // rounds, and the loop used to stop mid-task at six with nothing said in the chat.
  // DSH's loop has no step ceiling of its own; it runs until the model stops or the
  // user cancels, and so does this one for any turn a model can actually finish.
  const TOOL_ROUND_LIMIT = 40;

/**
 * Tools a turn may run at the same time as its siblings.
 *
 * Read-only and side-effect-free, so a model that asks for four files at once waits
 * for the slowest instead of the sum. DSH lets tools opt into concurrent scheduling
 * ("sibling parallel-safe calls") and Codex's exec gathers them with Promise.all; a
 * sequential loop pays the sum for calls that never had to be ordered.
 */
const PARALLEL_SAFE_TOOLS = new Set(["fs.read", "fs.list", "fs.stat", "repo.read", "repo.tree", "repo.glob", "repo.search", "web.fetch", "time.now", "calc", "sysinfo"]);
/** How many of those may be in flight at once; DSH bounds the same fan-out. */
const PARALLEL_SAFE_LIMIT = 8;

/** Evidence kept per conversation: enough to explain a turn, not a transcript. */
const MAX_EVIDENCE = 80;
const MAX_APPROVAL_ARCHIVE = 60;

const ALWAYS_ALLOW_KEY = "hymnix.approvals.always.v1";
const APPROVAL_ARCHIVE_KEY = "hymnix.approvals.archive.v1";
const SHORTCUT_KEY = "hymnix.shortcuts.v1";

/** Read-only tools the model is allowed to call mid-turn. */
/** Tools the main process executes itself and that change this machine. They ask first. */
const DANGER_LOCAL_TOOLS = new Set(["fs.write", "fs.edit", "patch.apply", "fs.mkdir", "fs.move", "fs.remove", "shell.run", "term.start", "term.write", "term.stop", "test.run", "lsp.rename", "schedule.edit", "access.request", "computer.screenshot", "computer.click", "computer.scroll", "computer.drag", "computer.hover", "computer.toggle_mouse", "computer.invoke_element", "computer.type_text", "computer.keypress", "office.create_docx", "office.create_pptx", "office.create_xlsx"]);

const RENDERER_DANGER_TOOLS = new Set(["worktree.create", "worktree.remove", "job.kill"]);

const ADVERTISED_TOOLS = new Set(["time.now", "calc", "sysinfo", "fs.list", "fs.read", "fs.stat", "fs.write", "fs.edit", "patch.apply", "shell.run", "term.start", "term.write", "term.read", "term.stop", "term.list", "repo.tree", "repo.glob", "repo.search", "repo.read", "repo.status", "repo.diff", "repo.log", "repo.branches", "web.fetch", "test.run", "lsp.rename", "schedule.create", "schedule.list", "schedule.view", "schedule.edit", "access.request", "mcp.reload", "media.read_image", "media.read_video", "media.read_audio", "media.generate_image", "media.generate_video", "office.preview", "computer.list_windows", "computer.get_ui_outline", "computer.get_element", "computer.screenshot", "computer.click", "computer.scroll", "computer.drag", "computer.hover", "computer.toggle_mouse", "computer.invoke_element", "computer.type_text", "computer.keypress", "office.create_docx", "office.create_pptx", "office.create_xlsx"]);

/**
 * The model's own plan channel. It is handled in this process — no IPC, no
 * approval — because publishing a step list changes nothing outside the view.
 */
const TODO_TOOL_SPEC = {
  type: "function" as const,
  function: {
    name: "todo_write",
    description: "Publish or update the plan for the current task. Send the complete list every time; keep 3-6 steps. Mark exactly one step in_progress while you work on it and completed as soon as it is done.",
    parameters: {
      type: "object",
      properties: {
        todos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              content: { type: "string", description: "One imperative sentence: what will be done." },
              status: { type: "string", enum: ["pending", "in_progress", "completed", "cancelled"] },
            },
            required: ["content", "status"],
          },
        },
      },
      required: ["todos"],
    },
  },
};

/** Orbit's coding brief. One English sentence so t() can translate it as a whole. */
const CODE_MODE_PROMPT = "You are a coding agent working inside this project's workspace. Inspect files with the read tools before you answer, and publish the plan with todo_write as soon as a task needs more than one step: 3 to 6 imperative steps, exactly one in_progress, and complete each step as its work lands. Answer concretely with file paths, the smallest edit, and a command that can be run. Ask before deleting, overwriting or going to the network. Answer in the user's language.";

function readJsonArray<T>(key: string): T[] {
  try { const raw = localStorage.getItem(key); const parsed = raw ? JSON.parse(raw) : null; return Array.isArray(parsed) ? (parsed as T[]) : []; } catch { return []; }
}
function writeJsonArray(key: string, value: unknown[]): void {
  try { localStorage.setItem(key, JSON.stringify(value.slice(0, MAX_APPROVAL_ARCHIVE))); } catch { /* private mode */ }
}
function readShortcuts(): ShortcutOverrides {
  try { const raw = localStorage.getItem(SHORTCUT_KEY); const parsed = raw ? JSON.parse(raw) : null; return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as ShortcutOverrides) : {}; } catch { return {}; }
}
function writeShortcuts(next: ShortcutOverrides): void {
  try { localStorage.setItem(SHORTCUT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
}

/** Danger first, then moderate, then the rest: the row that can hurt you is on top. */
function riskRank(risk: string): number {
  const value = String(risk || "").toLowerCase();
  if (value === "danger") return 3;
  if (value === "moderate") return 2;
  if (value === "safe") return 1;
  return 0;
}

function redactArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(args).map((key) => [key, "[redacted]"]));
}

const ICONS: Record<string, string> = {
  Chat: "M4 5h16v10H9l-4 4V5z",
  Context: "M12 4a8 8 0 1 0 8 8M12 12l5-5",
  Projects: "M3 6h6l2 2h10v10H3z",
  Files: "M6 3h7l4 4v14H6zM13 3v4h4",
  History: "M12 8v5l3 2M4 12a8 8 0 1 0 3-6M4 4v4h4",
  Models: "M4 7h16v10H4zM9 7v10M15 7v10",
  Tools: "M14 4l6 6-9 9H5v-6z",
  Approvals: "M5 12l4 4 9-9",
  Pending: "M12 7v5l3.5 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
  Plugins: "M9 4v3M15 4v3M6 7h12v6a6 6 0 0 1-12 0z",
  Terminal: "M5 7l5 4-5 4M12 15h6",
  Monitor: "M4 5h16v10H4zM9 19h6M12 15v4",
  Settings: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12h2M18 12h2M12 4v2M12 18v2",
  Logs: "M6 4h9l3 3v13H6zM9 11h6M9 15h6",
  Support: "M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z",
  Gateway: "M4 12h16M12 4v16M7 7l10 10M17 7L7 17",
  Changelog: "M6 4h12v16H6zM9 8h6M9 12h6M9 16h4",
  Sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
  Plus: "M12 5v14M5 12h14",
  Search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21",
  Chevron: "M8 10l4 4 4-4",
  Cloud: "M7 18h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 2A3 3 0 0 0 7 18z",
  Link: "M9 15l6-6M8 7l2-2a4 4 0 0 1 6 6l-2 2M16 17l-2 2a4 4 0 0 1-6-6l2-2",
  Chip: "M8 8h8v8H8zM4 9v6M20 9v6M9 4h6M9 20h6"
};
function Icon({ name }: { name: string }) { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name] || ICONS.Chat} /></svg> }

const navGroups = [
  { title: "WORKSPACE", items: ["Chat", "Models", "Gateway", "Monitor", "Plugins", "Changelog", "Support"] },
  { title: "DEVELOPER", items: ["Terminal", "Jobs", "Automation"] }
];

/** The two product surfaces, mirroring ChatGPT / Codex: same history, different agent. */
const SURFACES = [
  { id: "ai" as const, label: "Hymnix AI", hint: "General assistant" },
  { id: "orbit" as const, label: "Hymnix Orbit", hint: "Coding agent" }
];

/** Four reasoning stops; the slider moves through this list. */
const EFFORT_LEVELS = [
  { key: "low", label: "Low" },
  { key: "medium", label: "Medium" },
  { key: "high", label: "High" },
  { key: "max", label: "Max" }
] as const;

/** The three tool policies: what the assistant may do without asking. */
const TOOL_POLICIES = [
  { id: "read", label: "Read only", detail: "Read files and look things up. Nothing is changed or executed." },
  { id: "workspace", label: "Workspace writes", detail: "Read and write inside the workspace. No commands, no network." },
  { id: "full", label: "Full access", detail: "Run commands, reach the network and call plugins." }
] as const;

/** Vendor presets for the add-provider form. Only defaults; everything is editable. */
const PROVIDER_CATALOG = [
  { id: "deepseek", label: "DeepSeek", kind: "openai", base: "https://api.deepseek.com/v1", models: ["deepseek-chat", "deepseek-reasoner"] },
  { id: "openai", label: "OpenAI", kind: "openai", base: "https://api.openai.com/v1", models: ["gpt-4.1", "gpt-4.1-mini", "o4-mini"] },
  { id: "anthropic", label: "Anthropic Claude", kind: "anthropic", base: "https://api.anthropic.com", models: ["claude-sonnet-4-5", "claude-haiku-4-5"] },
  { id: "volcengine", label: "Volcengine Ark", kind: "openai", base: "https://ark.cn-beijing.volces.com/api/v3", models: [] },
  { id: "opencode-go", label: "OpenCode Go", kind: "openai", base: "https://opencode.ai/inference/go/openai/v1", models: ["deepseek-v4.1-flash", "deepseek-v4-pro", "kimi-k3.1-pro", "glm-5.4", "qwen3.8-max"] },
  { id: "opencode-go-anthropic", label: "OpenCode Go (Anthropic)", kind: "anthropic", base: "https://opencode.ai/inference/go/anthropic/v1", models: ["minimax-m4", "qwen3.8-max", "claude-haiku-5-5"] },
  { id: "moonshot", label: "Moonshot Kimi", kind: "openai", base: "https://api.moonshot.cn/v1", models: ["kimi-k2-0905-preview", "moonshot-v1-128k"] },
  { id: "zhipu", label: "智谱 GLM", kind: "openai", base: "https://open.bigmodel.cn/api/paas/v4", models: ["glm-4.6", "glm-4.5-air"] },
  { id: "qwen", label: "通义千问", kind: "openai", base: "https://dashscope.aliyuncs.com/compatible-mode/v1", models: ["qwen3-max", "qwen-plus"] },
  { id: "openrouter", label: "OpenRouter", kind: "openai", base: "https://openrouter.ai/api/v1", models: [] },
  { id: "groq", label: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", models: [] },
  { id: "ollama", label: "Ollama (native)", kind: "ollama", base: "http://127.0.0.1:11434", models: [] },
  { id: "openclaw", label: "OpenClaw local gateway", kind: "openclaw", base: "http://127.0.0.1:18789", models: ["openclaw/default"] },
  { id: "custom", label: "Custom", kind: "openai", base: "", models: [] }
] as const;

const SLASH_COMMANDS = [
  { name: "/model", detail: "Switch the active model", insert: "/model " },
  { name: "/clear", detail: "Clear this conversation" },
  { name: "/export", detail: "Export the conversation as text" },
  { name: "/html", detail: "Export the conversation as a styled HTML page" },
  { name: "/json", detail: "Export the conversation as a JSON document" },
  { name: "/copy", detail: "Copy the last assistant reply" },
  { name: "/system", detail: "Set a system prompt", insert: "/system " },
  { name: "/compact", detail: "Fold the conversation into a summary now" },
  { name: "/mcp", detail: "Show MCP servers and the tools they registered" },
  { name: "/git", detail: "Show the branch, its tracking state and what changed" },
  { name: "/diff", detail: "Show the uncommitted patch in this conversation" },
  { name: "/test", detail: "Run the project's test script (or /test <command>) and show the report", insert: "/test " },
  { name: "/context", detail: "Show how the current context is composed" },
  { name: "/side", detail: "Open a new side conversation from here" },
  { name: "/rewind", detail: "Rewind to an earlier message, optionally restoring files" },
  { name: "/undo", detail: "Rewind to an earlier message" },
  { name: "/office", detail: "Preview a DOCX, PPTX or XLSX file", insert: "/office " },
  { name: "/docx", detail: "Export this conversation to a DOCX file (--overwrite to replace)", insert: "/docx " },
  { name: "/pptx", detail: "Export this conversation to a PPTX file (--overwrite to replace)", insert: "/pptx " },
  { name: "/xlsx", detail: "Export this conversation to an XLSX file (--overwrite to replace)", insert: "/xlsx " },
];

const DEFAULT_UI_SETTINGS = { betaChannel: false, runAtStartup: false, dpiScaling: false, startFullscreen: false, autoUpdate: true, smoothScroll: true, gpuAcceleration: true, cacheDir: "", previewMode: "inapp" as "inapp" | "browser",
  // Per-role type sizes, the way DSH writes them: conversation text, code and the
  // terminal are three separate decisions, not one global multiplier.
  contentFontSize: 14, codeFontSize: 12, terminalFontSize: 14, hooksEnabled: false, searchEngines: ["bing", "baidu", "ddg", "so360"] as string[], searchSearxUrl: "", searchApiKeys: {} as Record<string, string>, imageGenBaseUrl: "", imageGenApiKey: "", imageGenModel: "", imageGenProtocol: "", videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "", videoGenProtocol: "" };
const SEARCH_ENGINE_ORDER: string[] = ["bing", "baidu", "ddg", "so360", "searxng", "exa", "tavily", "firecrawl", "parallel"];
const DEFAULT_SEARCH_ENGINES = ["bing", "baidu", "ddg", "so360"];
const SEARCH_ENGINE_LABELS: Record<string, string> = { bing: "Bing (RSS)", baidu: "Baidu", ddg: "DuckDuckGo", so360: "360 Search", searxng: "SearXNG", exa: "Exa", tavily: "Tavily", firecrawl: "Firecrawl", parallel: "Parallel" };

/** A side conversation is forked from a main session and kept out of the left sidebar. */
type SideChat = { id: string; parentId: string; title: string; createdAt: string; updatedAt: string; messages: ChatMessage[]; forkCount?: number; deliverables?: Deliverable[] };
const SIDECHAT_STORE_KEY = "hymnix.sidechats.v1";
const SIDE_CHAT_EXCLUDED_TOOLS = new Set<string>();
function readSideChats(): SideChat[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDECHAT_STORE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((row) => row && typeof row.id === "string" && typeof row.parentId === "string" && Array.isArray(row.messages))
      .map((row) => ({
        ...row,
        deliverables: normalizeDeliverables(row.deliverables),
        messages: row.messages
          .filter((message: unknown) => {
            if (!message || typeof message !== "object") return false;
            const item = message as { role?: unknown; content?: unknown; error?: unknown };
            return (item.role === "user" || item.role === "assistant") && (Boolean(item.content) || Boolean(item.error));
          })
          .map((message: Record<string, unknown>) => { const { images: _images, ...rest } = message; return rest; }),
      }))
      .filter((row) => Array.isArray(row.messages) && row.messages.length > 0)
      .slice(0, 50) as SideChat[];
  } catch { return []; }
}

/**
 * The three upstream dialects, in the order the settings page lists them. `note`
 * is an i18n key so the explanation stays bilingual; `base` and `model` are the
 * defaults written the first time someone picks the protocol.
 */
const PROVIDER_PRESETS: Array<{ kind: ProviderKind; label: string; base: string; model: string; note: string; keyHint: string }> = [
  { kind: "openai", label: "OpenAI compatible", base: "https://api.openai.com", model: "gpt-4o-mini", keyHint: "API key", note: "Any endpoint that serves chat completions: OpenAI, DeepSeek, Moonshot, OpenRouter." },
  { kind: "anthropic", label: "Anthropic (Claude Code)", base: "https://api.anthropic.com", model: "claude-sonnet-4-5", keyHint: "API key", note: "The Messages API Claude Code speaks: x-api-key, anthropic-version, content blocks." },
  { kind: "ollama", label: "Ollama (native)", base: "http://127.0.0.1:11434", model: "", keyHint: "Not needed", note: "The daemon's own POST /api/chat. Tool calls arrive structured, so the plan loop and approvals work; no key required." },
  { kind: "openclaw", label: "OpenClaw", base: "http://127.0.0.1:18789", model: "openclaw/default", keyHint: "Gateway token", note: "OpenClaw gateway on your machine; the model field addresses an agent, not a model id." },
];

function normalizeProviderKind(value: unknown): ProviderKind {
  const text = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (text === "anthropic" || text === "claude" || text === "claudecode") return "anthropic";
  if (text === "openclaw" || text === "claw") return "openclaw";
  return "openai";
}
function providerPreset(kind: ProviderKind) { return PROVIDER_PRESETS.find((item) => item.kind === kind) || PROVIDER_PRESETS[0]; }

function relativeTime(iso?: string): string {
  if (!iso) return "";
  const value = new Date(iso).getTime();
  if (Number.isNaN(value)) return "";
  const minutes = Math.round((Date.now() - value) / 60000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return tf("{n} min", { n: String(minutes) });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return tf("{n} h", { n: String(hours) });
  return tf("{n} d", { n: String(Math.round(hours / 24)) });
}
function stamp(): string { return new Date().toISOString(); }
function formatDuration(seconds: number | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${r}s`;
  if (m) return `${m}m ${r}s`;
  return `${r}s`;
}

type Attachment = { id: string; name: string; size: number; kind: "text" | "image" | "file"; text?: string; dataUrl?: string };

function optionalBool(key: string, fallback = false): boolean {
  try { const value = localStorage.getItem(key); return value == null ? fallback : value === "1"; } catch { return fallback; }
}

type SavedHost = { url: string; name: string; at: string };

function readSavedHosts(): SavedHost[] {
  try {
    const parsed = JSON.parse(localStorage.getItem("hymnix.hosts") || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.url === "string").slice(0, 12) : [];
  } catch { return []; }
}

function catalogEntry(name: string) {
  return MODEL_CATALOG.find((item) => item.name === name || item.name === name.replace(/:latest$/, "")) || MODEL_CATALOG.find((item) => item.name + ":latest" === name);
}
function catalogSizeGb(name: string): number | null {
  const entry = catalogEntry(name);
  return entry ? entry.downloadGb : null;
}
/** Local models known to take pictures from the offline catalog get the real pixels.
 *  Unknown local tags try them too and fall back to names if the runtime refuses. */
function localModelSeesImages(name: string): boolean {
  const entry = catalogEntry(name);
  return !entry || entry.use === "Vision";
}

type ModelDownload = {
  requestId: string;
  model: string;
  phase: "downloading" | "pausing" | "paused" | "cancelling" | "complete" | "cancelled" | "failed";
  status?: string;
  completed?: number;
  total?: number;
  bytesPerSecond?: number;
  error?: string;
};

function downloadStage(status?: string): string {
  if (status?.startsWith("verifying")) return t("Verifying download");
  if (status?.startsWith("writing") || status?.startsWith("removing") || status === "success") return t("Finalizing download");
  if (status?.startsWith("pulling") && status !== "pulling manifest") return t("Downloading model layers");
  return t("Preparing download");
}

function ModelDownloadFooter({ download, lang, remote, onPause, onResume, onCancel, onDismiss }: {
  download: ModelDownload; lang: Lang; remote: boolean;
  onPause: () => void; onResume: () => void; onCancel: () => void; onDismiss: () => void;
}) {
  const paused = download.phase === "paused";
  const active = download.phase === "downloading" || download.phase === "pausing" || download.phase === "cancelling";
  const title = tf({
    downloading: "Downloading {model}", cancelling: "Cancelling download: {model}",
    pausing: "Pausing download: {model}", paused: "Download paused: {model}",
    complete: "Download complete: {model}", cancelled: "Download cancelled: {model}", failed: "Download failed: {model}",
  }[download.phase], { model: download.model });
  const total = download.total;
  const completed = download.completed;
  const percent = completed != null && total != null && total > 0 ? Math.floor(100 * completed / total) : undefined;
  const rate = download.bytesPerSecond;
  return <footer className="model-download" data-phase={download.phase}>
    <div className="model-download-heading">
      <strong role="status">{title}</strong>
      {download.phase === "downloading" && <button type="button" className="btn" onClick={onPause}>{t("Pause download")}</button>}
      {paused && <button type="button" className="btn primary" onClick={onResume} disabled={remote}>{t("Resume download")}</button>}
      {active || paused
        ? <button type="button" className="btn" onClick={onCancel} disabled={active && download.phase !== "downloading"}>{t("Cancel download")}</button>
        : <button type="button" className="btn" onClick={onDismiss} aria-label={t("Dismiss download notice")}>{t("Close")}</button>}
    </div>
    {(active || paused) && <>
      <progress className="model-download-meter" aria-label={t("Model layer download progress")} max={100} value={percent} />
      <div className="model-download-details">
        <span>{paused ? t(remote ? "Switch to local mode to download models." : "Resume uses available cached layers.") : downloadStage(download.status)}</span>
        <span className="model-download-metrics">
          {percent != null && total != null && completed != null && <>{percent}% · {downloadBytes(completed, lang)} / {downloadBytes(total, lang)}</>}
          {download.phase === "downloading" && rate != null && <>{percent != null && " · "}{tf("{size}/s", { size: downloadBytes(rate, lang) })}</>}
        </span>
      </div>
    </>}
    {download.error && <p className="model-download-error" role="alert">{download.error}</p>}
  </footer>;
}

function readTheme(): string {
  return readStoredTheme();
}

/** Local wall-clock stamp for the terminal header; ISO/UTC made the machine look wrong. */
function localStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate())
    + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds());
}

function newSessionId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `chat-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function readChatSessions(): LocalChatSession[] {
  try {
    const current = localStorage.getItem("hymnix.chat.sessions.v2");
    if (current) {
      const parsed = JSON.parse(current);
      if (Array.isArray(parsed)) return parsed.filter((item) => item && typeof item.id === "string" && Array.isArray(item.messages)).slice(0, 200);
    }
    const legacy = JSON.parse(localStorage.getItem("hymnix.chat.saved") || "null");
    if (legacy && Array.isArray(legacy.messages)) {
      const at = typeof legacy.at === "string" ? legacy.at : new Date().toISOString();
      return [{ id: String(legacy.id || newSessionId()), name: String(legacy.name || "Untitled session"), createdAt: at, updatedAt: at, count: legacy.messages.length, model: String(legacy.model || ""), draft: "", messages: legacy.messages, pinned: false }];
    }
  } catch { /* ignore unreadable legacy data */ }
  return [];
}

function conversationTitle(messages: Message[], fallback: string): string {
  const first = messages.find((message) => message.role === "user")?.content?.trim();
  return first ? first.replace(/\s+/g, " ").slice(0, 48) : fallback;
}

/** Write the conversations; false means the browser refused (storage is full). */
function writeChatSessions(sessions: LocalChatSession[]): boolean {
  try {
    const ordered = [...sessions].sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.movedAt || b.createdAt).localeCompare(String(a.movedAt || a.createdAt))).slice(0, 200);
    // Pixels stay in the running app's savedSessions for follow-ups and session switching,
    // but never go into localStorage: six normalized screenshots would blow its quota and
    // take every conversation down with them. The saved copy keeps the [Image: name]
    // markers and file text; like tool-produced images, the bytes live for this run only.
    const storedMessages = (messages: Message[]): Message[] => messages.map((item) => {
      if (!item.images?.length) return item;
      const { images: _pixelsForThisRunOnly, ...rest } = item;
      return rest;
    });
    const persisted = ordered.map((item) => ({ ...item, messages: storedMessages(item.messages) }));
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify(persisted));
    localStorage.setItem("hymnix.chat.history", JSON.stringify(persisted.map(({ id, name, updatedAt, count, model }) => ({ id, name, at: updatedAt, count, model }))));
    const latest = persisted[0];
    if (latest) localStorage.setItem("hymnix.chat.saved", JSON.stringify({ id: latest.id, name: latest.name, at: latest.updatedAt, model: latest.model, messages: latest.messages }));
    else localStorage.removeItem("hymnix.chat.saved");
    return true;
  } catch {
    // In-memory sessions keep working, but the next launch will not have this turn.
    // The caller says so out loud instead of losing the work quietly.
    return false;
  }
}

const WEEKDAY_KEYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** One stable sentence per automation error code. */
function automationErrorText(code?: string): string {
  if (code === "title_required") return "Give the task a name";
  if (code === "prompt_required") return "Write the prompt this task should send";
  if (code === "not_future") return "Pick a time in the future";
  if (code === "frequency_too_high") return "The shortest interval is one minute";
  if (code === "too_many_tasks") return "Too many tasks; remove one first";
  if (code === "invalid_rule") return "That schedule is not valid";
  if (code === "too_far") return "That date is more than five years away";
  return "Could not save the task";
}

function App() {
  const initialSessionsRef = useRef<LocalChatSession[] | null>(null);
  if (initialSessionsRef.current === null) initialSessionsRef.current = readChatSessions();
  // The conversation the app opens is decided once. Every boot state reads from this
  // ref; letting one of them fall back to "the first session" while another opened
  // the remembered one wrote one conversation's transcript into the other.
  const bootSessionRef = useRef<{ id: string; session: LocalChatSession | null } | null>(null);
  if (bootSessionRef.current === null) {
    const sessions = initialSessionsRef.current || [];
    const id = lastSessionId(window.localStorage, sessions) || sessions[0]?.id || newSessionId();
    bootSessionRef.current = { id, session: sessions.find((row) => row.id === id) || null };
  }
  const [state, setState] = useState("connecting");
  const [active, setActive] = useState("Chat");
  // Any page opened from another page needs a way back. Keep the trail in a ref
  // so going back never pushes itself onto the stack again.
  const navTrailRef = useRef<string[]>([]);
  const activeRef = useRef("Chat");
  const goingBackRef = useRef(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [lang, setLangState] = useState<Lang>(getLang());
  const [theme, setThemeState] = useState<string>(readTheme);
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>(readStoredMode);
  const [workspace, setWorkspace] = useState("Default workspace");
  const [savedSessions, setSavedSessions] = useState<LocalChatSession[]>(() => initialSessionsRef.current || []);
  const [currentSessionId, setCurrentSessionId] = useState(() => bootSessionRef.current!.id);
  const [sessionName, setSessionName] = useState(() => bootSessionRef.current?.session?.name || t("New chat"));
  // Claude-style layout: the conversation owns the width, settings are a toggle.
  // The right-hand inspector is gone: model and reasoning live in the composer,
  // telemetry in the status bar and the Context tab.
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => { try { return localStorage.getItem("hymnix.sidebar.collapsed") === "1"; } catch { return false; } });
  const [historyQuery, setHistoryQuery] = useState("");
  const [contextFilter, setContextFilter] = useState<"all" | "7d" | "30d">("all");
  const [contextQuery, setContextQuery] = useState("");
  const [sideChats, setSideChats] = useState<SideChat[]>(() => readSideChats());
  const [activeSideChatId, setActiveSideChatId] = useState<string | null>(null);
  const [sideDraft, setSideDraft] = useState("");
  const [sideBusy, setSideBusy] = useState(false);
  const sideComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const sideMessagesRef = useRef<HTMLDivElement | null>(null);
  const createSideChatRef = useRef<() => void>(() => undefined);
  const sideRequestRef = useRef<string | null>(null);
  const sideActiveRef = useRef<{ sideId: string; parentId: string; requestId: string; assistantId: string } | null>(null);
  const sideTurnMockRef = useRef<Array<{ text: string; calls: ToolCallPart[] }> | null>(null);
  const [sideSelection, setSideSelection] = useState<{ text: string; x: number; y: number } | null>(null);
  const activeSideChat = sideChats.find((row) => row.id === activeSideChatId && row.parentId === currentSessionId) || null;
  const parentSideChats = sideChats.filter((row) => row.parentId === currentSessionId);
  /** Right-click menu on a history row: the row itself is a button, so the menu is positioned from the pointer. */
  const [historyMenu, setHistoryMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // The context menu had no way out except a click on the backdrop: no Escape, no
  // wheel, no window blur. Keyboard users were stuck and a scroll left it floating.
  useEffect(() => {
    if (!historyMenu) return;
    const close = () => setHistoryMenu(null);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", close, { passive: true });
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [historyMenu]);
  const [modelsTab, setModelsTab] = useState<"Installed" | "Discover" | "Downloads">("Installed");

  const [settingsSection, setSettingsSection] = useState("General");
  const [settingsFilter, setSettingsFilter] = useState("");
  const settingsContentRef = useRef<HTMLDivElement | null>(null);
  const settingsSearchRef = useRef<HTMLInputElement | null>(null);
  const [terminalFilter, setTerminalFilter] = useState("All");
  const [terminalSearch, setTerminalSearch] = useState("");
  const [monitorAutoRefresh, setMonitorAutoRefresh] = useState(false);
  const [toast, setToast] = useState<{ message: string; action?: string; undo?: () => void } | null>(null);
const [rewindPrompt, setRewindPrompt] = useState<{ index: number; messageId?: string; text: string; workspace?: string; preview: RewindPreview | null; busy?: boolean } | null>(null);
const [rewindPickerOpen, setRewindPickerOpen] = useState(false);
  /** Installed skills, offered in the slash menu next to the built-in commands. */
  const [skillSlash, setSkillSlash] = useState<Array<{ name: string; detail: string; insert: string }>>([]);
  /** A full store is announced once, not on every keystroke that fails to save. */
  const storageWarnedRef = useRef(false);
  function warnStorageFull(): void {
    if (storageWarnedRef.current) return;
    storageWarnedRef.current = true;
    setToast({ message: t("Storage is full, so this conversation is not being saved. Export it and delete old conversations.") });
    window.setTimeout(() => setToast(null), 14000);
  }
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteCursor, setPaletteCursor] = useState(0);
  useEffect(() => { if (paletteOpen) setPaletteCursor(0); }, [paletteOpen]);
  const [renamingSession, setRenamingSession] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [clearAllConfirm, setClearAllConfirm] = useState(false);
  const [modelDeleteTarget, setModelDeleteTarget] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => { try { return localStorage.getItem("hymnix.reduceMotion") === "1"; } catch { return false; } });
  const [density, setDensity] = useState<"comfortable" | "compact">(() => { try { return localStorage.getItem("hymnix.density") === "compact" ? "compact" : "comfortable"; } catch { return "comfortable"; } });
  const [textScale, setTextScale] = useState<number>(() => { try { return Math.min(150, Math.max(90, Number(localStorage.getItem("hymnix.textScale") || 100))); } catch { return 100; } });
  const [softenAccent, setSoftenAccent] = useState<boolean>(() => { try { return localStorage.getItem("hymnix.softenAccent") === "1"; } catch { return false; } });
  const [enterSwaps, setEnterSwaps] = useState<boolean>(() => optionalBool("hymnix.enterSwaps"));
  const [webOpen, setWebOpen] = useState(false);
  const [webUrl, setWebUrl] = useState("");
  const [webBusy, setWebBusy] = useState(false);
  const [webError, setWebError] = useState("");
  const [webPreview, setWebPreview] = useState<{ body: string; truncated: boolean; title?: string } | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [systemPrompt, setSystemPrompt] = useState<string>(() => { try { return localStorage.getItem("hymnix.systemPrompt") || ""; } catch { return ""; } });
  const [restartKeys, setRestartKeys] = useState<string[]>([]);
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [stopShareConfirm, setStopShareConfirm] = useState(false);
  const [rememberClose, setRememberClose] = useState(true);
  const [hostClients, setHostClients] = useState<any[]>([]);
  const [unloadTarget, setUnloadTarget] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [savedHosts, setSavedHosts] = useState<SavedHost[]>(readSavedHosts);
  const [shareTest, setShareTest] = useState<{ state: "idle" | "testing" | "ok" | "fail"; message: string; category?: string }>({ state: "idle", message: "" });
  const [updateState, setUpdateState] = useState<{ status: "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "installing" | "error" | "unsupported"; title: string; detail: string; url: string }>({ status: "idle", title: "", detail: "", url: "" });
  // ---- Codex-style shell state -------------------------------------------
  /** What the user picked before connecting to a host, so it can be restored. */
  const surfaceBeforeRemoteRef = useRef<"ai" | "orbit" | null>(null);
  /** Live value for probe hooks, which are created once and would otherwise read a stale closure. */
  const surfaceRef = useRef<"ai" | "orbit">("ai");
  const [surface, setSurface] = useState<"ai" | "orbit">(() => { try { return localStorage.getItem("hymnix.surface") === "orbit" ? "orbit" : "ai"; } catch { return "ai"; } });
  const [productMenuOpen, setProductMenuOpen] = useState(false);
  const [topMenuOpen, setTopMenuOpen] = useState<string | null>(null);
  const [chatTab, setChatTab] = useState<"chat" | "context" | "trace" | "plan">("chat");
  // ---- plan / evidence -----------------------------------------------------
  const [plan, setPlan] = useState<PlanState | null>(() => loadPlan(window.localStorage, bootSessionRef.current?.id || ""));
  const planRef = useRef<PlanState | null>(null);
  /** Dev hook: a probe reads the exact tool list the model is offered. */
  const toolSpecsRef = useRef<Array<{ function: { name: string } }>>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [openStepId, setOpenStepId] = useState<string | null>(null);
  const [loopState, setLoopState] = useState<{ round: number; waitingFor: string } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  // ---- approvals -----------------------------------------------------------
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [approvalsTab, setApprovalsTab] = useState<"pending" | "decided">("pending");
  const [approvalsArchive, setApprovalsArchive] = useState<ApprovalArchiveRow[]>(() => readJsonArray<ApprovalArchiveRow>(APPROVAL_ARCHIVE_KEY));
  const [alwaysAllow, setAlwaysAllow] = useState<string[]>(() => readJsonArray<string>(ALWAYS_ALLOW_KEY));
  const [approvalsSelected, setApprovalsSelected] = useState<string[]>([]);
  const [approvalsExpanded, setApprovalsExpanded] = useState<string | null>(null);
  const [approvalsRiskFirst, setApprovalsRiskFirst] = useState(true);
  const sessionAllowRef = useRef<Set<string>>(new Set());
  const [sessionAllow, setSessionAllow] = useState<string[]>([]);
  const approvalWaiters = useRef(new Map<string, (outcome: { decision: "approve" | "deny"; result?: unknown }) => void>());
  /** Verdicts for tools that run in this process, so no gateway request exists. */
  const localApprovalResolvers = useRef(new Map<string, (approved: boolean) => void>());
  const approvalsCount = useRef(0);
  // ---- jobs ----------------------------------------------------------------
  const [jobs, setJobs] = useState<import("../shared/protocol").JobView[]>([]);
  const [jobFilter, setJobFilter] = useState<"all" | "running" | "finished">("all");
  const [jobSelected, setJobSelected] = useState("");
  const [jobCommand, setJobCommand] = useState("");
  const [jobBusy, setJobBusy] = useState(false);
  // ---- goal (persistent objective for this conversation) --------------------
  const [agents, setAgents] = useState<AgentMap>(emptyAgents());
  const agentsRef = useRef<AgentMap>({});
  agentsRef.current = agents;
  const [goal, setGoal] = useState<Goal | null>(null);
  const goalRef = useRef<Goal | null>(null);
  goalRef.current = goal;
  const wasGeneratingRef = useRef(false);
  // ---- automation (scheduled prompts) --------------------------------------
  const [automationTasks, setAutomationTasks] = useState<import("../shared/protocol").AutomationTask[]>([]);
  const [automationForm, setAutomationForm] = useState<null | {
    id: string; title: string; prompt: string;
    kind: "daily" | "weekly" | "every" | "at" | "cron" | "rrule";
    time: string; weekdays: number[]; minutes: number; atLocal: string; expression: string; rruleText: string;
    target: "session" | "new_once" | "new";
    cwd: string; dirty: boolean; conflict: boolean; baseline: number;
  }>(null);
  const [automationFilter, setAutomationFilter] = useState<"active" | "paused" | "ended" | "all">("active");
  const [automationQuery, setAutomationQuery] = useState("");
  const [automationSelected, setAutomationSelected] = useState<string | null>(null);
  const [automationTab, setAutomationTab] = useState<"rules" | "records">("rules");
  const [automationMenuOpen, setAutomationMenuOpen] = useState(false);
  const [automationError, setAutomationError] = useState("");
  const [receiptsFor, setReceiptsFor] = useState<string | null>(null);
  const currentSessionIdRef = useRef(currentSessionId);
  currentSessionIdRef.current = currentSessionId;
  // The fire handler runs once, so it must not close over the first render's list:
  // a task bound to a conversation created later would never find it.
  const savedSessionsRef = useRef(savedSessions);
  savedSessionsRef.current = savedSessions;
  const openSessionRef = useRef<(id: string) => void>(() => undefined);
  // ask_user_question: the model blocks here until the user answers or skips.
  const [askOpen, setAskOpen] = useState<AskQuestion[] | null>(null);
  const [askPicked, setAskPicked] = useState<Record<string, string[]>>({});
  const [askCustom, setAskCustom] = useState<Record<string, string>>({});
  const askResolver = useRef<((answers: ReturnType<typeof buildAnswers>) => void) | null>(null);
  /** The deadline for the current question, and whether it fired instead of the user. */
  const askTimerRef = useRef<number | null>(null);
  const askTimedOutRef = useRef(false);
  /** The questions of the open dialog: a timer must answer them even before state commits. */
  const askQuestionsRef = useRef<ReturnType<typeof normalizeQuestions>>([]);
  /** One in-flight delegated completion per agent, so wait and interrupt have a target. */
  const agentRunsRef = useRef(new Map<string, { requestId: string; said: string; run: Promise<{ ok: boolean; text?: string; error?: string }> }>());
  /** Images a tool just produced, attached to the next round so the model can see them. */
  const toolImagesRef = useRef<Array<{ mime: string; data: string; name: string }>>([]);
  /** Tool calls a run_code program is waiting on. */
  const runCallsRef = useRef<(call: { id: number; name: string; args: unknown }) => void>(() => undefined);
  // present: files the model declared finished, shown above the composer.
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  // ---- shortcuts -----------------------------------------------------------
  const [shortcutOverrides, setShortcutOverrides] = useState<ShortcutOverrides>(readShortcuts);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutError, setShortcutError] = useState("");
  const shortcuts = useMemo(() => resolveShortcuts(DEFAULT_SHORTCUTS, shortcutOverrides, PLATFORM), [shortcutOverrides]);
  const shortcutFor = (id: string) => shortcuts.find((command) => command.id === id)?.binding || null;
  const pressed = (id: string, event: KeyboardEvent) => matchesBinding(shortcutFor(id), event, PLATFORM);
  const [modelsSection, setModelsSection] = useState<"local" | "api" | "remote">("local");
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [activeProviderId, setActiveProviderId] = useState("");
  const [providersBusy, setProvidersBusy] = useState(false);
  const [providerError, setProviderError] = useState("");
  const [toolPolicy, setToolPolicy] = useState<"read" | "workspace" | "full">("workspace");
  const [policyMenu, setPolicyMenu] = useState(false);
  // Widening the tool policy, or auto-approving a whole tool, is a consent
  // decision, not a toggle: both go through a dialog that names the blast radius.
  const [policyConfirm, setPolicyConfirm] = useState<null | { next: "read" | "workspace" | "full" }>(null);
  const [alwaysAllowConfirm, setAlwaysAllowConfirm] = useState<null | { tool: string; id: string }>(null);
  const [answering, setAnswering] = useState<string[]>([]);
  const [codeSymbol, setCodeSymbol] = useState("");
  const [codePath, setCodePath] = useState("");
  const [codeResult, setCodeResult] = useState<null | { kind: "definition" | "references" | "outline"; root?: string; rows: { label: string; preview: string }[]; error?: string }>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  // A named agent is "running" only while its send is in flight; the panel shows
  // that count the way DSH's subagent section does.
  const [subagentRunning, setSubagentRunning] = useState<string[]>([]);
  // Each section can be folded away; the panel is long once jobs and agents pile up.
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("hymnix.panel.collapsed.v1");
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, boolean> : {};
    } catch { return {}; }
  });
  function sectionFold(key: string) {
    const isCollapsed = Boolean(collapsedSections[key]);
    return <button type="button" className="link-button section-fold" aria-expanded={!isCollapsed} aria-label={t(isCollapsed ? "Expand section" : "Collapse section")} onClick={() => toggleSection(key)}>{isCollapsed ? "▸" : "▾"}</button>;
  }
  function toggleSection(key: string): void {
    setCollapsedSections((current) => {
      const next = { ...current, [key]: !current[key] };
      try { localStorage.setItem("hymnix.panel.collapsed.v1", JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }
  const [subagentsExpanded, setSubagentsExpanded] = useState(() => { try { return localStorage.getItem("hymnix.panel.subagents.v1") === "1"; } catch { return false; } });
  const [sessionPanelOpen, setSessionPanelOpen] = useState(false);
  const [panelOrder, setPanelOrder] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("hymnix.panel.order.v1") || "null");
      if (Array.isArray(saved) && saved.length) return saved.filter((key) => ["environment", "subagents", "jobs"].includes(String(key)));
    } catch { /* fall through */ }
    return ["environment", "subagents", "jobs"];
  });
  const [draggingSection, setDraggingSection] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);
  const [subagentView, setSubagentView] = useState<string | null>(null);
  const [subagentDraft, setSubagentDraft] = useState("");
  const sessionPanelToggleRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const [expandedAgents, setExpandedAgents] = useState<string[]>([]);
  const sessionPanelRef = useRef<HTMLElement | null>(null);
  const sessionPanelBodyRef = useRef<HTMLDivElement | null>(null);
  const panelScrollTimer = useRef(0);
  // Put the panel back where it was: on the next frame so the sections exist.
  useEffect(() => {
    if (!sessionPanelOpen) return;
    const body = sessionPanelBodyRef.current;
    if (!body) return;
    let saved = 0;
    try { saved = Number(localStorage.getItem("hymnix.panel.scroll.v1")) || 0; } catch { saved = 0; }
    if (!saved) return;
    const frame = window.requestAnimationFrame(() => {
      const live = sessionPanelBodyRef.current;
      if (live) live.scrollTop = Math.min(saved, Math.max(0, live.scrollHeight - live.clientHeight));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sessionPanelOpen]);
  const answeringRef = useRef<Set<string>>(new Set());
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);
  /** Where the knob sits while the pointer is down; cleared on release so it snaps to the level. */
  /** The knob's position while the pointer is down; null means it rests on its level. */
  const [effortPos, setEffortPos] = useState<number | null>(null);
  const [modelPopover, setModelPopover] = useState<"closed" | "root" | "models">("closed");
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false);
  const sessionSearchRef = useRef<HTMLInputElement | null>(null);
  const [changelog, setChangelog] = useState<Array<{ version: string; date: string; latest: boolean; headline: string; sections: Array<{ title: string; items: Array<{ label: string; text: string }> }> }>>([]);
  const [todayUsage, setTodayUsage] = useState<{ messages: number; tokens: number }>({ messages: 0, tokens: 0 });
  const [modelQuery, setModelQuery] = useState("");
  const [providerForm, setProviderForm] = useState<null | {
    id: string; label: string; kind: string; base_url: string; api_key: string; models: string[];
    max_effort: boolean; agent_id: string; max_tokens: number;
    tab: "catalog" | "custom"; catalogId: string; modelDraft: string;
    probeBusy: "" | "probe" | "models"; probeMessage: string; probeKind: "" | "ok" | "error";
  }>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const transport = useRef<{ startedAt: number; chars: number; reasoningStartedAt: number | null; reasoningMs: number }>({ startedAt: 0, chars: 0, reasoningStartedAt: null, reasoningMs: 0 });
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dropActive, setDropActive] = useState(false);
  const terminalSearchRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"local" | "remote">("local");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteKey, setRemoteKey] = useState("");
  const [startupNote, setStartupNote] = useState("");
  const [role, setRole] = useState<"host" | "guest">("host");
  const [serverBase, setServerBase] = useState("http://127.0.0.1:11435");
  const [gatewayBase, setGatewayBase] = useState("http://127.0.0.1:11435");
  const [hostName, setHostName] = useState("");
  const [hostPassword, setHostPassword] = useState("");
  const [tunnelUrl, setTunnelUrl] = useState("");
  const [tunnelState, setTunnelState] = useState("off");
  const [tunnelLog, setTunnelLog] = useState<string[]>([]);
  const tunnelLogRef = useRef<string[]>([]);
  const [guestName, setGuestName] = useState("");
  const [guestPassword, setGuestPassword] = useState("");
  const [netBusy, setNetBusy] = useState(false);
  const [effort, setEffort] = useState("medium");
  // One page, two jobs: a plain conversation, or a coding session that leans on
  // the workspace. The mode only changes the system prompt, so every existing
  // control (attachments, slash commands, stop, terminal) keeps working.
  const [composerMode, setComposerMode] = useState<"chat" | "code">("chat");
  const [uiSettings, setUiSettings] = useState(DEFAULT_UI_SETTINGS);
  const [searchTests, setSearchTests] = useState<Record<string, { ok: boolean; ms: number; hits: number; error?: string }>>({});
  const [searchTesting, setSearchTesting] = useState(false);
  const [sub2apiState, setSub2apiState] = useState<Sub2apiClientState | null>(null);
  const [sub2apiBase, setSub2apiBase] = useState("https://sub.svpai.net");
  const [sub2apiEmail, setSub2apiEmail] = useState("");
  const [sub2apiPassword, setSub2apiPassword] = useState("");
  const [sub2apiCode, setSub2apiCode] = useState("");
  const [sub2apiModels, setSub2apiModels] = useState<Sub2apiModel[]>([]);
  const [sub2apiNotice, setSub2apiNotice] = useState("");
  const [sub2apiBusy, setSub2apiBusy] = useState(false);
  const [sub2apiBalance, setSub2apiBalance] = useState<string>("");
  const [imageGenPrompt, setImageGenPrompt] = useState("");
  const [imageGenSize, setImageGenSize] = useState("1024x1024");
  const [imageGenCount, setImageGenCount] = useState(1);
  const [imageGenBusy, setImageGenBusy] = useState(false);
  const [imageGenImages, setImageGenImages] = useState<Array<{ url?: string; dataUrl?: string; path?: string }>>([]);
  const [imageGenNotice, setImageGenNotice] = useState("");
  const [imageGenReferences, setImageGenReferences] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const imageGenRefInputRef = useRef<HTMLInputElement | null>(null);
  const [videoGenPrompt, setVideoGenPrompt] = useState("");
  const [videoGenDuration, setVideoGenDuration] = useState(5);
  const [videoGenAspect, setVideoGenAspect] = useState("16:9");
  const [videoGenBusy, setVideoGenBusy] = useState(false);
  const [videoGenUrl, setVideoGenUrl] = useState("");
  const [videoGenNotice, setVideoGenNotice] = useState("");
  const [videoGenFirstFrame, setVideoGenFirstFrame] = useState<{ name: string; dataUrl: string } | null>(null);
  const [videoGenLastFrame, setVideoGenLastFrame] = useState<{ name: string; dataUrl: string } | null>(null);
  const videoFirstInputRef = useRef<HTMLInputElement | null>(null);
  const videoLastInputRef = useRef<HTMLInputElement | null>(null);
  const [officePreviewOpen, setOfficePreviewOpen] = useState(false);
  const [officePreviewBusy, setOfficePreviewBusy] = useState(false);
  const [officePreviewPath, setOfficePreviewPath] = useState("");
  const [officePreviewData, setOfficePreviewData] = useState<OfficePreviewResult | null>(null);
  const [officePreviewError, setOfficePreviewError] = useState("");
  const [memoryNotes, setMemoryNotes] = useState<{ id: string; text: string; at: number }[]>([]);
  const [hookInfo, setHookInfo] = useState<{ enabled: boolean; hooks: unknown[]; error?: string }>({ enabled: false, hooks: [] });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [stars, setStars] = useState<number | null>(null);
  const [source, setSource] = useState<"local" | "cloud">("local");
  const [cloudBase, setCloudBase] = useState("");
  const [cloudModel, setCloudModel] = useState("");
  const [cloudKey, setCloudKey] = useState("");
  const [cloudMasked, setCloudMasked] = useState("");
  const [cloudStatus, setCloudStatus] = useState("");
  // Which wire protocol the remote provider speaks. The chat pipeline stays the
  // same; only the adapter in the main process changes.
  const [providerKind, setProviderKind] = useState<ProviderKind>("openai");
  const [agentId, setAgentId] = useState("");
  const [providerMaxTokens, setProviderMaxTokens] = useState(0);
  const [providerModels, setProviderModels] = useState<string[]>([]);
  const [providerBusy, setProviderBusy] = useState(false);
  const sessions = savedSessions.map(({ id, name, updatedAt, createdAt, movedAt, count, model, pinned }) => ({ id, name, at: updatedAt, orderAt: movedAt || createdAt, count, model, pinned }));
  const todayKey = new Date().toDateString();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = yesterday.toDateString();
  const pinnedSessions = sessions.filter((item) => item.pinned);
  const todaySessions = sessions.filter((item) => !item.pinned && new Date(item.at).toDateString() === todayKey);
  const yesterdaySessions = sessions.filter((item) => !item.pinned && new Date(item.at).toDateString() === yesterdayKey);
  const olderSessions = sessions.filter((item) => !item.pinned && new Date(item.at).toDateString() !== todayKey && new Date(item.at).toDateString() !== yesterdayKey);
  const [stats, setStats] = useState<{ gpu: number | null; vramUsed: number | null; vramTotal: number | null; ramUsed: number; ramTotal: number; ai: number | null } | null>(null);
  const [netError, setNetError] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [adminKey, setAdminKey] = useState("");
  const [diskFree, setDiskFree] = useState<number | null>(null);
  const [paths, setPaths] = useState<{ cache: string; cacheDefault: string; appData: string; workspace: string } | null>(null);

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState(() => bootSessionRef.current?.session?.model || "");
  // A price is a decision only a person can make; until it is set, no cost shows.
  const [pricePerMillion, setPricePerMillion] = useState(() => readPricePerMillion(window.localStorage));
  const selectedLocalModel = models.find((item) => item.name === model);
  const [modelBusy, setModelBusy] = useState("");
  const [download, setDownload] = useState<ModelDownload | null>(null);
  const downloadRequest = useRef<string | null>(null);
  const downloadStop = useRef<"pause" | "cancel" | null>(null);
  const pausedModel = useRef<string | null>(null);
  const downloadOccupied = download != null && ["downloading", "pausing", "paused", "cancelling"].includes(download.phase);
  const [pullName, setPullName] = useState("");
  const [modelNote, setModelNote] = useState("");
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilters>(DEFAULT_CATALOG_FILTERS);

  const [draft, setDraft] = useState(() => bootSessionRef.current?.session?.draft || "");
  const [editingMessageIndex, setEditingMessageIndex] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      if (localStorage.getItem("hymnix.demo") === "1") {
        localStorage.removeItem("hymnix.demo");
        const tick = String.fromCharCode(96);
        const fence = tick + tick + tick;
        return [
          { role: "user", content: "Give me a short Python example.", at: "12:02" },
          { role: "assistant", content: "**Working with paths**\n- Uses " + tick + "pathlib" + tick + "\n- Runs as-is\n\n" + fence + "python\nfrom pathlib import Path\nprint(Path.cwd())\n" + fence + "\nDocs: https://python.org", at: "12:02" },
          { role: "user", content: "How does long text wrap inside a bubble?", at: "12:03" },
          { role: "assistant", content: "This is a longer demo paragraph used to check left alignment, the maximum bubble width and multi-line wrapping inside the assistant card.", at: "12:03" }
        ] as Message[];
      }
    } catch { /* ignore */ }
    return bootSessionRef.current?.session?.messages || [];
  });
  const [error, setError] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const requestRef = useRef<string | null>(null);
  const [followSignal, setFollowSignal] = useState(0);

  const [health, setHealth] = useState<GatewayHealth | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const [ollamaBusy, setOllamaBusy] = useState(false);
  const [ollamaError, setOllamaError] = useState("");
  const healthRequest = useRef(0);
  const modelRequest = useRef(0);
  const lastHealth = useRef<GatewayHealth | null>(null);
  const [filesRoot, setFilesRoot] = useState("");
  const [fileEntries, setFileEntries] = useState<any[]>([]);
  const [fileQuery, setFileQuery] = useState("");
  const [fileHits, setFileHits] = useState<any[]>([]);
  const [fileText, setFileText] = useState("");
  const [filesBusy, setFilesBusy] = useState(false);
  const [filesError, setFilesError] = useState("");
  const [tools, setTools] = useState<ToolInfo[]>([]);
  /** The same list as a ref: the tool loop must see a reload's result inside the turn. */
  const toolsRef = useRef<ToolInfo[]>([]);
  const [toolsBusy, setToolsBusy] = useState(false);
  const [toolsError, setToolsError] = useState("");
  const [plugins, setPlugins] = useState<PluginDescriptor[]>([]);
  const [pluginsBusy, setPluginsBusy] = useState(false);
  const [pluginsError, setPluginsError] = useState("");
  const [pluginActionBusy, setPluginActionBusy] = useState("");
  const [pluginDeleteTarget, setPluginDeleteTarget] = useState<PluginDescriptor | null>(null);
  const [selectedTool, setSelectedTool] = useState("");
  const [toolCall, setToolCall] = useState<ToolResult>({ status: "idle", message: "" });
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [approvalsBusy, setApprovalsBusy] = useState(false);
  const [approvalsError, setApprovalsError] = useState("");
  const pendingApprovals = useMemo(() => {
    const list = approvals.slice();
    if (approvalsRiskFirst) list.sort((left, right) => riskRank(right.risk) - riskRank(left.risk) || left.createdAt.localeCompare(right.createdAt));
    return list;
  }, [approvals, approvalsRiskFirst]);
  const runningJobs = useMemo(() => activeJobCount(jobs), [jobs]);
  const planStatsNow = useMemo(() => planStats(plan), [plan]);
  const visibleJobs = useMemo(() => filterJobs(sortJobs(jobs), jobFilter), [jobs, jobFilter]);
  const selectedJob = useMemo(() => jobs.find((job) => job.id === jobSelected) || visibleJobs[0] || null, [jobs, jobSelected, visibleJobs]);

  const [history, setHistory] = useState<any[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [statusData, setStatusData] = useState<any>(null);
  const [statusError, setStatusError] = useState("");
  const [logItems, setLogItems] = useState<any[]>([]);
  const [logError, setLogError] = useState("");

  const [termCmd, setTermCmd] = useState("");
  const [termEntries, setTermEntries] = useState<Entry[]>([]);
  /** "command" is the original line console; "shell" is a real PTY. The page around both is unchanged. */
  const [termMode, setTermMode] = useState<"command" | "shell">("command");
  const [ptySession, setPtySession] = useState<string | null>(null);
  const [bridgeConnection, setBridgeConnection] = useState<{ endpoint: string; token: string } | null>(null);
  const [bridgeReplies, setBridgeReplies] = useState<TerminalBridgeReply[]>([]);
  const bridgeBusy = useRef(false);
  const [termBusy, setTermBusy] = useState(false);
  const [terminalProfileRequest, setTerminalProfileRequest] = useState("");
  const termId = useRef("");
  const termHistory = useRef<string[]>([]);
  const termCursor = useRef(0);

  async function loadTools(): Promise<ToolInfo[]> {
    setToolsBusy(true); setToolsError("");
    try {
      const result = await window.hymnix.tools.list();
      toolsRef.current = result.tools;
      setTools(result.tools);
      return result.tools;
    } catch (reason) {
      setTools([]);
      setToolsError(reason instanceof Error ? reason.message : String(reason));
      return [];
    } finally {
      setToolsBusy(false);
    }
  }
  async function loadPlugins(): Promise<void> {
    setPluginsBusy(true); setPluginsError("");
    try {
      const result = await window.hymnix.plugins.list();
      if (!result.ok || !Array.isArray(result.plugins)) throw new Error(t("Plugin response was invalid"));
      const valid = result.plugins.every((item) => item && typeof item.id === "string" && typeof item.name === "string" &&
        typeof item.version === "string" && typeof item.apiVersion === "string" && typeof item.author === "string" && typeof item.description === "string" &&
        Array.isArray(item.permissions) && item.permissions.every((value) => typeof value === "string") &&
        Array.isArray(item.granted) && item.granted.every((value) => typeof value === "string") &&
        Array.isArray(item.capabilities) && item.capabilities.every((value) => typeof value === "string") &&
        typeof item.enabled === "boolean" && typeof item.loaded === "boolean" && typeof item.source === "string" && typeof item.error === "string");
      if (!valid) throw new Error(t("Plugin response was invalid"));
      setPlugins(result.plugins);
    } catch (reason) {
      setPlugins([]);
      setPluginsError(reason instanceof Error ? reason.message : String(reason));
    } finally { setPluginsBusy(false); }
  }
  async function installPlugin(): Promise<void> {
    setPluginsError(""); setPluginActionBusy("install");
    try {
      const result = await window.hymnix.plugins.install();
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || t("Plugin installation failed"));
      await loadPlugins();
      setToast({ message: t("Plugin installed disabled; review its permissions before enabling." ) });
    } catch (reason) { setPluginsError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPluginActionBusy(""); }
  }
  async function changePlugin(action: "grant" | "revoke" | "enable" | "disable" | "load" | "unload" | "reload", id: string, permission?: string): Promise<void> {
    setPluginsError(""); setPluginActionBusy(id);
    try {
      const result = await window.hymnix.plugins.action({ action, id, ...(permission ? { permission } : {}) });
      if (!result.ok) throw new Error(result.detail || result.error || t("Plugin action failed"));
      await loadPlugins();
      setToast({ message: t(action === "enable" ? "Plugin enabled" : action === "disable" ? "Plugin disabled" : action === "grant" ? "Permission granted" : action === "revoke" ? "Permission revoked; plugin stopped." : "Plugin updated") });
    } catch (reason) { setPluginsError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPluginActionBusy(""); }
  }
  async function uninstallPlugin(): Promise<void> {
    const target = pluginDeleteTarget;
    if (!target) return;
    setPluginDeleteTarget(null); setPluginsError(""); setPluginActionBusy(target.id);
    try {
      const result = await window.hymnix.plugins.action({ action: "uninstall", id: target.id });
      if (!result.ok) throw new Error(result.error || t("Plugin uninstall failed"));
      await loadPlugins();
      setToast({ message: t("Plugin uninstalled") });
    } catch (reason) { setPluginsError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPluginActionBusy(""); }
  }
  /**
   * Switching product mode. A shared session is the host's compute and the guest's
   * computer, so it only makes sense as Orbit: AI is the plain chat surface and has
   * nothing to act on. The switch is refused here, not only greyed out in the menu.
   */
  function chooseSurface(next: "ai" | "orbit"): void {
    if (next === "ai" && remoteActive()) return;
    setSurface(next);
    if (next === "ai") setChatTab("chat");
  }

function remoteActive(): boolean { return mode === "remote" && !!serverBase.trim(); }
  async function invokeSelectedTool(): Promise<void> {
    const args = selectedTool ? SAFE_TOOL_PRESETS[selectedTool] : undefined;
    if (!selectedTool || !args) { setToolCall({ status: "error", message: t("Select a safe tool first") }); return; }
    setToolCall({ status: "running", message: t("Running safe tool...") });
    try {
      const result = await window.hymnix.tools.call({ requestId: crypto.randomUUID(), tool: selectedTool, args });
      if (result.approval_required) {
        setToolCall({ status: "approval", message: t("Approval required"), value: result.approval_required });
        await refreshApprovals();
      } else if (result.ok) {
        setToolCall({ status: "success", message: t("Tool completed"), value: result.result });
      } else {
        setToolCall({ status: "error", message: result.error?.message || t("Tool failed") });
      }
    } catch (reason) { setToolCall({ status: "error", message: reason instanceof Error ? reason.message : String(reason) }); }
  }
  async function refreshApprovals(): Promise<void> {
    setApprovalsBusy(true); setApprovalsError("");
    try {
      const result = await window.hymnix.tools.pending();
      const list = result.approvals || [];
      // Local approvals never reach the gateway, so a refresh must not drop them.
      setApprovals((current) => list.concat(current.filter((row) => row.id.startsWith("local-") && !list.some((item) => item.id === row.id))));
      // A request that arrives while the window is in the background is the one
      // case where an OS notification beats the badge.
      if (list.length > approvalsCount.current && !document.hasFocus()) {
        void window.hymnix.system.notify({ title: t("Approval needed"), body: tf("{count} tool calls are waiting for you", { count: String(list.length) }) });
      }
      approvalsCount.current = list.length;
    } catch (reason) { setApprovalsError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setApprovalsBusy(false); }
  }
  /** Keep a decided request so the "processed" list can explain what happened. */
  function archiveApproval(record: ApprovalRecord, decided: "approved" | "denied"): void {
    setApprovalsArchive((current) => {
      const next = [{ ...record, decided, decidedAt: Date.now() }, ...current.filter((row) => row.id !== record.id)].slice(0, MAX_APPROVAL_ARCHIVE);
      writeJsonArray(APPROVAL_ARCHIVE_KEY, next);
      return next;
    });
  }
  /** Turning an automatic approval off is immediate; turning it on is a dialog. */
  function forgetAlwaysAllow(tool: string): void {
    setAlwaysAllowFor(tool, false);
  }
  /** Persist one tool-wide automatic approval (only called after the risk dialog). */
  /** Persist one tool-wide approval. Adding and removing are separate on purpose. */
  function setAlwaysAllowFor(tool: string, allowed: boolean): void {
    setAlwaysAllow((current) => {
      const next = allowed
        ? (current.includes(tool) ? current : current.concat([tool]))
        : current.filter((item) => item !== tool);
      writeJsonArray(ALWAYS_ALLOW_KEY, next);
      return next;
    });
  }
  /**
   * Approve or deny one request. Returns the tool result when the gateway ran
   * the call as part of the approval, so a waiting tool loop continues with the
   * real answer instead of calling the tool again.
   */
  async function decideApproval(id: string, decision: "approve" | "deny"): Promise<{ ok: boolean; result?: unknown; error?: string }> {
    if (answeringRef.current.has(id)) return { ok: false, error: "in_flight" };
    answeringRef.current.add(id);
    setAnswering((current) => current.concat([id]));
    const record = approvals.find((item) => item.id === id);
    const waiter = approvalWaiters.current.get(id);
    setApprovalsBusy(true); setApprovalsError("");
    try {
      // Local approvals never reach the gateway; answer them here, inside the try,
      // so the shared cleanup in finally still clears answering/busy.
      const localResolve = localApprovalResolvers.current.get(id);
      if (localResolve) {
        localApprovalResolvers.current.delete(id);
        setApprovals((current) => current.filter((item) => item.id !== id));
        setApprovalsSelected((current) => current.filter((row) => row !== id));
        if (approvals.filter((item) => item.id !== id).length === 0) setApprovalsOpen(false);
        if (record) archiveApproval(record, decision === "approve" ? "approved" : "denied");
        localResolve(decision === "approve");
        setToolCall({ status: decision === "approve" ? "success" : "error", message: decision === "approve" ? t("Approved") : t("Denied") });
        return { ok: true };
      }
      const result = decision === "approve" ? await window.hymnix.tools.approve(id) : await window.hymnix.tools.deny(id);
      if (!result.ok) throw new Error(result.error?.message || t("Approval decision failed"));
      setApprovals((current) => current.filter((item) => item.id !== id));
      setApprovalsSelected((current) => current.filter((row) => row !== id));
      if (approvals.filter((item) => item.id !== id).length === 0) setApprovalsOpen(false);
      if (record) archiveApproval(record, decision === "approve" ? "approved" : "denied");
      if (waiter) { approvalWaiters.current.delete(id); waiter({ decision, result: result.result }); }
      setToolCall({ status: decision === "approve" ? "success" : "error", message: decision === "approve" ? t("Approved") : t("Denied") });
      return { ok: true, result: result.result };
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setApprovalsError(message);
      if (waiter) { approvalWaiters.current.delete(id); waiter({ decision: "deny" }); }
      return { ok: false, error: message };
    } finally {
      answeringRef.current.delete(id);
      setAnswering((current) => current.filter((row) => row !== id));
      setApprovalsBusy(false);
    }
  }
  function toggleApprovalSelection(id: string): void {
    setApprovalsSelected((current) => current.includes(id) ? current.filter((row) => row !== id) : current.concat([id]));
  }
  /**
   * Allow this tool for the rest of the session AND answer the row the user is
   * looking at; the old version only flipped the flag and left the request to
   * expire, which read as a broken button.
   */
  function toggleSessionAllow(tool: string, id?: string): void {
    const next = new Set(sessionAllowRef.current);
    if (next.has(tool)) next.delete(tool); else next.add(tool);
    sessionAllowRef.current = next;
    setSessionAllow([...next]);
    if (id && next.has(tool)) void decideApproval(id, "approve");
  }
  /** Batch decision: the selection, or every pending row when nothing is ticked. */
  async function decideApprovals(decision: "approve" | "deny"): Promise<void> {
    // An empty selection must not widen into "approve everything": the button
    // says "selected", and the dangerous calls are the ones nobody ticked.
    const ids = approvalsSelected.slice();
    if (!ids.length) return;
    for (const id of ids) await decideApproval(id, decision);
    setApprovalsSelected([]);
  }
  /** Wait for a human verdict on one request, or an auto-allow that skips it. */
  /**
   * Ask the human about work that happens in this process.
   *
   * The gateway owns approvals for gateway tools; a job started from here has no
   * gateway request, so the record is built locally and answered through the same
   * drawer. Nothing is executed until this resolves true.
   */
  /** Close the question dialog and hand the verdict back to the waiting turn. */
  function finishAsk(skipped: boolean): void {
    const questions = askQuestionsRef.current.length ? askQuestionsRef.current : (askOpen || []);
    askQuestionsRef.current = [];
    const answers = skipped ? questions.map((item) => ({ id: item.id, selected: [] as string[] })) : buildAnswers(questions, askPicked, askCustom);
    const resolve = askResolver.current;
    askResolver.current = null;
    if (askTimerRef.current != null) { window.clearTimeout(askTimerRef.current); askTimerRef.current = null; }
    setAskOpen(null); setAskPicked({}); setAskCustom({});
    resolve?.(answers);
  }

  // Escape dismisses a question the way the backdrop does: skipped, not answered. A
  // dialog that only responds to a mouse leaves the keyboard with no way out.
  useEffect(() => {
    if (!askOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finishAsk(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [askOpen]);

  // Approval cards are shown and archived, so a key or a password must not travel
  // through them in clear text. The gateway already redacts; this is the local half.
  function redactApprovalArgs(args: Record<string, unknown>): Record<string, unknown> {
    const secret = /pass(word)?|token|secret|api[_-]?key|authorization|cookie/i;
    const walk = (value: unknown, depth: number): unknown => {
      if (depth > 4) return "[deep]";
      if (Array.isArray(value)) return value.slice(0, 20).map((item) => walk(item, depth + 1));
      if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
          out[key] = secret.test(key) ? "[redacted]" : walk(item, depth + 1);
        }
        return out;
      }
      if (typeof value === "string" && value.length > 300) return value.slice(0, 300) + "…";
      return value;
    };
    return walk(args, 0) as Record<string, unknown>;
  }

  function requestLocalApproval(tool: string, args: Record<string, unknown>, reasons: string[]): Promise<boolean> {
    // The card offered "always allow" and "allow for this session" but the local path
    // never read them, so the switch did nothing. Honour both before asking.
    if (alwaysAllow.includes(tool) || sessionAllowRef.current.has(tool)) return Promise.resolve(true);
    const id = "local-" + crypto.randomUUID();
    const record: ApprovalRecord = {
      id, requestId: id, tool, argsRedacted: redactApprovalArgs(args), risk: "danger", reasons,
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 55_000).toISOString(),
    };
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (!localApprovalResolvers.current.has(id)) return;
        localApprovalResolvers.current.delete(id);
        setApprovals((current) => current.filter((row) => row.id !== id));
        resolve(false);
      }, 300_000);
      localApprovalResolvers.current.set(id, (approved) => { window.clearTimeout(timer); resolve(approved); });
      setApprovals((current) => current.concat([record]));
      setApprovalsOpen(true);
      setApprovalsTab("pending");
    });
  }

  async function waitForApproval(record: ApprovalRecord): Promise<{ decision: "approve" | "deny"; result?: unknown }> {
    const auto = alwaysAllow.includes(record.tool) || sessionAllowRef.current.has(record.tool);
    if (auto) {
      const outcome = await decideApproval(record.id, "approve");
      return { decision: outcome.ok ? "approve" : "deny", result: outcome.result };
    }
    setApprovalsOpen(true); setApprovalsTab("pending");
    return new Promise((resolve) => {
      // The gateway expires a request after 60 seconds. Waiting forever would
      // leave the turn — and the composer — stuck behind a row that is gone.
      const timer = window.setTimeout(() => {
        if (!approvalWaiters.current.has(record.id)) return;
        approvalWaiters.current.delete(record.id);
        setApprovalsError(t("The request expired before you decided"));
        setApprovals((current) => current.filter((row) => row.id !== record.id));
        resolve({ decision: "deny" });
      }, 55_000);
      approvalWaiters.current.set(record.id, (outcome) => { window.clearTimeout(timer); resolve(outcome); });
      void refreshApprovals();
    });
  }
  function updatePlan(next: PlanState | null): void { planRef.current = next; setPlan(next); }
  // The plan belongs to the conversation and outlives the window: the Plan tab is
  // the record of what this turn set out to do, so a restart must not wipe it. One
  // effect owns every write, so what is on screen and what is on disk cannot drift.
  // A plan whose taskId names another conversation is never written under this one.
  useEffect(() => {
    if (!currentSessionId) return;
    if (!plan) { forgetPlan(window.localStorage, currentSessionId); return; }
    if (plan.taskId && plan.taskId !== currentSessionId) return;
    savePlan(window.localStorage, currentSessionId, plan);
  }, [plan, currentSessionId]);
  /** Record one piece of work and attach it to the step that was running. */
  function recordEvidence(input: { kind: Evidence["kind"]; title: string; detail: string; status?: Evidence["status"]; durationMs?: number | null; stepId?: string | null }): Evidence {
    const row: Evidence = { id: "ev-" + crypto.randomUUID().slice(0, 8), kind: input.kind, title: input.title, detail: input.detail, at: Date.now(), durationMs: input.durationMs ?? null, status: input.status || "ok" };
    setEvidence((current) => current.concat([row]).slice(-MAX_EVIDENCE));
    const base = planRef.current;
    if (base) {
      const target = input.stepId === undefined ? (activeStep(base)?.id ?? null) : input.stepId;
      if (target) updatePlan(attachEvidence(base, target, row.id));
    }
    return row;
  }
  /** The schemas the model is offered, from one tool list. */
  function specsFor(list: ToolInfo[]) {
    // MCP tools are named by their server at connect time, so the fixed whitelist
    // cannot list them; the prefix is the contract and the name is still the identity.
    const advertised = list.filter((item) => ADVERTISED_TOOLS.has(item.name) || item.name.startsWith("mcp__")).map((item) => ({ type: "function" as const, function: { name: item.name, description: item.description, parameters: item.schema } }));
    return [TODO_TOOL_SPEC, SUBAGENT_TOOL_SPEC, AGENT_SPAWN_SPEC, AGENT_SEND_SPEC, AGENT_LIST_SPEC, AGENT_CLOSE_SPEC, CODE_OUTLINE_SPEC, CODE_DEFINITION_SPEC, CODE_REFERENCES_SPEC, GOAL_TOOL_SPEC, GOAL_READ_SPEC, SKILL_LIST_SPEC, SKILL_LOAD_SPEC, RUN_CODE_SPEC, LSP_SPEC, READ_IMAGE_SPEC, WORKTREE_LIST_SPEC, WORKTREE_CREATE_SPEC, WORKTREE_REMOVE_SPEC, LIST_SESSION_SPEC, SESSION_SEARCH_SPEC, AGENT_WAIT_SPEC, AGENT_INTERRUPT_SPEC, AGENT_FANOUT_SPEC, ASK_USER_SPEC, PRESENT_SPEC, WEB_SEARCH_SPEC, MULTI_SEARCH_SPEC, JOB_START_SPEC, JOB_LIST_SPEC, JOB_OUTPUT_SPEC, JOB_KILL_SPEC, ...advertised];
  }
  const toolSpecs = useMemo(() => specsFor(tools), [tools]);
  useEffect(() => { toolSpecsRef.current = toolSpecs; }, [toolSpecs]);
  useEffect(() => { toolsRef.current = tools; }, [tools]);
  /**
   * Some local models cannot emit structured tool_calls and answer with the call
   * as plain JSON text instead (qwen2.5-coder does exactly this through Ollama).
   * Accept that shape when the whole reply is one object naming an advertised
   * tool, so the plan loop and the approval queue stay usable with them.
   */
  function parseTextToolCall(text: string, specs: unknown[] | undefined): ToolCallPart | null {
    const trimmed = text.trim();
    if (trimmed.length > 8000) return null;
    // Either the whole reply is the call, or the call is one object inside a
    // short sentence ("... {\"name\": ...} 完成。"), which local models also do.
    const candidate = trimmed.startsWith("{") && trimmed.endsWith("}")
      ? trimmed
      : (() => { const start = trimmed.indexOf("{"); const end = trimmed.lastIndexOf("}"); return start >= 0 && end > start ? trimmed.slice(start, end + 1) : ""; })();
    if (!candidate) return null;
    const allowed = new Set<string>();
    for (const spec of specs || []) {
      const fn = (spec as { function?: { name?: unknown } }).function;
      if (fn && typeof fn.name === "string") allowed.add(fn.name);
    }
    try {
      const parsed = JSON.parse(candidate) as { name?: unknown; tool?: unknown; arguments?: unknown; parameters?: unknown };
      const name = typeof parsed.name === "string" ? parsed.name : typeof parsed.tool === "string" ? parsed.tool : "";
      if (!name || !allowed.has(name)) return null;
      const rawArgs = parsed.arguments ?? parsed.parameters ?? {};
      if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) return null;
      return { id: "text-" + crypto.randomUUID().slice(0, 8), name, arguments: JSON.stringify(rawArgs) };
    } catch { return null; }
  }
  /** One model turn: streams text into the open bubble and collects tool calls. */
  async function streamTurnFor(
    wire: WireMessage[], requestId: string, specs: unknown[] | undefined,
    hooks: { isActive: () => boolean; onText: (content: string, thinking: string) => void },
  ): Promise<{ text: string; calls: ToolCallPart[] }> {
    const cloudMode = source === "cloud";
    const chatBase = cloudMode ? cloudBase.trim() : (remoteActive() ? serverBase.trim() : gatewayBase);
    const chatKey = cloudMode ? cloudKey.trim() : (remoteActive() ? apiKey.trim() : "");
    const chatModel = cloudMode ? (cloudModel.trim() || model) : model;
    const collector = createToolCallCollector();
    let text = "";
    // One turn is retried only if it failed before showing anything: a stream that
    // already painted half an answer cannot be replayed without duplicating it.
    let produced = false;
    for (let attempt = 0; ; attempt += 1) {
      produced = false;
      try {
        await window.hymnix.gateway.streamChat({
          requestId, baseUrl: chatBase, apiKey: chatKey, model: chatModel, reasoningEffort: effort,
          target: cloudMode ? "cloud" : (remoteActive() ? "remote" : "local"),
          kind: cloudMode ? providerKind : "openai", agentId: cloudMode ? agentId.trim() : "",
          maxTokens: cloudMode ? providerMaxTokens : 0, messages: wire as never,
          ...(specs && specs.length ? { tools: specs as never } : {}),
          onDelta: (part: any) => {
            if (!hooks.isActive()) return;
            const choice = part?.choices?.[0] || {};
            const delta = choice.delta || {};
            // Fragments may be keyed by index or id, and the arguments may already be
            // parsed; the collector normalises all of that.
            collector.push(delta.tool_calls);
            const content = delta.content || "";
            const thinking = delta.reasoning_content || delta.reasoning || "";
            // A frame that only names the role is not an answer: it must not stop a retry,
            // or a 429 before the first token would still kill the turn.
            if (content || thinking || (Array.isArray(delta.tool_calls) && delta.tool_calls.length)) produced = true;
            if (!content && !thinking) return;
            text += content;
            hooks.onText(content, thinking);
          },
        });
        return { text, calls: collector.calls(() => "call_" + crypto.randomUUID().slice(0, 8)) };
      } catch (reason) {
        const plan = shouldRetryStream({ error: reason instanceof Error ? reason.message : String(reason), attempt, produced });
        // Half an answer on screen must not be replayed, and a rejected request must
        // not be repeated: only a clean, transient failure is worth another try.
        if (!plan.retry) throw reason;
        await wait(plan.delayMs);
        // Stop means stop: a cancel during backoff must not fire another request.
        if (!hooks.isActive()) throw new Error("cancelled");
      }
    }
  }
  /** Main-chat adapter around the shared streaming turn used by side chats too. */
  async function streamTurn(wire: WireMessage[], requestId: string, specs: unknown[] | undefined): Promise<{ text: string; calls: ToolCallPart[] }> {
    return streamTurnFor(wire, requestId, specs, {
      isActive: () => requestRef.current === requestId,
      onText: (content, thinking) => {
        if (thinking && transport.current.reasoningStartedAt == null) transport.current.reasoningStartedAt = performance.now();
        transport.current.chars += content.length + thinking.length;
        setMessages((current) => current.map((item, index) => index === current.length - 1 ? { ...item, content: item.content + content, reasoning: (item.reasoning || "") + thinking } : item));
      },
    });
  }
  /** Execute one tool call: the plan channel locally, everything else through the gateway. */
  /**
   * Trim a tool result without breaking its JSON: arrays are cut, never the
   * serialised text, because slicing the string produced unparsable output.
   */
  function trimResult(value: unknown, budget: number): unknown {
    const text = JSON.stringify(value ?? null);
    if (text.length <= budget) return value;
    const rows = Array.isArray((value as { results?: unknown[] })?.results) ? (value as { results: unknown[] }).results : null;
    if (rows) return { ...(value as Record<string, unknown>), results: rows.slice(0, Math.max(1, Math.floor(rows.length / 2))), truncated: true };
    if (Array.isArray(value)) return { results: value.slice(0, Math.max(1, Math.floor(value.length / 2))), truncated: true };
    return { value: String(text).slice(0, budget), truncated: true };
  }

  /** Start one agent turn without waiting for it: concurrency is the point. */
  function startAgentRun(name: string, said: string): { requestId: string; promise: Promise<{ ok: boolean; text?: string; error?: string }> } {
    const agent = Object.prototype.hasOwnProperty.call(agentsRef.current, name) ? agentsRef.current[name] : undefined;
    const cloudTurn = source === "cloud";
    const base = cloudTurn ? cloudBase.trim() : (remoteActive() ? serverBase.trim() : gatewayBase);
    const key = cloudTurn ? cloudKey.trim() : (remoteActive() ? apiKey.trim() : "");
    const turnModel = cloudTurn ? (cloudModel.trim() || model) : model;
    const requestId = "agent-" + crypto.randomUUID();
    const history = agent ? wireMessages(agent).concat([{ role: "user", content: said }]) : [{ role: "user", content: said }];
    setSubagentRunning((current) => current.includes(name) ? current : current.concat([name]));
    const callOnce = () => window.hymnix.gateway.complete({
      requestId, baseUrl: base, apiKey: key, model: turnModel,
      target: cloudTurn ? "cloud" : (remoteActive() ? "remote" : "local"),
      kind: cloudTurn ? providerKind : "openai",
      agentId: cloudTurn ? agentId.trim() : "",
      maxTokens: cloudTurn ? providerMaxTokens : 0,
      messages: history,
    }).catch((reason: unknown) => ({ ok: false, error: String(reason) } as { ok: boolean; text?: string; error?: string }));
    // A rate-limited or dropped call is tried again after a short pause; a rejected
    // one is not, because the server already said no on purpose.
    const promise = (async () => {
      for (let attempt = 0; ; attempt += 1) {
        const reply = await callOnce();
        if (reply.ok) return reply;
        const plan = retryPlan({ error: reply.error, attempt });
        if (!plan.retry) return reply;
        await wait(plan.delayMs);
      if (requestRef.current !== requestId) return reply;
      }
    })();
    agentRunsRef.current.set(name, { requestId, said, run: promise });
    void promise.then((reply) => {
      agentRunsRef.current.delete(name);
      setSubagentRunning((current) => current.filter((item) => item !== name));
      const updated = appendExchange(agentsRef.current, name, said, reply);
      if (!("error" in updated)) { agentsRef.current = updated.agents || {}; setAgents(agentsRef.current); }
      recordEvidence({ kind: "tool", title: "agent.send " + name, detail: (reply.text || reply.error || "").slice(0, 140), status: reply.ok ? "ok" : "error", durationMs: null });
    });
    return { requestId, promise };
  }

  async function runToolCall(call: ToolCallPart, round: number, context?: { origin?: string; isActive?: () => boolean; toolImages?: Array<{ mime: string; data: string; name: string }>; todo?: { id: string; get: () => PlanState | null; set: (next: PlanState | null) => void }; goal?: { id: string; get: () => Goal | null; set: (next: Goal | null) => void }; present?: { get: () => Deliverable[]; set: (next: Deliverable[]) => void } }): Promise<string> {
    const started = performance.now();
    if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
    let args: ToolArgs = {};
    if (call.arguments.trim()) {
      try { args = JSON.parse(call.arguments) as ToolArgs; }
      catch {
        recordEvidence({ kind: "tool", title: call.name, detail: t("Arguments were not valid JSON"), status: "error", durationMs: 0 });
        return JSON.stringify({ ok: false, error: "invalid_json_arguments" });
      }
    }
    // Renderer-native tools return from this dispatcher before the general gate far
    // below, so a prompt-injected model could create or remove a worktree, or kill a
    // background job, with nobody asked. They are approved here, at the entrance,
    // before any branch runs.
    if (RENDERER_DANGER_TOOLS.has(call.name)) {
      const reasons: string[] = [];
      if (call.name === "worktree.create") reasons.push(t("Creates a git worktree and a branch outside the workspace folder"));
      if (call.name === "worktree.remove") reasons.push(t("Deletes a git worktree directory"));
      if (call.name === "job.kill") reasons.push(t("Stops a background job you started"));
      const approved = await requestLocalApproval(call.name, args as Record<string, unknown>, context?.origin ? [context.origin, ...reasons] : reasons);
      if (!approved) {
        recordEvidence({ kind: "approval", title: call.name, detail: t("You denied this call"), status: "denied", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: "denied_by_user" });
      }
      if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
    }
    if (call.name === "todo_write") {
      const todoStore = context?.todo;
      const next = applyTodos((todoStore ? todoStore.get() : planRef.current) || createPlan(todoStore ? todoStore.id : currentSessionId), args);
      if (todoStore) todoStore.set(next); else updatePlan(next);
      recordEvidence({ kind: "plan", title: t("Plan updated"), detail: next.steps.map((step) => step.intent).slice(0, 6).join(" · ") || t("No steps"), durationMs: Math.round(performance.now() - started) });
      // The list is normalised (blanks dropped, duplicates merged, 30 kept); saying so
      // is the difference between "your plan is 30 steps" and "your plan lost five".
      const diff = todosDiff(args);
      const notes = [
        diff.duplicates ? diff.duplicates + " duplicate step" + (diff.duplicates === 1 ? "" : "s") + " merged" : "",
        diff.blank ? diff.blank + " blank step" + (diff.blank === 1 ? "" : "s") + " ignored" : "",
        diff.over ? diff.over + " step" + (diff.over === 1 ? "" : "s") + " over the 30-step limit were not kept" : "",
      ].filter(Boolean);
      return JSON.stringify({ ok: true, steps: next.steps.length, given: diff.given, ...(notes.length ? { note: notes.join("; ") + "." } : {}) });
    }
    if (call.name === "goal.write") {
      const goalStore = context?.goal;
      const currentGoal = goalStore ? goalStore.get() : goalRef.current;
      const created = currentGoal ? { goal: currentGoal } : createGoal(String(args.objective || ""), Number(args.maxRounds) || 6);
      if ("error" in created) return JSON.stringify({ ok: false, error: created.error });
      const patched = applyGoalPatch(created.goal || null, args as Record<string, unknown>);
      if ("error" in patched) return JSON.stringify({ ok: false, error: patched.error });
      if (goalStore) goalStore.set(patched.goal || null);
      else { goalRef.current = patched.goal || null; setGoal(patched.goal || null); }
      recordEvidence({ kind: "plan", title: t("Goal updated"), detail: (patched.goal?.objective || "").slice(0, 140), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, goal: patched.goal });
    }
    if (call.name === "goal.read") return JSON.stringify({ ok: true, goal: context?.goal ? context.goal.get() : goalRef.current });
    if (call.name === "skill.list") {
      const listing = await window.hymnix.skills.list().catch((reason: unknown) => ({ ok: false, skills: [], error: String(reason) }));
      return JSON.stringify({ ok: listing.ok !== false, skills: (listing.skills || []).map((item) => ({ id: item.id, name: item.name, description: item.description })) });
    }
    if (call.name === "skill.load") {
      const loaded: { ok: boolean; id?: string; content?: string; error?: string } = await window.hymnix.skills.read(String(args.id || "")).catch((reason: unknown) => ({ ok: false, error: String(reason) }));
      if (!loaded.ok) return JSON.stringify({ ok: false, error: loaded.error || "not_found" });
      recordEvidence({ kind: "tool", title: "skill.load", detail: String(loaded.id || ""), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, id: loaded.id, content: loaded.content });
    }
    if (call.name === "run_code") {
      const code = String(args.code || "");
      if (!code.trim()) return JSON.stringify({ ok: false, error: "code_required" });
      // The whole program goes into the request: approving the first 600 characters
      // of a 20 000 character program is not consent to run the other 19 400.
      const codeLines = code.split(/\r?\n/).length;
      const runCodeReasons = [
        tf("Runs a {lines}-line Node.js program in a child process", { lines: String(codeLines) }),
        t("It can call your tools; each call goes through the usual approval check"),
        t("Node itself can touch the filesystem, which is why this needs a decision"),
      ];
      const approved = await requestLocalApproval("run_code", { code, lines: codeLines, characters: code.length }, context?.origin ? [context.origin, ...runCodeReasons] : runCodeReasons);
      if (!approved) {
        recordEvidence({ kind: "approval", title: "run_code", detail: String(args.code || "").slice(0, 120), status: "denied", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: "denied_by_user" });
      }
      if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
      const outcome = await window.hymnix.run.program({ code, timeoutMs: Number(args.timeoutMs) || 20_000 }).catch((reason: unknown) => ({ ok: false, value: undefined as unknown, error: String(reason), logs: [] as string[], calls: [] as string[], durationMs: 0 }));
      recordEvidence({ kind: "tool", title: "run_code", detail: String(outcome.error || "ok") + " · " + String((outcome.calls || []).length) + " calls", status: outcome.ok ? "ok" : "error", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: Boolean(outcome.ok), ...(outcome.ok ? { value: outcome.value } : { error: outcome.error }), logs: (outcome.logs || []).slice(-40), calls: outcome.calls || [], durationMs: outcome.durationMs });
    }
    if (call.name === "lsp") {
      const answer = await window.hymnix.lsp.query({
        operation: String(args.operation || "") as "definition" | "references" | "symbols" | "rename",
        file: String(args.file || ""),
        line: Number(args.line) || 1,
        character: Number(args.character) || 1,
        // A dry-run rename only means something with the name it would write.
        ...(String(args.operation || "") === "rename" ? { newName: String(args.newName || "") } : {}),
      }).catch((reason: unknown) => ({ ok: false, operation: undefined as string | undefined, server: undefined as string | undefined, error: String(reason) } as { ok: boolean; operation?: string; server?: string; error?: string; hint?: string; results?: Array<{ file: string; line: number; character: number }>; edits?: Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; oldText: string; newText: string }> }));
      if (!answer.ok) {
        recordEvidence({ kind: "tool", title: "lsp " + String(args.operation || ""), detail: String(answer.error || "failed"), status: "error", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: answer.error || "lsp_failed", ...(answer.hint ? { hint: answer.hint } : {}) });
      }
      recordEvidence({ kind: "tool", title: "lsp " + String(args.operation || ""), detail: String(args.file || "") + " → " + (answer.results || []).length, status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, operation: answer.operation, results: answer.results, edits: answer.edits, server: answer.server });
    }
    if (call.name === "read_image") {
      const image = await window.hymnix.files.image(String(args.path || "")).catch((reason: unknown) => ({ ok: false, mime: undefined as string | undefined, data: undefined as string | undefined, bytes: undefined as number | undefined, path: undefined as string | undefined, size: undefined as { width: number; height: number } | undefined, original: undefined as { width: number; height: number; bytes: number } | undefined, resized: undefined as { width: number; height: number } | undefined, error: String(reason) }));
      if (!image.ok || !image.data || !image.mime) return JSON.stringify({ ok: false, error: image.error || "image_unreadable" });
      const imageSink = context?.toolImages ?? toolImagesRef.current;
      imageSink.push({ mime: image.mime, data: image.data, name: String(args.path || "").slice(0, 120) });
      // A picture over the limits is scaled before it gets here; say so, because the
      // model is about to reason about coordinates in it.
      const shrink = image.resized && image.original
        ? " It was downscaled from " + image.original.width + "x" + image.original.height + " to " + image.resized.width + "x" + image.resized.height + " to keep the turn small."
        : "";
      recordEvidence({ kind: "tool", title: "read_image", detail: String(image.path || "").slice(0, 120) + (shrink ? " (downscaled)" : ""), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, path: image.path, mime: image.mime, bytes: image.bytes, ...(image.size ? { size: image.size } : {}), ...(image.resized ? { original: image.original, resized: image.resized } : {}), note: "The image is attached to your next turn." + shrink });
    }
    if (call.name === "worktree.list") {
      const listed = await window.hymnix.worktree.list().catch((reason: unknown) => ({ ok: false, worktrees: undefined as undefined | Array<{ path: string; branch: string; head: string; bare: boolean; current: boolean }>, error: String(reason) }));
      if (!listed.ok) return JSON.stringify({ ok: false, error: listed.error || "worktree_failed" });
      return JSON.stringify({ ok: true, worktrees: listed.worktrees });
    }
    if (call.name === "worktree.create") {
      const created = await window.hymnix.worktree.create({ name: String(args.name || ""), ...(args.from ? { from: String(args.from) } : {}) }).catch((reason: unknown) => ({ ok: false, path: undefined as string | undefined, branch: undefined as string | undefined, base: undefined as string | undefined, error: String(reason) }));
      if (!created.ok) return JSON.stringify({ ok: false, error: created.error || "worktree_failed" });
      recordEvidence({ kind: "tool", title: "worktree.create", detail: String(created.path || ""), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, path: created.path, branch: created.branch, base: created.base });
    }
    if (call.name === "worktree.remove") {
      const removed = await window.hymnix.worktree.remove({ path: String(args.path || "") }).catch((reason: unknown) => ({ ok: false, error: String(reason) as string | undefined }));
      if (!removed.ok) return JSON.stringify({ ok: false, error: removed.error || "worktree_failed" });
      return JSON.stringify({ ok: true });
    }
    if (call.name === "list_session") return JSON.stringify({ ok: true, ...listSessionsView(savedSessions, args) });
    if (call.name === "session_search") {
      const found = searchSessions(savedSessions, args);
      if (found.error) return JSON.stringify({ ok: false, error: found.error });
      recordEvidence({ kind: "tool", title: "session_search", detail: String(args.query || "").slice(0, 120) + " → " + found.total, status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, ...found });
    }
    if (call.name === "ask_user_question") {
      const questions = normalizeQuestions(args.questions);
      if (!questions.length) return JSON.stringify({ ok: false, error: "questions_required" });
      if (askResolver.current) return JSON.stringify({ ok: false, error: "ask_in_progress" });
      setAskPicked({}); setAskCustom({});
      // A question with no deadline can hold the turn until the app closes: an
      // overnight run waits for a person who is asleep. DSH's ask tool has a timed
      // mode for exactly this, and a timeout is never approval — the answers come
      // back empty and the model is told why.
      const requested = Number(args.timeout_s);
      const seconds = Number.isFinite(requested) && requested < 0 ? Number.POSITIVE_INFINITY : Math.min(Math.max(Number.isFinite(requested) ? requested : 300, 1), 3600);
      askTimedOutRef.current = false;
      askQuestionsRef.current = questions;
      const answers = await new Promise<ReturnType<typeof buildAnswers>>((resolve) => {
        askResolver.current = resolve;
        setAskOpen(questions);
        if (Number.isFinite(seconds)) {
          askTimerRef.current = window.setTimeout(() => {
            askTimedOutRef.current = true;
            finishAsk(true);
          }, seconds * 1000);
        }
      });
      const timedOut = askTimedOutRef.current;
      recordEvidence({ kind: "tool", title: "ask_user_question", detail: questions.map((item) => item.question).join(" · ").slice(0, 140) + (timedOut ? " (no answer in time)" : ""), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, answers, ...(timedOut ? { timed_out: true, note: "No answer arrived within " + seconds + "s, so the questions were skipped. A timeout is not consent: do not treat it as a yes." } : {}) });
    }
    if (call.name === "present") {
      const rows = normalizeDeliverables(args.files);
      if (!rows.length) return JSON.stringify({ ok: false, error: "files_required" });
      const checked: Array<{ path: string; description: string; ok: boolean; error?: string }> = [];
      for (const row of rows) {
        const stat = await window.hymnix.files.stat(row.path).catch((reason: unknown) => ({ ok: false, error: String(reason) } as { ok: boolean; error?: string }));
        checked.push({ ...row, ok: stat.ok !== false && (stat as { isDir?: boolean }).isDir !== true, ...(stat.ok === false ? { error: (stat as { error?: string }).error || "not_found" } : {}) });
      }
      const good = checked.filter((row) => row.ok).map(({ path, description }) => ({ path, description }));
      if (!good.length) return JSON.stringify({ ok: false, error: "files_not_found", files: checked.map((row) => ({ path: row.path, error: row.error })) });
      if (context?.present) {
        const prev = context.present.get();
        context.present.set(good.concat(prev.filter((row) => !good.some((item) => item.path === row.path))).slice(0, 4));
      } else {
        setDeliverables((current) => good.concat(current.filter((row) => !good.some((item) => item.path === row.path))).slice(0, 4));
      }
      recordEvidence({ kind: "tool", title: "present", detail: good.map((row) => row.path).join(", ").slice(0, 140), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, files: good, ...(good.length < checked.length ? { skipped: checked.filter((row) => !row.ok).map((row) => row.path) } : {}) });
    }
    if (call.name === "web.search") {
      const asked = String(args.provider || "auto");
      const provider = (["auto", "bing", "baidu", "ddg", "so360", "searxng", "exa", "tavily", "firecrawl", "parallel"] as string[]).includes(asked) ? asked as "auto" | "bing" | "baidu" | "ddg" | "so360" | "searxng" | "exa" | "tavily" | "firecrawl" | "parallel" : "auto";
      const found = await window.hymnix.web.search({
        query: String(args.query || ""),
        count: Number(args.count) || 8,
        provider,
      }).catch((reason: unknown) => ({ ok: false, provider: undefined as string | undefined, query: undefined as string | undefined, hits: [] as Array<{ title: string; url: string; snippet: string }>, error: String(reason), note: undefined as string | undefined, attempts: undefined as Array<{ engine: string; ok?: boolean; ms: number; error?: string; hits?: number }> | undefined }));
      if (!found.ok) {
        recordEvidence({ kind: "tool", title: "web.search", detail: String(found.error || "failed"), status: "error", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: found.error || "search_unavailable", ...(found.attempts?.length ? { attempts: found.attempts } : {}) });
      }
      recordEvidence({ kind: "tool", title: "web.search", detail: String(args.query || "").slice(0, 120), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, provider: found.provider, ...(found.note ? { note: found.note } : {}), ...(found.attempts?.length ? { attempts: found.attempts } : {}), query: found.query, hits: found.hits });
    }
    if (call.name === "multi_search") {
      const found = await window.hymnix.web.multiSearch({
        query: String(args.query || ""),
        count: Number(args.count) || 8,
        ...(Array.isArray(args.engines) ? { engines: args.engines.map(String) } : {}),
      }).catch((reason: unknown) => ({ ok: false, query: undefined as string | undefined, engines: [] as string[], hits: [] as Array<{ title: string; url: string; snippet: string; engines: string[] }>, results: [] as Array<{ engine: string; ok: boolean; ms: number; hits: number; error?: string }>, error: String(reason), note: undefined as string | undefined }));
      if (!found.ok) {
        recordEvidence({ kind: "tool", title: "multi_search", detail: String(found.error || "failed"), status: "error", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: found.error || "search_unavailable", ...(found.results?.length ? { results: found.results } : {}) });
      }
      recordEvidence({ kind: "tool", title: "multi_search", detail: String(args.query || "").slice(0, 120), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, query: found.query, engines: found.engines, hits: found.hits, results: (found.results || []).map((row) => ({ engine: row.engine, ok: row.ok, ms: row.ms, hits: row.hits, ...(row.error ? { error: row.error } : {}) })), ...(found.note ? { note: found.note } : {}) });
    }
    if (call.name === "job.start") {
      const command = String(args.command || "").trim();
      if (!command) return JSON.stringify({ ok: false, error: "command_required" });
      if (/[\r\n]/.test(command)) return JSON.stringify({ ok: false, error: "invalid_command" });
      const preApproved = alwaysAllow.includes("job.start") || sessionAllowRef.current.has("job.start");
      const jobReasons = [t("Runs a shell command that outlives this turn"), t("The process tree can be stopped from job.kill"), t("Output stays visible on the Jobs page")];
      const approved = preApproved || await requestLocalApproval("job.start", { command, cwd: String(args.cwd || "").slice(0, 300) }, context?.origin ? [context.origin, ...jobReasons] : jobReasons);
      if (!approved) {
        recordEvidence({ kind: "approval", title: "job.start", detail: command.slice(0, 120), status: "denied", durationMs: Math.round(performance.now() - started) });
        return JSON.stringify({ ok: false, error: "denied_by_user" });
      }
      if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
      const launched = await window.hymnix.jobs.start({ command, ...(args.title ? { title: String(args.title).slice(0, 120) } : {}), ...(args.cwd ? { cwd: String(args.cwd) } : {}) }).catch((reason: unknown) => ({ ok: false, error: String(reason) } as { ok: boolean; job?: JobView; error?: string }));
      if (!launched.ok || !launched.job) return JSON.stringify({ ok: false, error: launched.error || "start_failed" });
      recordEvidence({ kind: "tool", title: "job.start", detail: command.slice(0, 120), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, id: launched.job.id, status: launched.job.status });
    }
    if (call.name === "job.list") {
      const listing = await window.hymnix.jobs.list().catch((reason: unknown) => ({ ok: false, jobs: [] as JobView[], error: String(reason) }));
      if (listing.ok === false) return JSON.stringify({ ok: false, error: (listing as { error?: string }).error || "jobs_unavailable" });
      return JSON.stringify({ ok: true, ...jobForModel(listing.jobs || [], args) });
    }
    if (call.name === "job.output") {
      const wanted = String(args.id || "").trim();
      if (!wanted) return JSON.stringify({ ok: false, error: "id_required" });
      let job: JobView | undefined = (await window.hymnix.jobs.read(wanted).catch(() => ({ ok: false, job: undefined as JobView | undefined }))).job;
      if (!job) {
        const listing = await window.hymnix.jobs.list().catch(() => ({ ok: false, jobs: [] as JobView[] }));
        const found = findJob(listing.jobs || [], wanted);
        if ("error" in found) return JSON.stringify({ ok: false, error: found.error });
        job = found.job;
      }
      const slice = sliceJobOutput(job.output || "", { maxChars: Number(args.maxChars) || 8000, offset: Number(args.offset) });
      recordEvidence({ kind: "tool", title: "job.output", detail: job.title.slice(0, 100), status: "ok", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: true, id: job.id, title: job.title, status: job.status, exitCode: job.exitCode, elapsedMs: jobElapsed(job), total: slice.total, start: slice.start, end: slice.end, truncated: slice.truncated, output: slice.text });
    }
    if (call.name === "job.kill") {
      const listing = await window.hymnix.jobs.list().catch(() => ({ ok: false, jobs: [] as JobView[] }));
      const found = findJob(listing.jobs || [], String(args.id || ""));
      if ("error" in found) return JSON.stringify({ ok: false, error: found.error });
      if (found.job.status !== "running") return JSON.stringify({ ok: false, error: "not_running", id: found.job.id, status: found.job.status });
      const stopped = await window.hymnix.jobs.stop(found.job.id).catch((reason: unknown) => ({ ok: false, error: String(reason) }));
      recordEvidence({ kind: "tool", title: "job.kill", detail: found.job.title.slice(0, 100), status: stopped.ok ? "ok" : "error", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: Boolean(stopped.ok), id: found.job.id, ...(stopped.ok ? {} : { error: (stopped as { error?: string }).error || "kill_failed" }) });
    }
    if (call.name === "agent.spawn") {
      const spawned = spawnAgent(agentsRef.current, String(args.name || ""), String(args.system || ""), String(args.parent || ""));
      if ("error" in spawned) return JSON.stringify({ ok: false, error: spawned.error });
      agentsRef.current = spawned.agents || {};
      setAgents(agentsRef.current);
      return JSON.stringify({ ok: true, name: String(args.name || "").trim() });
    }
    if (call.name === "agent.send") {
      const name = String(args.name || "").trim();
      const agent = Object.prototype.hasOwnProperty.call(agentsRef.current, name) ? agentsRef.current[name] : undefined;
      if (!agent) return JSON.stringify({ ok: false, error: "no_agent" });
      if (agentRunsRef.current.has(name)) return JSON.stringify({ ok: false, error: "already_running", name });
      const said = String(args.message || "").slice(0, 8000);
      const { requestId } = startAgentRun(name, said);
      return JSON.stringify({ ok: true, name, status: "running", requestId });
    }
    if (call.name === "agent.fanout") {
      const planned = normalizeFanout(args.tasks, { maxParallel: Number(args.maxParallel) || 0 });
      if ("error" in planned) return JSON.stringify({ ok: false, error: planned.error, ...(planned.name ? { name: planned.name } : {}), ...(planned.limit ? { limit: planned.limit } : {}) });
      const tasks = planned.tasks || [];
      const system = String(args.system || "");
      for (const row of tasks) {
        if (agentRunsRef.current.has(row.name)) return JSON.stringify({ ok: false, error: "already_running", name: row.name });
      }
      for (const row of tasks) {
        if (Object.prototype.hasOwnProperty.call(agentsRef.current, row.name)) continue;
        const spawned = spawnAgent(agentsRef.current, row.name, system, "");
        if ("error" in spawned) return JSON.stringify({ ok: false, error: spawned.error, name: row.name });
        agentsRef.current = spawned.agents || {};
      }
      setAgents(agentsRef.current);
      const seconds = Math.min(Math.max(Number(args.waitSeconds) || 120, 1), 600);
      const deadline = Date.now() + seconds * 1000;
      const startedAt = Date.now();
      // Bounded by the window, and the request starts inside the window: sending all
      // eight first and only then slowing the waits would still be a burst at the model.
      const outcomes = await mapWithLimit(tasks, planned.maxParallel || 1, async (row) => {
        const run = startAgentRun(row.name, row.task);
        const remaining = Math.max(0, deadline - Date.now());
        const settled = await Promise.race([
          run.promise.then((reply) => ({ status: reply.ok ? "done" : "failed", text: reply.text || "", error: reply.error || "" })),
          new Promise<{ status: string; text: string; error: string }>((settle) => { const timer = window.setTimeout(() => settle({ status: "still_running", text: "", error: "wait_timeout" }), remaining); void run.promise.finally(() => window.clearTimeout(timer)); }),
        ]);
        return { name: row.name, ...settled };
      });
      return JSON.stringify({ ...summarizeFanout(outcomes), elapsedMs: Date.now() - startedAt, maxParallel: planned.maxParallel || 1 });
    }
    if (call.name === "agent.wait") {
      const names = Array.isArray(args.names) && args.names.length
        ? (args.names as unknown[]).map((item) => String(item).trim()).filter(Boolean)
        : [...agentRunsRef.current.keys()];
      if (!names.length) return JSON.stringify({ ok: true, finished: [] });
      const rawTimeout = Number(args.timeoutSeconds);
      const seconds = Math.min(Math.max(Number.isFinite(rawTimeout) ? rawTimeout : 120, 1), 600);
      const results: Array<{ name: string; status: string; text?: string; error?: string }> = [];
      // One deadline for the whole call, not per agent: three slow agents must not
      // multiply the advertised timeout by three.
      const deadline = Date.now() + seconds * 1000;
      for (const name of names) {
        const entry = agentRunsRef.current.get(name);
        if (!entry) {
          const agent = Object.prototype.hasOwnProperty.call(agentsRef.current, name) ? agentsRef.current[name] : undefined;
          if (!agent) { results.push({ name, status: "no_agent" }); continue; }
          const last = [...agent.messages].reverse().find((item) => item.role === "assistant");
          results.push({ name, status: "idle", ...(last ? { text: String(last.content).slice(0, 8000) } : {}), ...(agent.lastError ? { error: agent.lastError } : {}) });
          continue;
        }
        const remaining = Math.max(0, deadline - Date.now());
        if (remaining === 0) { results.push({ name, status: "still_running", error: "wait_timeout" }); continue; }
        const settled = await Promise.race([
          entry.run.then((reply) => reply),
          new Promise<{ ok: false; error: string }>((resolve) => window.setTimeout(() => resolve({ ok: false, error: "wait_timeout" }), remaining)),
        ]);
        results.push(settled.ok ? { name, status: "done", text: settled.text } : { name, status: settled.error === "wait_timeout" ? "still_running" : "error", error: settled.error });
      }
      return JSON.stringify({ ok: true, finished: results });
    }
    if (call.name === "agent.interrupt") {
      const name = String(args.name || "").trim();
      const entry = agentRunsRef.current.get(name);
      if (!entry) return JSON.stringify({ ok: false, error: "not_running", name });
      // The abort reaches the fetch in the main process; the promise then settles
      // as an error and the run is cleared by the same handler that started it.
      window.hymnix.gateway.completeCancel(entry.requestId);
      return JSON.stringify({ ok: true, name, status: "interrupted" });
    }
    if (call.name === "agent.list") return JSON.stringify({ ok: true, agents: listAgents(agentsRef.current, new Set(agentRunsRef.current.keys())) });
    if (call.name === "agent.close") {
      const closed = closeAgent(agentsRef.current, String(args.name || "").trim(), new Set(agentRunsRef.current.keys()));
      if ("error" in closed) return JSON.stringify({ ok: false, error: closed.error });
      agentsRef.current = closed.agents || {};
      setAgents(agentsRef.current);
      return JSON.stringify({ ok: true });
    }
    if (call.name === "code.outline") {
      const result = await window.hymnix.code.outline(String(args.path || "")).catch((reason: unknown) => ({ ok: false, error: String(reason) }));
      return JSON.stringify(trimResult(result, 20000));
    }
    if (call.name === "code.definition") {
      const result = await window.hymnix.code.definition(String(args.symbol || "")).catch((reason: unknown) => ({ ok: false, error: String(reason) }));
      return JSON.stringify(trimResult(result, 20000));
    }
    if (call.name === "code.references") {
      const result = await window.hymnix.code.references(String(args.symbol || "")).catch((reason: unknown) => ({ ok: false, error: String(reason) }));
      return JSON.stringify(trimResult(result, 20000));
    }
    if (call.name === "subagent.run") {
      const prompt = String(args.prompt || "").trim();
      if (!prompt) return JSON.stringify({ ok: false, error: "prompt_required" });
      const cloudTurn = source === "cloud";
      const base = cloudTurn ? cloudBase.trim() : (remoteActive() ? serverBase.trim() : gatewayBase);
      const key = cloudTurn ? cloudKey.trim() : (remoteActive() ? apiKey.trim() : "");
      const turnModel = cloudTurn ? (cloudModel.trim() || model) : model;
      const reply: { ok: boolean; text?: string; error?: string } = await window.hymnix.gateway.complete({
        baseUrl: base, apiKey: key, model: turnModel,
        target: cloudTurn ? "cloud" : (remoteActive() ? "remote" : "local"),
        kind: cloudTurn ? providerKind : "openai",
        agentId: cloudTurn ? agentId.trim() : "",
        maxTokens: cloudTurn ? providerMaxTokens : 0,
        system: typeof args.system === "string" ? args.system : undefined,
        prompt,
      }).catch((reason: unknown) => ({ ok: false, error: String(reason) } as { ok: boolean; text?: string; error?: string }));
      recordEvidence({ kind: "tool", title: "subagent.run", detail: (reply.ok ? (reply.text || "").slice(0, 140) : reply.error || "failed"), status: reply.ok ? "ok" : "error", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify(reply.ok ? { ok: true, text: reply.text } : { ok: false, error: reply.error });
    }

    let response;
    try {
      // A local tool runs in this app, so the gateway's approval queue cannot see it.
      if (needsApproval(call.name, toolsRef.current, DANGER_LOCAL_TOOLS)) {
        // An MCP tool runs outside this app entirely, so its card says which server.
        const reasons = [call.name.startsWith("mcp__") ? t("Runs a tool on an MCP server") : t("Changes files or runs a command inside the workspace")];
        if (call.name === "access.request") {
          // The card must show what is being opened, and the model's own sentence is
          // the reason, not decoration: "no reason given" reads as a red flag.
          const mode = args.mode === "write" ? t("Write access") : t("Read access");
          const paths = Array.isArray(args.paths) ? args.paths.map(String).slice(0, 5) : [];
          reasons[0] = t("Access outside the workspace") + " · " + mode;
          for (const path of paths) reasons.push(path);
          if (typeof args.reason === "string" && args.reason.trim()) reasons.push(args.reason.trim());
        }
        if (call.name === "test.run") {
          // The model's arguments rarely name the command, so ask what would actually run.
          const plan = await window.hymnix.testPlan({
            path: typeof args.path === "string" ? args.path : undefined,
            command: typeof args.command === "string" ? args.command : undefined,
            changed: Array.isArray(args.changed) ? args.changed.map(String) : undefined,
          }).catch(() => ({ ok: false as const, command: undefined, error: "plan_unavailable" }));
          reasons.unshift(plan.ok && plan.command ? t("Runs") + ": " + plan.command : t("Runs your project's test script"));
        }
        const approved = await requestLocalApproval(call.name, args as Record<string, unknown>, context?.origin ? [context.origin, ...reasons] : reasons);
        if (!approved) {
          recordEvidence({ kind: "approval", title: call.name, detail: t("You denied this call"), status: "denied", durationMs: Math.round(performance.now() - started) });
          return JSON.stringify({ ok: false, error: "denied_by_user" });
        }
        if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
      }
      response = await window.hymnix.tools.call({ requestId: crypto.randomUUID(), tool: call.name, args });
    }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      recordEvidence({ kind: "tool", title: call.name, detail: message, status: "error", durationMs: Math.round(performance.now() - started) });
      return JSON.stringify({ ok: false, error: message.slice(0, 400) });
    }
    if (response.approval_required) {
      const record = response.approval_required;
      if (context?.origin) record.reasons = [context.origin, ...(record.reasons || [])];
      setApprovals((current) => current.some((row) => row.id === record.id) ? current : current.concat([record]));
      if (!context?.origin) setLoopState({ round, waitingFor: record.tool });
      const outcome = await waitForApproval(record);
      const millis = Math.round(performance.now() - started);
      if (context?.isActive && !context.isActive()) return JSON.stringify({ ok: false, error: "cancelled" });
      if (outcome.decision === "deny") {
        recordEvidence({ kind: "approval", title: call.name, detail: t("You denied this call"), status: "denied", durationMs: millis });
        return JSON.stringify({ ok: false, error: "denied_by_user" });
      }
      recordEvidence({ kind: "tool", title: call.name, detail: JSON.stringify(outcome.result ?? null).slice(0, 800), status: "ok", durationMs: millis });
      return JSON.stringify({ ok: true, result: outcome.result ?? null });
    }
    const millis = Math.round(performance.now() - started);
    if (response.ok) {
      recordEvidence({ kind: "tool", title: call.name, detail: JSON.stringify(response.result ?? null).slice(0, 800), status: "ok", durationMs: millis });
      return JSON.stringify({ ok: true, result: response.result ?? null });
    }
    // A gateway failure already carries {code, message}; a local failure now does too.
    // The code and the hint ride along, because "Tool failed" told the model nothing
    // it could act on.
    const failure = toolFailurePayload(response.error, t("Tool failed"));
    recordEvidence({ kind: "tool", title: call.name, detail: failure.error, status: "error", durationMs: millis });
    return JSON.stringify({
      ok: false,
      error: failure.error.slice(0, 400),
      ...(failure.code ? { code: failure.code } : {}),
      ...(failure.hint ? { hint: failure.hint.slice(0, 300) } : {}),
    });
  }
  /** Start a command from the Jobs page and jump to its output. */
  async function startJob(): Promise<void> {
    const command = jobCommand.trim();
    if (!command) return;
    setJobBusy(true);
    try {
      const result = await window.hymnix.jobs.start({ command });
      if (result.job) { setJobs((current) => mergeJob(current, result.job as never)); setJobSelected(result.job.id); }
      else if (result.error) throw new Error(result.error);
      setJobCommand("");
    } catch (reason) { setToast({ message: reason instanceof Error ? reason.message : String(reason) }); window.setTimeout(() => setToast(null), 3200); }
    finally { setJobBusy(false); }
  }
  async function stopJob(id: string): Promise<void> {
    try { await window.hymnix.jobs.stop(id); } catch (reason) { setToast({ message: reason instanceof Error ? reason.message : String(reason) }); window.setTimeout(() => setToast(null), 3200); }
  }
  async function clearJobs(): Promise<void> {
    try { await window.hymnix.jobs.clear(); setJobs((current) => current.filter((job) => job.status === "running")); } catch { /* nothing to clear */ }
  }
  /** Manual plan edit from the Plan tab: the user outranks the model here. */
  function updateStep(stepId: string, status: PlanStatus): void {
    const next = markStep(planRef.current, stepId, status);
    updatePlan(next);
    recordEvidence({ kind: "plan", title: t("Step updated"), detail: t(status === "done" ? "Marked done" : status === "skipped" ? "Skipped" : "Marked running"), status: "ok", stepId });
  }
  function resetPlan(): void {
    updatePlan(null);
    setOpenStepId(null);
  }
  async function loadHealth(forceModels = false) {
    const id = ++healthRequest.current;
    const remote = remoteActive();
    try {
      const h = remote
        ? await window.hymnix.network.get(serverBase.trim(), "/health", apiKey) as GatewayHealth
        : await window.hymnix.gateway.health();
      const info = remote ? null : await window.hymnix.bootstrap();
      if (id !== healthRequest.current) return;
      if (info) setGatewayBase(info.base);
      const previous = lastHealth.current;
      lastHealth.current = h;
      setHealth(h);
      const remoteIncompatible = remote && !isGatewayCompatible(h.gateway, __APP_VERSION__);
      const gatewayBroken = !remote && (h.gateway_ready === false || h.gateway_state === "failed");
      const usable = h.ok !== false && (h.backend === "cloud" ? h.ready !== false : h.ollama !== false);
      const prevUsable = previous ? previous.ok !== false && (previous.backend === "cloud" ? previous.ready !== false : previous.ollama !== false) : false;
      setState(gatewayBroken ? "error" : remoteIncompatible ? "degraded" : usable ? "ready" : "degraded");
      setConnectionError(gatewayBroken ? (h.gateway_error || h.gateway_last_error || t("Gateway failed to start")) : "");
      if (remoteIncompatible) setNetError(tf("Remote gateway version {version} is not compatible with this Orbit {local}.", { version: String(h.gateway || ""), local: __APP_VERSION__ }));
      if (usable && !prevUsable) {
        setOllamaError("");
        if (!remote) setError("");
      }
      if (usable && (forceModels || !prevUsable || previous?.models !== h.models || previous?.backend !== h.backend)) {
        await loadModels();
      } else if (!usable && prevUsable) {
        ++modelRequest.current;
        setModels([]);
      }
    } catch (reason) {
      if (id !== healthRequest.current) return;
      lastHealth.current = null;
      setHealth(null);
      setState("error");
      setConnectionError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  async function loadModels() {
    const id = ++modelRequest.current;
    const remote = remoteActive();
    try {
      const result = remote
        ? await window.hymnix.network.get(serverBase.trim(), "/api/tags", apiKey) as { models?: Array<{ name?: string; model?: string; loaded?: boolean }> }
        : await window.hymnix.models.list();
      if (id !== modelRequest.current) return;
      const list: ModelInfo[] = (result?.models ?? []).map((item) => ({
        name: item.name || ("model" in item ? String(item.model || "") : ""), loaded: !!item.loaded,
      })).filter((item) => item.name);
      setModels(list);
      setModel((current) => list.some((item) => item.name === current) ? current : list[0]?.name || "");
    } catch (reason) {
      if (id === modelRequest.current) setModelNote(reason instanceof Error ? reason.message : String(reason));
    }
  }
  async function startOllama() {
    if (ollamaBusy) return;
    setOllamaBusy(true);
    setOllamaError("");
    try {
      const result = await window.hymnix.ollama.control("start");
      if (result.ok !== true || (result.ready !== true && result.online !== true)) {
        const messages: Record<string, string> = {
          ollama_not_installed: t("Ollama was not found. Install Ollama and retry."),
          ollama_not_local: t("The configured Ollama endpoint is remote."),
          ollama_start_timeout: t("Ollama did not become ready before the startup deadline."),
          gateway_stopping: t("Gateway is stopping."),
        };
        throw new Error(messages[result.code ?? result.error ?? ""] || result.detail || result.error || t("Ollama did not become ready."));
      }
      await loadHealth(true);
    } catch (reason) {
      setOllamaError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setOllamaBusy(false);
    }
  }
  const remoteBase = mode === "remote" ? serverBase.trim() : "";
  const remoteToken = mode === "remote" ? apiKey : "";
  useEffect(() => {
    lastHealth.current = null;
    setHealth(null);
    setModels([]);
    setConnectionError("");
    setState("starting");
    let stopped = false;
    let timer: number;
    const tick = async () => {
      await loadHealth();
      if (!stopped) timer = window.setTimeout(tick, lastHealth.current?.ollama === true ? 5000 : 1500);
    };
    void tick();
    return () => {
      stopped = true;
      ++healthRequest.current;
      ++modelRequest.current;
      window.clearTimeout(timer);
    };
  }, [mode, remoteBase, remoteToken]);
  useEffect(() => { void loadCloud(); void window.hymnix.settings.get().then((value) => setUiSettings({ ...DEFAULT_UI_SETTINGS, ...value })).catch(() => undefined); }, []);
  useEffect(() => { void window.hymnix.github.stars().then((value) => setStars(value?.stars ?? null)).catch(() => undefined); }, []);
  useEffect(() => { document.documentElement.style.scrollBehavior = uiSettings.smoothScroll ? "smooth" : "auto"; }, [uiSettings.smoothScroll]);
  // Role sizes are clamped where they are applied, so a stale stored value can never
  // produce unreadable text.
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--content-font-size", clampFontSize("content", uiSettings.contentFontSize) + "px");
    root.setProperty("--code-font-size", clampFontSize("code", uiSettings.codeFontSize) + "px");
    root.setProperty("--terminal-font-size", clampFontSize("terminal", uiSettings.terminalFontSize) + "px");
  }, [uiSettings.contentFontSize, uiSettings.codeFontSize, uiSettings.terminalFontSize]);
  useEffect(() => {
    if (active !== "Gateway") return;
    void pollTunnel();
    void loadHostClients();
    const timer = window.setInterval(() => { void pollTunnel(); void loadHostClients(); }, 2000);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (active !== "Gateway" || !monitorAutoRefresh) return;
    const timer = window.setInterval(() => { void loadHealth(); if (adminKey.trim()) void loadStatus(); }, 5000);
    return () => window.clearInterval(timer);
  }, [active, monitorAutoRefresh, adminKey]);
  useEffect(() => { if (active === "Settings" && settingsSection === "Sub2API") void refreshSub2api(); }, [active, settingsSection]);
  useEffect(() => {
    if (!officePreviewOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeOfficePreview(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [officePreviewOpen]);
  useEffect(() => {
    if (mode !== "remote" || !serverBase.trim()) return;
    let cancelled = false; let timer = 0; let delay = 15_000;
    const tick = async () => {
      if (cancelled) return;
      await loadHealth();
      const failed = lastHealth.current === null || lastHealth.current?.ok === false;
      delay = failed ? Math.min(delay * 2, 60_000) : 15_000;
      if (!cancelled) timer = window.setTimeout(() => void tick(), delay);
    };
    timer = window.setTimeout(() => void tick(), delay);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [mode, serverBase, apiKey]);
  useEffect(() => {
    let alive = true;
    const tick = async () => { try { const next = await window.hymnix.system.stats(); if (alive) setStats(next); } catch { /* ignore */ } };
    void tick();
    const timer = window.setInterval(() => void tick(), 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  useEffect(() => { const mode = THEMES.find((item) => item.id === theme)?.mode || (appearanceMode === "auto" ? systemMode() : appearanceMode); applyTheme(theme, mode); }, [theme, appearanceMode]);
  useEffect(() => { if (active === "Plugins") void loadPlugins(); }, [active]);
  useEffect(() => {
    const previous = activeRef.current;
    if (previous === active) { goingBackRef.current = false; return; }
    activeRef.current = active;
    if (goingBackRef.current) goingBackRef.current = false;
    else navTrailRef.current = [...navTrailRef.current.slice(-9), previous];
    setCanGoBack(navTrailRef.current.length > 0);
  }, [active]);
  useEffect(() => {
    const backgroundColor = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    void window.hymnix.window.setAppearance(appearanceMode, backgroundColor);
  }, [appearanceMode, theme]);
  useEffect(() => {
    if (appearanceMode !== "auto") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => { const next = selectedTheme(); setThemeState(next); applyTheme(next, media.matches ? "dark" : "light"); };
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, [appearanceMode]);
  useEffect(() => { document.documentElement.dataset.density = density; }, [density]);
  useEffect(() => { document.documentElement.dataset.reduceMotion = reduceMotion ? "true" : "false"; }, [reduceMotion]);
  useEffect(() => { document.documentElement.dataset.softenAccent = softenAccent ? "true" : "false"; try { localStorage.setItem("hymnix.softenAccent", softenAccent ? "1" : "0"); } catch { /* private mode */ } }, [softenAccent]);
  useEffect(() => {
    document.documentElement.style.setProperty("--text-scale", String(textScale / 100));
    // Layout relaxes fixed row heights once text is large, so 200% stays usable.
    document.documentElement.dataset.textScale = textScale >= 150 ? "large" : "normal";
  }, [textScale]);
  useEffect(() => { try { localStorage.setItem("hymnix.sidebar.collapsed", sidebarCollapsed ? "1" : "0"); } catch { /* private mode */ } }, [sidebarCollapsed]);
  useEffect(() => { try { localStorage.setItem("hymnix.enterSwaps", enterSwaps ? "1" : "0"); } catch { /* private mode */ } }, [enterSwaps]);
  useEffect(() => { try { localStorage.setItem("hymnix.systemPrompt", systemPrompt); } catch { /* private mode */ } }, [systemPrompt]);
  useEffect(() => {
    void window.hymnix.credentials?.get("adminKey").then((value) => { if (value) setAdminKey(value); }).catch(() => undefined);
  }, []);
  useEffect(() => { void loadProviders(); void loadToolPolicy(); }, []);
  useEffect(() => {
    // The changelog is written for the person using the app and ships with the
    // renderer, so the page cannot be pulled out of shape by a heading in a
    // development file. The raw CHANGELOG.md stays in the repository.
    setChangelog(CHANGELOG.map((release) => ({
      version: release.version,
      date: release.date,
      latest: release.latest === true,
      headline: lang === "zh" ? release.headline.zh : release.headline.en,
      sections: release.sections.map((section) => ({
        title: lang === "zh" ? section.title.zh : section.title.en,
        items: section.items.map((item) => ({ label: labelText(item.label) || "", text: lang === "zh" ? item.zh : item.en })),
      })),
    })));
  }, [lang]);
  // Any click outside the composer closes the model panel: a popover must never
  // survive a click on the page, a tab switch or a keystroke into the message box.
  useEffect(() => {
    if (modelPopover === "closed") return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest(".composer")) return;
      setModelPopover("closed");
    };
    const onKeyDown = () => setModelPopover("closed");
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [modelPopover]);
  useEffect(() => { setModelPopover("closed"); setConversationMenuOpen(false); }, [active]);
  useEffect(() => { setDeliverables([]); }, [currentSessionId]);
  useEffect(() => { try { settingsContentRef.current?.scrollTo({ top: 0 }); } catch { /* older engines */ } }, [settingsSection]);
  // A run_code program calls back into the same tool loop, so approvals still apply.
  // runToolCall closes over the state of the render that created it; the ref keeps the
  // newest one, or a program calling session_search/skill.list inside a long
  // conversation would see the sessions and skills from the moment the app started.
  const runToolCallRef = useRef(runToolCall);
  runToolCallRef.current = runToolCall;
  useEffect(() => {
    runCallsRef.current = (call) => {
      void runToolCallRef.current({ id: "run-" + call.id, name: call.name, arguments: JSON.stringify(call.args ?? {}) }, 0)
        .then((result) => {
          // runToolCall answers with JSON text; hand the program a value, not a string
          // it has to remember to parse.
          let value: unknown = result;
          try { value = JSON.parse(result); } catch { /* a non-JSON tool answer stays a string */ }
          window.hymnix.run.reply({ id: call.id, result: value });
        })
        .catch((reason: unknown) => window.hymnix.run.reply({ id: call.id, error: String(reason) }));
    };
    return window.hymnix.run.onCall((call) => runCallsRef.current(call));
  }, []);
  // Sidebar footer: what this machine did today, straight from the saved sessions.
  useEffect(() => {
    const today = new Date().toDateString();
    let messages = 0;
    let tokens = 0;
    for (const session of savedSessions) {
      if (new Date(session.updatedAt).toDateString() !== today) continue;
      messages += session.count || 0;
      tokens += estimateTokens((session.messages || []).map((item) => item.content).join(" "));
    }
    setTodayUsage({ messages, tokens });
  }, [savedSessions]);
  useEffect(() => { surfaceRef.current = surface; try { localStorage.setItem("hymnix.surface", surface); } catch { /* private mode */ } }, [surface]);
  // A shared session is Orbit only. Remember what the user had, switch immediately,
  // and put it back when the guest disconnects.
  useEffect(() => {
    if (mode === "remote") {
      if (surfaceBeforeRemoteRef.current === null) surfaceBeforeRemoteRef.current = surface;
      if (surface !== "orbit") setSurface("orbit");
      return;
    }
    if (surfaceBeforeRemoteRef.current) {
      setSurface(surfaceBeforeRemoteRef.current);
      surfaceBeforeRemoteRef.current = null;
    }
  }, [mode]);
  // The surface sets the default working mode: Orbit is the coding agent.
  useEffect(() => { setComposerMode(surface === "orbit" ? "code" : "chat"); }, [surface]);
  useEffect(() => { if (active !== "Terminal" && terminalProfileRequest) setTerminalProfileRequest(""); }, [active, terminalProfileRequest]);
  useEffect(() => {
    void window.hymnix.system.disk("").then((info) => setDiskFree(info?.free ?? null)).catch(() => undefined);
  }, []);
  useEffect(() => {
    void window.hymnix.system.paths().then(setPaths).catch(() => undefined);
  }, [uiSettings.cacheDir]);
  // Playwright visual baselines drive pages and themes through this hook.
  // The whole hook is development-only: it can seed plans and approvals and drive
  // the tool loop with no model in front of it, so a shipped installer must not have it.
  // The probe hook is created once; a tool call from it must still see the state of
  // the current render (the selected provider, the remote base), not the first one.
  const runToolRef = useRef(runToolCall);
  runToolRef.current = runToolCall;
  useEffect(() => {
    if (!__DEV_BUILD__) return;
    (window as any).__hymnixDev = {
      toolNames: () => toolSpecsRef.current.map((spec) => spec.function.name),
      sideToolNames: () => toolSpecsRef.current.map((spec) => spec.function.name).filter((name) => !SIDE_CHAT_EXCLUDED_TOOLS.has(name)),
      toolImagesCount: () => toolImagesRef.current.length,
      navigate: (page: string) => setActive(page),
      applyTheme: (id: string) => changeTheme(id),
      setSettingsSection: (section: string) => { setActive("Settings"); setSettingsSection(section); },
      // Visual baselines for the 1.4 surfaces: seed the data a live model or a
      // pending gateway call would have produced, without pretending it is real.
      seedPlan: (todos: unknown) => updatePlan(applyTodos(planRef.current || createPlan(currentSessionId), todos)),
      seedApprovals: (rows: ApprovalRecord[]) => setApprovals(rows),
      seedUpdate: (state: unknown) => applyUpdateStateRef.current(state),
      seedAsk: (questions: unknown) => { const normalized = normalizeQuestions(questions); if (normalized.length) { setAskPicked({}); setAskCustom({}); setAskOpen(normalized); } },
      closeAsk: () => finishAsk(true),
      // Probe hook: pretend a host is connected, without touching the network.
      seedRemote: (on: boolean, base?: string) => { setServerBase(on ? (String(base || "").trim() || "http://127.0.0.1:9") : ""); setMode(on ? "remote" : "local"); },
      surfaceNow: () => surfaceRef.current,
      seedDeliverables: (files: unknown) => setDeliverables(normalizeDeliverables(files)),
      // Run one tool exactly as the model's tool loop would, for behaviour probes.
      // Only a development build exposes this: it drives the tool loop with no
      // model in front of it, so it must not exist in a shipped installer.
      ...(__DEV_BUILD__ ? { runTool: (name: string, args: unknown) => runToolRef.current({ id: "dev-" + name, name, arguments: JSON.stringify(args ?? {}) }, 0) } : {}),
      setChatTab: (tab: "chat" | "context" | "plan" | "trace") => { setActive("Chat"); setChatTab(tab); },
seedConversation: (rows: ChatMessage[]) => { setMessages(rows); setDraft(""); setEditingMessageIndex(null); setError(""); setChatBusy(false); setActive("Chat"); },
sessionId: () => currentSessionId,
seedSessions: (rows: unknown[]) => { const list = rows as LocalChatSession[]; setSavedSessions(list); writeChatSessions(list); },
    mockSideComplete: (reply: string | null) => { sideTurnMockRef.current = reply === null ? null : [{ text: reply, calls: [] }]; },
    mockSideTurns: (turns: Array<{ text?: string; calls?: Array<{ id?: string; name: string; arguments?: unknown }> }> | null) => { sideTurnMockRef.current = turns ? turns.map((turn, index) => ({ text: String(turn.text || ""), calls: (turn.calls || []).map((call, callIndex) => ({ id: call.id || ("mock-call-" + index + "-" + callIndex), name: call.name, arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments ?? {}) })) })) : null; },
      openApprovals: () => { setApprovalsOpen(true); setApprovalsTab("pending"); },
      openShortcuts: () => setShortcutsOpen(true),
      setLanguage: (next: Lang) => changeLang(next),
      version: __APP_VERSION__,
      // Visual baselines must not include first-run or "what's new" overlays.
      dismissOverlays: () => {
        try {
          localStorage.setItem("hymnix.welcome", "1");
          localStorage.setItem("hymnix.whatsNew", __APP_VERSION__);
        } catch { /* private mode */ }
        setQrOpen(false);
        setClosePromptOpen(false);
        setStopShareConfirm(false);
        setUnloadTarget(null);
      },
    };
  }, []);
  // One slow clock drives the live durations on the Plan and Jobs tabs. It only
  // runs while something is actually running, so an idle window stays idle.
  useEffect(() => {
    const live = (plan?.steps || []).some((step) => step.status === "running") || jobs.some((job) => job.status === "running");
    if (!live) return undefined;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [plan, jobs]);
  useEffect(() => {
    try { localStorage.setItem("hymnix.panel.order.v1", JSON.stringify(panelOrder)); } catch { /* best effort */ }
  }, [panelOrder]);
  function moveSectionBy(key: string, delta: number): void {
    setPanelOrder((current) => {
      const at = current.indexOf(key);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= current.length) return current;
      const next = current.slice();
      next[at] = next[to];
      next[to] = key;
      return next;
    });
  }

  function moveSection(dragged: string | null, target: string): void {
    if (!dragged || dragged === target) return;
    setPanelOrder((current) => {
      const next = current.filter((key) => key !== dragged);
      const at = next.indexOf(target);
      next.splice(at < 0 ? next.length : at, 0, dragged);
      return next;
    });
  }

  // The panel dismisses like DSH's: Escape or a pointer outside, but the toggle
  // itself stays a toggle, so its own press is not treated as "outside".
  useEffect(() => {
    if (!sessionPanelOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (sessionPanelRef.current?.contains(target as Node)) return;
      if (target?.closest('[data-session-panel-toggle="true"]')) return;
      // Approval dialogs render outside the panel; answering one must not dismiss the side chat.
      if (target?.closest(".drawer-backdrop, .dialog-backdrop")) return;
      setSessionPanelOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { const restore = lastFocusedRef.current || sessionPanelToggleRef.current; setSessionPanelOpen(false); window.setTimeout(() => restore?.focus(), 0); return; }
      // Keep Tab inside the panel while it is open, the way a dialog behaves.
      if (event.key !== "Tab" || !sessionPanelRef.current) return;
      const focusable = [...sessionPanelRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((element) => !element.hasAttribute("disabled"));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === document.body)) { event.preventDefault(); last.focus(); }
    };
    const active = document.activeElement as HTMLElement | null;
    lastFocusedRef.current = active && active !== document.body ? active : sessionPanelToggleRef.current;
    const initial = sessionPanelRef.current?.querySelector<HTMLElement>('button, [href], input, select, textarea');
    initial?.focus();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [sessionPanelOpen]);

  // Named agents persist with the app so a delegation survives a restart.
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("hymnix.agents.v1") || "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) { setAgents(stored); agentsRef.current = stored; }
    } catch { /* start empty */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("hymnix.agents.v1", JSON.stringify(agents)); } catch { /* best effort */ }
  }, [agents]);
  // Goals persist per conversation and one round is consumed per continuation.
  useEffect(() => {
    try {
      const all = JSON.parse(localStorage.getItem("hymnix.goals.v1") || "{}") as Record<string, Goal>;
      const restored = all[currentSessionId] || null;
      setGoal(restored);
      goalRef.current = restored;
    } catch { setGoal(null); goalRef.current = null; }
  }, [currentSessionId]);
  useEffect(() => {
    if (!goal) return;
    try {
      const all = JSON.parse(localStorage.getItem("hymnix.goals.v1") || "{}") as Record<string, Goal>;
      all[currentSessionId] = goal;
      localStorage.setItem("hymnix.goals.v1", JSON.stringify(all));
    } catch { /* storage is best-effort */ }
  }, [goal, currentSessionId]);
  useEffect(() => {
    if (chatBusy) { wasGeneratingRef.current = true; return; }
    if (!wasGeneratingRef.current) return;
    wasGeneratingRef.current = false;
    const current = goalRef.current;
    if (!current || !shouldContinue(current) || error) return;
    const last = messages[messages.length - 1] as (Message & { stopped?: boolean }) | undefined;
    if (last?.stopped) return;
    const next = consumeRound(current);
    goalRef.current = next;
    setGoal(next);
    const timer = window.setTimeout(() => { void send(continuationPrompt(next, getLang())); }, 1200);
    return () => window.clearTimeout(timer);
  }, [chatBusy, messages, error]);
  useEffect(() => { rememberSession(window.localStorage, currentSessionId); }, [currentSessionId]);
  useEffect(() => { writePricePerMillion(window.localStorage, pricePerMillion); }, [pricePerMillion]);
  // A reply that was still empty when the app went away was not an answer; say so
  // with the stopped banner that already exists, instead of showing a blank bubble.
  useEffect(() => {
    const recovered = recoverInterrupted(messages);
    if (recovered.recovered) setMessages(recovered.messages);
    // Once per launch: after this the transcript is what the user sees.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tools this app can run are registered in the main process, and the renderer
  // has to fetch them before it can offer them to a model: without this the local
  // set (files, shell, terminal, search, test.run) never reaches a coding turn.
  useEffect(() => { void loadTools(); }, []);
  // Skills are discovered from disk at launch; the slash menu is where a user can
  // find them without knowing an id from the catalog in the prompt.
  async function loadSkillsForSlash(): Promise<void> {
    const listed = await window.hymnix.skills.list().catch(() => null);
    if (!listed || listed.ok === false || !Array.isArray(listed.skills)) return;
    setSkillSlash(listed.skills.map((skill) => ({
      name: "/" + skill.id,
      detail: String(skill.description || skill.name || skill.id).slice(0, 80),
      insert: "/" + skill.id + " ",
    })));
  }
  useEffect(() => { void loadSkillsForSlash(); }, []);
  // A drag that lands anywhere on the window still attaches: dropping a file two
  // pixels below the composer used to open the file in the app instead.
  useEffect(() => {
    let depth = 0;
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const onDragOver = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const onDragEnter = (event: DragEvent) => { if (!carriesFiles(event)) return; depth += 1; setDropActive(true); };
    const onDragLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropActive(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault(); depth = 0; setDropActive(false);
      const files = event.dataTransfer?.files;
      if (files && files.length) void addFilesRef.current(files);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  // A skill folder can be added while the app runs: re-read when the menu opens, so the
  // list is what is on disk now and not what was there at launch.
  useEffect(() => {
    if (draft.startsWith("/") && !draft.includes("\n")) void loadSkillsForSlash();
  }, [draft.startsWith("/")]);

  // Reading the catalog when the page is opened keeps it honest: tasks are also
  // created by the agent's schedule tools, which never touches this React state.
  useEffect(() => {
    if (active !== "Settings") return;
    void loadMemorySummary();
  }, [active]);

  useEffect(() => {
    if (active !== "Automation") return;
    let live = true;
    void window.hymnix.automation.list().then((result) => { if (live) setAutomationTasks(result.tasks || []); }).catch(() => undefined);
    return () => { live = false; };
  }, [active]);

  // Scheduled tasks live in the main process. A fire opens a new conversation
  // with the prompt and runs it when a model is ready; otherwise the prompt is
  // left in the composer so nothing is executed silently.
  useEffect(() => {
    let active = true;
    void window.hymnix.automation.list().then((result) => { if (active) setAutomationTasks(result.tasks || []); }).catch(() => undefined);
    const offUpdater = window.hymnix.updates.onState((state) => applyUpdateStateRef.current(state));
    const offUpdate = window.hymnix.automation.onUpdate((task) => setAutomationTasks((current) => {
      const index = current.findIndex((item) => item.id === task.id);
      return index < 0 ? current.concat([task]) : current.map((item) => (item.id === task.id ? task : item));
    }));
    const offFire = window.hymnix.automation.onFire((task) => {
      // This effect runs once, so it must not capture that render's send(). The
      // ref always points at the current one, and the loop waits for a model:
      // a scheduled prompt that silently finds "no model" is a lost task.
      // DSH's three destinations: the open conversation, one conversation created on
      // the first run and reused afterwards, or a new one for every run.
      const destination = task.target?.kind === "new" ? "new" : task.target?.kind === "new_once" ? "new_once" : "session";
      const boundId = task.target && "sessionId" in task.target ? task.target.sessionId : undefined;
      const bound = boundId ? savedSessionsRef.current.find((item) => item.id === boundId) : undefined;
      let deliveredTo = "";
      if (destination !== "new" && bound) {
        openSessionRef.current(bound.id);
        deliveredTo = bound.id;
      } else {
        // startFreshSession returns the id it allocated: reading the ref straight away
        // would still hold the previous conversation, which is how a "saved" target
        // ended up pointing at the wrong session.
        deliveredTo = startFreshSession();
        if (destination === "new_once") {
          void window.hymnix.automation.update(task.id, { target: { kind: "new_once", sessionId: deliveredTo } }).catch(() => undefined);
        }
      }
      setSessionName(task.title);
      setDraft(task.prompt);
      setActive("Chat");
      const startedAt = Date.now();
      // Only this side knows whether a model was there, so it reports the outcome
      // and the task keeps that as its execution history.
      const report = (status: "sent" | "blocked" | "failed", detail = ""): void => {
        void window.hymnix.automation.report(task.id, status, detail).catch(() => undefined);
      };
      const attempt = (): void => {
        const decision = automationRunDecision({ hasModel: Boolean(modelRef.current), model: modelRef.current, waitedMs: Date.now() - startedAt });
        if (decision && decision.report === "sent") {
          // "Sent" is only true once the turn actually ran. send() now reports its
          // own outcome, so an offline gateway is recorded as failed, not sent.
          void sendRef.current(task.prompt).then((outcome) => {
            if (outcome && outcome.ok) { report("sent", decision.detail); return; }
            const failed = automationRunDecision({ error: (outcome && outcome.error) || "send_failed" });
            report("failed", (failed && failed.detail) || (outcome && outcome.error) || "send_failed");
          });
          return;
        }
        if (decision && decision.report === "blocked") {
          report("blocked");
          setToast({ message: tf("Automation could not run without a model: {title}", { title: task.title }) });
          window.setTimeout(() => setToast(null), 4000);
          return;
        }
        window.setTimeout(attempt, 800);
      };
      window.setTimeout(attempt, 400);
    });
    return () => { active = false; offUpdate(); offFire(); offUpdater(); };
  }, []);
  // Jobs live in the main process: subscribe once, then let events drive the list.
  useEffect(() => {
    let active = true;
    void window.hymnix.jobs.list().then((result) => { if (active) setJobs(sortJobs(result.jobs || [])); }).catch(() => undefined);
    const offUpdate = window.hymnix.jobs.onUpdate((job) => setJobs((current) => mergeJob(current, job)));
    const offData = window.hymnix.jobs.onData((event) => setJobs((current) => current.map((job) => job.id === event.id ? { ...job, output: ((job.output || "") + event.text).slice(-65536) } : job)));
    return () => { active = false; offUpdate(); offData(); };
  }, []);
  // The approval queue is owned by the gateway, so the app polls it; decisions
  // and tool-loop pauses refresh it immediately on top of this.
  useEffect(() => {
    void refreshApprovals();
    const timer = window.setInterval(() => { if (!document.hidden) void refreshApprovals(); }, 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { writeShortcuts(shortcutOverrides); }, [shortcutOverrides]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (clearAllConfirm || modelDeleteTarget || pluginDeleteTarget) {
        if (event.key === "Escape") { event.preventDefault(); setClearAllConfirm(false); setModelDeleteTarget(null); setPluginDeleteTarget(null); }
        return;
      }
      // Recording consumes the next combination before any command can act on it.
      if (recordingId) return;
      if (active === "Settings" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") { event.preventDefault(); settingsSearchRef.current?.focus(); settingsSearchRef.current?.select(); return; }
      if (pressed("palette.open", event)) { event.preventDefault(); setPaletteOpen((value) => !value); setPaletteQuery(""); return; }
      // Alt+Left is the browser convention users expect regardless of the table.
      if ((event.altKey && event.key === "ArrowLeft") || pressed("nav.back", event)) { event.preventDefault(); goBack(); return; }
      if (active === "Terminal" && pressed("terminal.search", event)) { event.preventDefault(); terminalSearchRef.current?.focus(); terminalSearchRef.current?.select(); return; }
      if (pressed("session.new", event)) { event.preventDefault(); createSession(); return; }
      if (pressed("sidebar.toggle", event)) { event.preventDefault(); setSidebarCollapsed((value) => !value); return; }
      if (pressed("inspector.toggle", event)) { event.preventDefault(); setModelPopover((value) => (value === "closed" ? "root" : "closed")); return; }
      if (pressed("settings.open", event)) { event.preventDefault(); setActive("Settings"); return; }
      if (pressed("composer.focus", event)) { event.preventDefault(); setActive("Chat"); window.setTimeout(() => composerRef.current?.focus(), 0); return; }
      if (pressed("shortcuts.open", event)) { event.preventDefault(); setShortcutsOpen((value) => !value); return; }
      if (pressed("approvals.open", event)) { event.preventDefault(); setApprovalsOpen((value) => !value); return; }
      if (pressed("jobs.open", event)) { event.preventDefault(); setActive("Jobs"); return; }
      if (pressed("plan.tab", event)) { event.preventDefault(); setChatTab("plan"); setActive("Chat"); return; }
      if (pressed("chat.copy", event)) { event.preventDefault(); void copyLastReply(); return; }
      if (pressed("chat.export", event)) { event.preventDefault(); void exportChat(); return; }
      const pageIds = ["page.1", "page.2", "page.3", "page.4", "page.5"];
      // Ctrl+1..5 must land where the shortcut sheet says they land.
      const pageNames = ["Chat", "Models", "Gateway", "Monitor", "Terminal"];
      const pageIndex = pageIds.findIndex((id) => pressed(id, event));
      if (pageIndex >= 0) { event.preventDefault(); setActive(pageNames[pageIndex]); return; }
      if (event.key === "Escape") {
        // One Escape is one layer, topmost first: a panel opened on top of
        // another closes alone, and only an empty stack reaches "stop the reply".
        if (recordingId) { event.preventDefault(); setRecordingId(null); setShortcutError(""); return; }
        if (shortcutsOpen) { event.preventDefault(); setShortcutsOpen(false); return; }
        if (approvalsOpen) { event.preventDefault(); setApprovalsOpen(false); return; }
        if (paletteOpen) { event.preventDefault(); setPaletteOpen(false); return; }
        if (qrOpen) { event.preventDefault(); setQrOpen(false); return; }
        if (conversationMenuOpen) { event.preventDefault(); setConversationMenuOpen(false); return; }
        if (renamingSession) { event.preventDefault(); setRenamingSession(false); return; }
        if (previewOpen) { event.preventDefault(); void closePreview(); return; }
        if (stopShareConfirm) { event.preventDefault(); setStopShareConfirm(false); return; }
        if (modelPopover !== "closed") { event.preventDefault(); setModelPopover("closed"); return; }
        if (requestRef.current) { event.preventDefault(); cancel(); return; }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, clearAllConfirm, modelDeleteTarget, pluginDeleteTarget, qrOpen, conversationMenuOpen, renamingSession, previewOpen, stopShareConfirm, modelPopover, recordingId, shortcutsOpen, approvalsOpen, paletteOpen, shortcuts]);

  // Recording a shortcut: the next combination wins, Escape cancels. Capture
  // phase so a combination already bound elsewhere does not also run.
  useEffect(() => {
    if (!recordingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setRecordingId(null); setShortcutError(""); return; }
      const captured = eventBinding(event);
      if (!captured) return;
      event.preventDefault(); event.stopPropagation();
      const conflicts = findConflicts(shortcuts, recordingId, captured, PLATFORM);
      if (conflicts.length) { setShortcutError(tf("Already used by {name}", { name: t(conflicts[0].label) })); return; }
      setShortcutOverrides((current) => withOverride(current, recordingId, captured as never));
      setRecordingId(null); setShortcutError("");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recordingId, shortcuts]);
  // Pinning changes a conversation's content but not its number or title, so the
  // auto-save effect would not see it and its pending 350 ms write would land with
  // the old pinned flag. This derived key is in the dependency list for that reason.
  const pinnedKey = savedSessions.map((item) => (item.pinned ? "1" : "0")).join("");
  useEffect(() => {
    // A draft is not a conversation: typing a message that could not be sent used
    // to leave an empty row behind. Only an existing conversation, or real
    // messages, may create one.
    const existing = savedSessions.some((item) => item.id === currentSessionId);
    if (!messages.length && !existing) return;
    const timer = window.setTimeout(() => {
      // Build the record once, outside the state updater: it decides the title, and
      // the title has to reach the header too. Dropping that update is what left the
      // window saying "New chat" until a reload.
      const previous = savedSessions.find((item) => item.id === currentSessionId);
      const record = sessionRecordFor(previous);
      if (record.name !== sessionName) setSessionName(record.name);
      let stored = true;
      setSavedSessions((current) => {
        const before = current.find((item) => item.id === currentSessionId);
        // Keep the row where it is while the user types or reopens it; only a new
        // message (count went up) moves the conversation to the top.
        const moved = !before || record.count > (before.count || 0);
        // The row being written came from a snapshot; a pin toggled meanwhile is the
        // truth, so it wins over the snapshot's value.
        const merged = before ? { ...record, pinned: before.pinned } : record;
        const next = (moved
          ? [merged, ...current.filter((item) => item.id !== currentSessionId)]
          : current.map((item) => (item.id === currentSessionId ? merged : item))).slice(0, 200);
        stored = writeChatSessions(next);
        return next;
      });
      // A full disk is not a silent state: the user has to know the next launch
      // will not have this turn, while there is still time to export it.
      if (!stored) warnStorageFull();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [messages, draft, model, currentSessionId, sessionName, savedSessions.length, pinnedKey]);
  useEffect(() => {
    try { localStorage.setItem(SIDECHAT_STORE_KEY, JSON.stringify(sideChats.slice(0, 50))); } catch { /* storage unavailable */ }
  }, [sideChats]);
  useEffect(() => {
    if (!activeSideChatId) return;
    const node = sideMessagesRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeSideChatId, activeSideChat?.messages.length, activeSideChat?.messages[activeSideChat.messages.length - 1]?.content?.length, sideBusy]);
  useEffect(() => {
    cancelActiveSideChat();
    setActiveSideChatId(null);
    setSideDraft("");
    setSideSelection(null);
  }, [currentSessionId]);
  useEffect(() => {
    if (!sideSelection) return;
    const clear = (event: Event) => {
      const target = event.target as Element | null;
      if (event.type === "pointerdown" && target?.closest(".selection-side-button")) return;
      setSideSelection(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setSideSelection(null); };
    window.addEventListener("pointerdown", clear, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("wheel", clear, { capture: true, passive: true });
    window.addEventListener("resize", clear);
    return () => {
      window.removeEventListener("pointerdown", clear, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("wheel", clear, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", clear);
    };
  }, [sideSelection]);
  useEffect(() => {
    const onSideKey = (event: KeyboardEvent) => {
      if (matchesBinding(shortcutFor("sidechat.open"), event, PLATFORM)) {
        event.preventDefault();
        createSideChatRef.current();
      }
    };
    window.addEventListener("keydown", onSideKey, true);
    return () => window.removeEventListener("keydown", onSideKey, true);
  }, [shortcuts]);
  // A conversation that outgrows the model window is folded, not truncated: the
  // older turns become one summary card so the thread survives. The fold is
  // idempotent, so this may run on every change; it never touches a conversation
  // mid-answer, and never while a message is being edited (indices would shift).
  // The fold budget comes from the model's real window when the local server can
  // report one; until it answers (or when it cannot) the conservative default holds.
  const [contextBudget, setContextBudget] = useState(CONTEXT_BUDGET_TOKENS);
  const [contextKnown, setContextKnown] = useState(false);
  const contextModelRef = useRef("");
  /** One answer per model, so switching back does not ask again. */
  const contextBudgetsRef = useRef(new Map<string, number>());
  useEffect(() => {
    const target = (model || (savedSessions.find((item) => item.id === currentSessionId)?.model || "")).trim();
    if (!target) {
      contextModelRef.current = "";
      setContextBudget(CONTEXT_BUDGET_TOKENS);
      setContextKnown(true);
      return;
    }
    if (contextModelRef.current === target) return;
    const remembered = contextBudgetsRef.current.get(target);
    if (remembered) {
      contextModelRef.current = target;
      setContextBudget(remembered);
      setContextKnown(true);
      return;
    }
    contextModelRef.current = target;
    setContextKnown(false);
    let live = true;
    void window.hymnix.models.context(target).then((row) => {
      if (!live) return;
      const budget = contextBudgetFor(row && row.ok ? row.contextLength : 0);
      contextBudgetsRef.current.set(target, budget);
      setContextBudget(budget);
      setContextKnown(true);
    }).catch(() => {
      if (!live) return;
      setContextBudget(CONTEXT_BUDGET_TOKENS);
      setContextKnown(true);
    });
    return () => { live = false; };
  }, [model, currentSessionId, savedSessions]);

  /** The summary card's wording, in one place: the automatic fold and /compact agree. */
  function foldCardFormat(info: { previous?: string; requests: string[]; assistants: number; keptRecent: number }): string {
    const lines = [t("Earlier context (folded to stay inside the model window)")];
    if (info.previous) lines.push("", info.previous);
    if (info.requests.length) {
      lines.push("", t("What you asked for:"));
      for (const [index, request] of info.requests.entries()) lines.push(index + 1 + ". " + request);
    }
    lines.push("", tf("{count} earlier assistant replies were dropped; the newest {kept} messages are unchanged.", { count: String(info.assistants), kept: String(info.keptRecent) }));
    return lines.join("\n");
  }

  /** Tool evidence from the current live conversation, passed into deterministic folds. */
  function foldEvidence(): Array<{ title: string; detail: string; status: string }> {
    return evidence.filter((row) => row.kind === "tool").map((row) => ({ title: row.title, detail: row.detail, status: row.status }));
  }

  /**
   * /compact: fold now instead of waiting for the budget to be exceeded.
   *
   * Same deterministic fold the automatic effect uses, on demand, with the counts the
   * user needs to see what it cost. It consumes no model turn, and it refuses politely
   * while a turn is running rather than folding messages out from under the request.
   */
  function compactNow(): void {
    if (chatBusy || requestRef.current) {
      setToast({ message: t("Condensation is unavailable while a turn is running.") });
      window.setTimeout(() => setToast(null), 3200);
      return;
    }
    const result = forceCompact(messages, { format: foldCardFormat, evidence: foldEvidence() });
    if (!result.folded) {
      setToast({ message: t("Nothing to compact yet.") });
      window.setTimeout(() => setToast(null), 3200);
      return;
    }
    setMessages(result.messages);
    // The two real numbers, not a "saved" claim: folding a very short conversation can
    // cost more than it frees, and the message should not hide that.
    setToast({ message: tf("Folded {count} messages; the model now sees about {after} tokens instead of {before}.", { count: String(result.folded), before: String(result.tokensBefore), after: String(result.tokensAfter) }) });
    window.setTimeout(() => setToast(null), 3600);
  }

  useEffect(() => {
    if (!contextKnown) return;
    if (chatBusy || requestRef.current || editingMessageIndex != null) return;
    const trimmed = compactConversation(messages, { budget: contextBudget, format: foldCardFormat, evidence: foldEvidence() });
    if (!trimmed.folded) return;
    setMessages(trimmed.messages);
  }, [messages, chatBusy, editingMessageIndex, contextBudget, contextKnown, evidence]);
  // No DOM rewriting: every string goes through t()/tf(), which keeps React and
  // the language switch in agreement (the old MutationObserver could not undo).

  useEffect(() => {
    const offOut = window.hymnix.terminal.onOutput((event: any) => {
      if (event.id !== termId.current) return;
      setTermEntries((current) => [...current, { time: stamp(), tag: event.stream === "stderr" ? "err" : "out", text: String(event.text || "").replace(/\n$/, "") }]);
    });
    const offDone = window.hymnix.terminal.onComplete((event: any) => {
      if (event.id !== termId.current) return;
      setTermBusy(false);
      setTermEntries((current) => [...current, { time: stamp(), tag: event.error ? "err" : "sys", text: event.error ? event.error.message : "[exit " + (event.code ?? "?") + "]" }]);
    });
    return () => { offOut(); offDone(); };
  }, []);

  function changeLang(next: Lang) { setLang(next); setLangState(next); }
  // Exactly one theme card carries a tick. Picking a light theme unticks the dark
  // row and vice versa, because there is only one active theme at a time.
  function goBack(): void {
    const target = navTrailRef.current[navTrailRef.current.length - 1];
    if (!target) return;
    navTrailRef.current = navTrailRef.current.slice(0, -1);
    goingBackRef.current = true;
    setCanGoBack(navTrailRef.current.length > 0);
    setActive(target);
  }
  function changeTheme(next: string) {
    // Picking a theme also picks its mode: in Auto, choosing Neon black while
    // Windows is light used to do nothing visible because Auto kept resolving to
    // the light theme. Explicit choice wins, same as VS Code and macOS.
    const definition = THEMES.find((item) => item.id === next);
    let preferences = persistTheme(next);
    if (definition && activeMode(preferences) !== definition.mode) preferences = persistAppearanceMode(definition.mode);
    const effectiveMode = activeMode(preferences);
    const effectiveTheme = selectedTheme(preferences);
    setAppearanceMode(preferences.mode);
    setThemeState(effectiveTheme);
    applyTheme(effectiveTheme, effectiveMode);
  }
  function changeAppearanceMode(next: AppearanceMode) {
    const preferences = persistAppearanceMode(next);
    setAppearanceMode(next);
    const id = selectedTheme(preferences);
    setThemeState(id);
    applyTheme(id, activeMode(preferences));
  }
  function setDensityPreference(next: "comfortable" | "compact") { setDensity(next); try { localStorage.setItem("hymnix.density", next); } catch { /* private mode */ } }
  function setMotionPreference(next: boolean) { setReduceMotion(next); try { localStorage.setItem("hymnix.reduceMotion", next ? "1" : "0"); } catch { /* private mode */ } }
  function setTextScalePreference(next: number) { const value = Math.min(150, Math.max(90, next)); setTextScale(value); try { localStorage.setItem("hymnix.textScale", String(value)); } catch { /* private mode */ } }

  /** Placeholder names are not titles: they must not overwrite a derived one. */
  function isPlaceholderName(name: string): boolean {
    const value = name.trim();
    return value === "" || value === "New chat" || value === t("New chat") || value === "Untitled session" || value === t("Untitled session");
  }

  /** The one place a session record is built, so both save paths agree on the timestamp. */
  function sessionRecordFor(previous: LocalChatSession | undefined): LocalChatSession {
    const now = new Date().toISOString();
    // A session that was never named carries the placeholder in whichever language was
    // active when it was created, so both spellings count as "no title yet".
    const title = isPlaceholderName(sessionName)
      ? conversationTitle(messages, t("New chat"))
      : sessionName;
    // Looking at a conversation is not activity, and neither is a message count: a
    // regenerated reply replaces content without adding a bubble, and deleting a turn
    // removes one. The fingerprint covers both, so the time moves when the text does.
    const fingerprint = transcriptFingerprint(messages);
    const changed = !previous || (previous.fingerprint ? previous.fingerprint !== fingerprint : messages.length !== previous.count);
    return {
      id: currentSessionId,
      name: title,
      createdAt: previous?.createdAt || now,
      updatedAt: changed ? now : (previous.updatedAt || now),
      movedAt: previous ? (messages.length > previous.count ? now : previous.movedAt) : now,
      count: messages.length,
      model: model || previous?.model || "",
      draft,
      messages,
      pinned: previous?.pinned || false,
      fingerprint,
    };
  }

  function persistCurrentSession(): void {
    if (!messages.length && !draft.trim()) return;
    const previous = savedSessions.find((item) => item.id === currentSessionId);
    const record = sessionRecordFor(previous);
    const next = savedSessions.some((item) => item.id === currentSessionId)
      ? savedSessions.map((item) => (item.id === currentSessionId ? record : item))
      : [record, ...savedSessions].slice(0, 200);
    if (record.name !== sessionName) setSessionName(record.name);
    setSavedSessions(next); writeChatSessions(next);
  }

  function createSession(): void {
    cancel();
    persistCurrentSession();
    startFreshSession();
    setActive("Chat");
  }
  function startFreshSession(): string {
    cancel();
    const id = newSessionId();
    // A new chat is empty. Switching only the id left the previous transcript in place,
    // so the next message carried a context the user never chose, and the old
    // conversation reappeared under a second id.
    setMessages([]); setDraft(""); setEditingMessageIndex(null); setError("");
    setAttachments([]); setFollowSignal((value) => value + 1);
    setCurrentSessionId(id);
    updatePlan(null); setOpenStepId(null);
    setSessionName(t("New chat"));
    setActive("Chat");
    window.setTimeout(() => composerRef.current?.focus(), 0);
    return id;
  }
  function openSession(id: string): void {
    if (id === currentSessionId) { setActive("Chat"); return; }
    cancel();
    persistCurrentSession();
    const record = savedSessions.find((item) => item.id === id);
    if (!record) return;
    setCurrentSessionId(record.id); setSessionName(record.name); setMessages(record.messages); setDraft(record.draft || ""); setEditingMessageIndex(null); setModel(record.model || "");
    updatePlan(loadPlan(window.localStorage, record.id)); setOpenStepId(null);
    setActive("Chat"); setFollowSignal((value) => value + 1);
  }
  openSessionRef.current = openSession;
  function togglePinSession(id: string): void {
    setSavedSessions((current) => {
      const next = current.map((item) => item.id === id ? { ...item, pinned: !item.pinned, updatedAt: new Date().toISOString() } : item);
      writeChatSessions(next); return next;
    });
  }
  function clearCurrentConversation(): void {
    const previousMessages = messages;
    const previousDraft = draft;
    const previousId = currentSessionId;
    const previousName = sessionName;
    const previousSessions = savedSessions;
    const previousPlan = planRef.current;
    cancel();
    const nextId = newSessionId();
    setCurrentSessionId(nextId); setSessionName(t("New chat")); setMessages([]); setDraft(""); setEditingMessageIndex(null); setError("");
    updatePlan(null); setOpenStepId(null);
    setSavedSessions((current) => { const next = current.filter((item) => item.id !== previousId); writeChatSessions(next); return next; });
    setFollowSignal((value) => value + 1);
    setToast({ message: t("Conversation cleared"), action: t("Undo"), undo: () => {
      setCurrentSessionId(previousId); setSessionName(previousName); setMessages(previousMessages); setDraft(previousDraft);
      updatePlan(previousPlan);
      setSavedSessions(previousSessions); writeChatSessions(previousSessions); setFollowSignal((value) => value + 1); setToast(null);
    } });
    window.setTimeout(() => setToast((current) => current?.message === t("Conversation cleared") ? null : current), 10000);
  }
  function beginRenameSession(): void { setConversationMenuOpen(false); setRenameDraft(sessionName); setRenamingSession(true); }
  function commitRenameSession(): void {
    const name = renameDraft.trim().slice(0, 80);
    if (!name) { setRenamingSession(false); return; }
    const previous = savedSessions.find((item) => item.id === currentSessionId);
    const now = new Date().toISOString();
    const record: LocalChatSession = { id: currentSessionId, name, createdAt: previous?.createdAt || now, updatedAt: now, movedAt: previous?.movedAt || previous?.updatedAt || now, count: messages.length, model, draft, messages, pinned: previous?.pinned || false };
    const next = savedSessions.some((item) => item.id === currentSessionId)
      ? savedSessions.map((item) => (item.id === currentSessionId ? record : item))
      : [record, ...savedSessions];
    setSessionName(name); setSavedSessions(next); writeChatSessions(next); setRenamingSession(false);
  }
  function toggleCurrentPin(): void {
    const previous = savedSessions.find((item) => item.id === currentSessionId);
    const now = new Date().toISOString();
    const record: LocalChatSession = { id: currentSessionId, name: sessionName, createdAt: previous?.createdAt || now, updatedAt: now, count: messages.length, model, draft, messages, pinned: !previous?.pinned };
    const next = savedSessions.some((item) => item.id === currentSessionId)
      ? savedSessions.map((item) => (item.id === currentSessionId ? record : item))
      : [record, ...savedSessions];
    setSavedSessions(next); writeChatSessions(next);
    setToast({ message: t(record.pinned ? "Conversation pinned" : "Conversation unpinned") });
    window.setTimeout(() => setToast(null), 2200);
  }
  function deleteSession(id: string): void {
    const removed = savedSessions.find((item) => item.id === id);
    const wasActive = id === currentSessionId;
    const snapshot = wasActive ? { name: sessionName, messages, draft } : null;
    const removedPlan = wasActive ? planRef.current : loadPlan(window.localStorage, id);
    // Detach the transcript and the id together, in this handler: a write landing
    // between the two would recreate the deleted conversation under the new id.
    if (wasActive) {
      cancel();
      setMessages([]); setDraft(""); setEditingMessageIndex(null); setSessionName(t("New chat"));
      setCurrentSessionId(newSessionId());
      updatePlan(null); setOpenStepId(null);
    }
    const next = savedSessions.filter((item) => item.id !== id);
    setSavedSessions(next); writeChatSessions(next);
    forgetPlan(window.localStorage, id);
    setToast({ message: t("Conversation deleted"), action: t("Undo"), undo: () => {
      if (removed) { const back = [removed, ...next.filter((item) => item.id !== removed.id)]; setSavedSessions(back); writeChatSessions(back); }
      if (wasActive && snapshot && removed) { setCurrentSessionId(removed.id); setSessionName(snapshot.name); setMessages(snapshot.messages); setDraft(snapshot.draft); if (removedPlan) updatePlan(removedPlan); }
      setToast(null);
    } });
    window.setTimeout(() => setToast((current) => current?.message === t("Conversation deleted") ? null : current), 10000);
  }

  // A scheduled task fires long after the render that registered the listener.
  const sendRef = useRef<(text?: string) => Promise<{ ok: boolean; error?: string }>>(async () => ({ ok: false, error: "not_ready" }));
  const modelRef = useRef(model);
  modelRef.current = model;
  async function send(textOverride?: string, historyOverride?: Message[], carriedImages?: Array<{ mime: string; data: string; name?: string }>): Promise<{ ok: boolean; error?: string }> {
    const typed = (textOverride ?? draft).trim();
    if (!typed && !attachments.length) return { ok: true, error: "empty" };
    // Busy is not sent: a scheduled prompt that found the composer occupied was skipped.
    if (requestRef.current) return { ok: false, error: "busy" };
    if (textOverride === undefined && typed.startsWith("/") && runSlash(typed)) { setDraft(""); return { ok: true }; }
    // A user can invoke an installed skill by its id. DSH documents the same gesture
    // ("its <skill_content> block then appears in this conversation"): the document
    // goes in as the request, so the model follows it without a discovery turn.
    let promptText = typed;
    if (textOverride === undefined && typed.startsWith("/")) {
      const slash = parseSlashCommand(typed);
      const builtin = slash.isCommand && SLASH_COMMANDS.some((row) => row.name === "/" + slash.command);
      if (slash.isCommand && slash.command && !builtin) {
        const loaded = await window.hymnix.skills.read(slash.command).catch(() => null);
        if (loaded && loaded.ok && loaded.content) {
          promptText = "[Skill: " + slash.command + "]\n" + loaded.content + (slash.argument ? "\n\n" + slash.argument : "");
          recordEvidence({ kind: "tool", title: "skill.load", detail: slash.command, status: "ok", durationMs: null });
        }
      }
    }
    const usingCloud = source === "cloud";
    const selectedLocal = models.find((item) => item.name === model);
    // A local model does not have to be resident first: Ollama loads it on the
    // first request. Gating on "loaded" made a freshly picked model impossible to
    // use until the user found the load button.
    const ready = usingCloud ? !!cloudModel.trim() && !!cloudBase.trim() : !!model;
    if (!ready) { setStartupNote(t("Pick a model, start Ollama, or switch to Cloud API.")); window.setTimeout(() => setStartupNote(""), 5000); return { ok: false, error: "no_model" }; }
    // Pictures go to models that can see them. Known text-only local models get the
    // old honest filename notice without a wasted request; cloud, catalog vision
    // models, unknown local tags and retried turns carry the normalized pixels.
    const maySeeImages = usingCloud || remoteActive() || localModelSeesImages(model);
    const built = buildGatewayTurn(promptText, attachments, maySeeImages);
    const text = built.content;
    const sendImages = maySeeImages ? (built.images.length ? built.images : (carriedImages || [])) : [];
    if (built.skipped.length) { setStartupNote(tf("{name} could not be sent as an image.", { name: built.skipped[0] })); window.setTimeout(() => setStartupNote(""), 5000); }
    const history = historyOverride ?? (editingMessageIndex == null ? messages : messages.slice(0, editingMessageIndex));
    const userMessageId = crypto.randomUUID();
const next: Message[] = [...history, { id: userMessageId, role: "user", content: text, at: stamp(), ...(sendImages.length ? { images: sendImages } : {}) }, { role: "assistant", content: "", at: stamp() }];
    setMessages(next); if (textOverride === undefined) setDraft(""); setAttachments([]); setEditingMessageIndex(null); setError("");
    setFollowSignal((current) => current + 1);
    const requestId = crypto.randomUUID(); requestRef.current = requestId; setChatBusy(true);
    transport.current = { startedAt: performance.now(), chars: 0, reasoningStartedAt: null, reasoningMs: 0 };
    // The clock belongs to the turn, not the transcript: a model with no clock guesses the
    // date, and a guess in a changelog or a dated filename is confidently wrong.
    // The workspace's own instructions go in the first thing the model reads. A missing
    // file, an unreadable one, or no workspace at all simply adds nothing.
    let instructionBlock = "";
    try {
      const found = await window.hymnix.workspace.instructions();
      if (found && found.ok) instructionBlock = buildInstructionsBlock(found);
    } catch { instructionBlock = ""; }
    // What skills exist belongs in the prompt: a model that has to guess whether
    // skill.list is worth a call will not call it, and the catalog is the difference
    // between "installed" and "available". Summaries only; the body still comes from
    // skill.load. An empty list adds nothing at all.
    let skillBlock = "";
    try {
      const listing = await window.hymnix.skills.list();
      if (listing && listing.ok !== false) skillBlock = buildSkillCatalog(listing.skills);
    } catch { skillBlock = ""; }
    // The root the tools are relative to: a model that has to guess it guesses wrong,
    // and an absolute path from a guess fails as "out_of_scope".
    const root = await window.hymnix.workspace.current().catch(() => null);
    const rootPath = String(root?.effective || root?.path || "");
    try { await window.hymnix.rewind.beginTurn({ sessionId: currentSessionId, messageId: userMessageId, workspace: rootPath }); }
    catch { /* rewind snapshots are optional */ }
    const envBlock = environmentContextText({ root: rootPath, platform: navigator.platform || "", shell: "" });
    const prompt = [systemPrompt.trim(), composerMode === "code" ? t(CODE_MODE_PROMPT) : "", envBlock, instructionBlock, skillBlock, timeContextText()].filter(Boolean).join("\n\n");
    // One builder for what the model receives, so a folded summary is on the wire
    // exactly where it sits on screen.
    const wire: WireMessage[] = buildWire(next.slice(0, -1), prompt) as WireMessage[];
    // Loop hygiene for this turn only: a nudge after an identical call repeats, never a
    // block, and never a saved message — the wire is thrown away when the turn ends.
    const repeatGuard = new RepeatGuard();
    // Tools belong to Orbit: a plain chat turn stays a plain chat turn, and a
    // model that does not speak tool calls still answers normally.
    let specs = composerMode === "code" ? toolSpecs : undefined;
    if (specs) setLoopState({ round: 1, waitingFor: "" });
    let imagesOnWire = sendImages.length > 0;
    try {
      for (let round = 0; round <= TOOL_ROUND_LIMIT; round += 1) {
        let turn;
        try {
          turn = await streamTurn(wire, requestId, specs);
          if (!turn.calls.length) {
            const fallback = parseTextToolCall(turn.text, specs);
            if (fallback) {
              // Replace the JSON the model printed with a real call, so the
              // transcript shows the tool run rather than a blob of arguments.
              setMessages((current) => current.map((item, index) => index === current.length - 1 && item.role === "assistant" ? { ...item, content: "" } : item));
              recordEvidence({ kind: "tool", title: fallback.name, detail: t("The model asked for this tool as text"), status: "ok", durationMs: null });
              turn = { text: "", calls: [fallback] };
            }
          }
        } catch (reason) {
          // A local model without tool support answers 400 the moment tools are
          // advertised. Dropping them once is better than failing the turn.
          const detail = reason instanceof Error ? reason.message : String(reason);
          if (imagesOnWire && /\b(?:image|images|vision|multimodal|image_url)\b/i.test(detail)) {
            imagesOnWire = false;
            // The endpoint/model refused the picture. Resend this same round with the
            // filename markers only; never loop on the same refusal.
            for (const item of wire) {
              const count = item.images?.length || 0;
              if (!count) continue;
              item.content = [item.content, "[" + count + " image(s) attached, but the current model cannot see images]"].filter(Boolean).join("\n\n");
              delete item.images;
            }
            const dropStoredImages = (item: Message): Message => {
              const count = item.images?.length || 0;
              if (!count) return item;
              const { images: _refused, ...rest } = item;
              return { ...rest, content: [rest.content, "[" + count + " image(s) attached, but the current model cannot see images]"].filter(Boolean).join("\n\n") };
            };
            setMessages((current) => current.map(dropStoredImages));
            setStartupNote(t("This model cannot see images; they were sent as file names only."));
            window.setTimeout(() => setStartupNote(""), 7000);
            continue;
          }
          if (!specs || !/tool|function/i.test(detail)) throw reason;
          specs = undefined;
          setMessages((current) => current.map((item, index) => index === current.length - 1 && item.role === "assistant" ? { ...item, content: "", reasoning: "" } : item));
          recordEvidence({ kind: "tool", title: t("Tools unavailable"), detail: t("This model does not accept tool calls; answering without the plan loop."), status: "error", durationMs: null });
          setToast({ message: t("This model does not accept tool calls; answering without the plan loop.") });
          window.setTimeout(() => setToast(null), 4200);
          continue;
        }
        if (!turn.calls.length) { settleTransport(); break; }
        if (round === TOOL_ROUND_LIMIT) {
          // Say it in the conversation, not only in the evidence tab: the user can
          // then answer "keep going" instead of wondering why the turn went quiet.
          recordEvidence({ kind: "tool", title: t("Tool loop stopped"), detail: tf("{count} rounds without a final answer", { count: String(round) }), status: "error", durationMs: null });
          setMessages((current) => current.concat([{ role: "assistant", content: tf("Stopped after {count} tool rounds with no final answer. Send 'keep going' to continue from where it stopped.", { count: String(round) }), at: new Date().toISOString() }]));
          break;
        }
        wire.push({ role: "assistant", content: turn.text, tool_calls: turn.calls.map((call) => ({ id: call.id, type: "function" as const, function: { name: call.name, arguments: call.arguments } })) });
        // Start every safe sibling before awaiting any of them: the results are still
        // pushed in the order the model asked for, but the waiting overlaps.
        const inflight = new Map<string, Promise<string>>();
        if (turn.calls.length > 1 && turn.calls.every((call) => PARALLEL_SAFE_TOOLS.has(call.name))) {
          // A message with twenty reads should not open twenty at once: the first
          // eight start together and the rest wait for a slot. Order of results is
          // still the order the model asked for.
          let running = 0;
          const waiting: Array<() => void> = [];
          const slot = () => new Promise<void>((resolve) => {
            if (running < PARALLEL_SAFE_LIMIT) { running += 1; resolve(); return; }
            waiting.push(() => { running += 1; resolve(); });
          });
          const free = () => {
            running -= 1;
            const next = waiting.shift();
            if (next) next();
          };
          for (const call of turn.calls) {
            inflight.set(call.id, (async () => {
              await slot();
              try { return await runToolCall(call, round + 1); } finally { free(); }
            })());
          }
        }
        const repeatReminders: string[] = [];
        for (const call of turn.calls) {
          if (requestRef.current !== requestId) return { ok: false, error: "cancelled" };
          setLoopState({ round: round + 1, waitingFor: "" });
          const pending = inflight.get(call.id);
          wire.push({ role: "tool", tool_call_id: call.id, content: pending ? await pending : await runToolCall(call, round + 1) });
          // A reload changed the registry underneath this turn: take the new list so
          // the very next request offers the tools the user just added, instead of
          // making them restart the app the reload was meant to save.
          if (call.name === "mcp.reload") {
            const refreshed = await loadTools();
            if (specs) specs = specsFor(refreshed);
          }
          // Advisory only: the call still ran, and the nudge arrives after every tool
          // result of this round so the assistant/tool sequence stays intact.
          const verdict = repeatGuard.observe(call.name, call.arguments);
          if (verdict.reminder) repeatReminders.push(verdict.reminder);
        }
        for (const reminder of repeatReminders) wire.push({ role: "user", content: reminder });
        if (requestRef.current !== requestId) return { ok: false, error: "cancelled" };
        if (toolImagesRef.current.length) {
          const shots = toolImagesRef.current.splice(0, 4);
          // Anything past the fourth would otherwise ride along on the NEXT round as
          // if the user had attached it; drop it and say so instead.
          const dropped = toolImagesRef.current.splice(0);
          const note = dropped.length ? "\n(" + dropped.length + " more image(s) were not attached)" : "";
          wire.push({ role: "user", content: shots.map((shot) => "[Image: " + shot.name + "]").join("\n") + note, images: shots.map(({ mime, data }) => ({ mime, data })) });
        }
        // A fresh bubble for the next round, so the transcript reads turn by turn.
        setMessages((current) => [...current, { role: "assistant", content: "", at: stamp() }]);
        setFollowSignal((value) => value + 1);
        setLoopState({ round: round + 2, waitingFor: "" });
      }
    } catch (reason) {
      if (requestRef.current !== requestId) return { ok: false, error: "cancelled" };
      setState("degraded");
      const detail = reason instanceof Error ? reason.message : String(reason);
      setMessages((current) => current.map((item, index) => index === current.length - 1 && item.role === "assistant"
        ? { ...item, error: detail || t("Connection lost") } : item));
      return { ok: false, error: detail };
    } finally {
      void window.hymnix.rewind.endTurn(currentSessionId).catch(() => undefined);
      if (requestRef.current === requestId) { requestRef.current = null; setChatBusy(false); setLoopState(null); }
    }
    return { ok: true };
  }
  function settleTransport() {
    const elapsed = performance.now() - transport.current.startedAt;
    const reasoningMs = transport.current.reasoningStartedAt != null ? performance.now() - transport.current.reasoningStartedAt : 0;
    setMessages((current) => {
      const last = current[current.length - 1];
      if (!last || last.role !== "assistant") return current;
      const tokens = estimateTokens(last.content + (last.reasoning || ""));
      const rate = elapsed > 600 && tokens > 0 ? tokens / (elapsed / 1000) : undefined;
      return current.map((item, index) => index === current.length - 1 ? { ...item, tokensPerSecond: rate, reasoningMs: reasoningMs || item.reasoningMs } : item);
    });
  }
  /** /git: the branch and what is dirty, in the conversation, without a model turn. */
  async function showGitStatus(): Promise<void> {
    const answer = await window.hymnix.tools.call({ requestId: "slash-git-" + Date.now(), tool: "repo.status", args: {} }).catch(() => null);
    const payload = answer && answer.ok ? (answer.result as { ok?: boolean; branch?: string; detached?: boolean; ahead?: number; behind?: number; clean?: boolean; count?: number; changed?: Array<{ status: string; path: string }>; error?: string }) : null;
    const inner = payload && payload.ok !== false ? payload : null;
    if (!inner) {
      setToast({ message: t("This workspace is not a git repository") });
      window.setTimeout(() => setToast(null), 3200);
      return;
    }
    const lines = [inner.clean
      ? "Git: " + (inner.detached ? "detached HEAD" : inner.branch) + " · clean"
      : "Git: " + (inner.detached ? "detached HEAD" : inner.branch) + " · " + String(inner.count || 0) + " changed file" + (inner.count === 1 ? "" : "s")];
    if (inner.ahead) lines[0] += " · ahead " + inner.ahead;
    if (inner.behind) lines[0] += " · behind " + inner.behind;
    const changed = inner.changed || [];
    for (const row of changed.slice(0, 12)) lines.push("- " + row.status + " " + row.path);
    if (changed.length > 12) lines.push("- … " + (changed.length - 12) + " more");
    setMessages((current) => current.concat([{ role: "assistant", content: lines.join("\n"), at: stamp() }]));
  }

  /** /diff: the uncommitted patch itself, capped, so a review needs no second window. */
  async function showGitDiff(): Promise<void> {
    // Both views: git diff alone answers "since the last add", so a user who staged
    // everything used to be told there were no changes.
    const call = (staged: boolean) => window.hymnix.tools.call({
      requestId: "slash-diff-" + (staged ? "staged-" : "work-") + Date.now(),
      tool: "repo.diff",
      args: staged ? { staged: true, max_chars: 3000 } : { max_chars: 3000 },
    }).catch(() => null);
    const [workingAnswer, stagedAnswer] = await Promise.all([call(false), call(true)]);
    type DiffView = { ok?: boolean; clean?: boolean; files?: number; added?: number; removed?: number; patch?: string; truncated?: boolean; patch_chars?: number };
    const view = (answer: { ok?: boolean; result?: unknown } | null): DiffView | null => {
      const payload = answer && answer.ok ? (answer.result as DiffView | undefined) : undefined;
      return payload && payload.ok !== false ? payload : null;
    };
    const body = buildDiffReport({ working: view(workingAnswer), staged: view(stagedAnswer) });
    setMessages((current) => current.concat([{ role: "assistant", content: body, at: stamp() }]));
  }

  /** /test [command]: run the suite (or one command) and put the report in the chat. */
  async function runTests(argument: string): Promise<void> {
    const started = Date.now();
    setToast({ message: t("Running the tests…") });
    const answer = await window.hymnix.tools.call({
      requestId: "slash-test-" + started,
      tool: "test.run",
      args: argument ? { command: argument, timeout_s: 240 } : { timeout_s: 240 },
    }).catch(() => null);
    setToast(null);
    const payload = answer && answer.ok ? (answer.result as { success?: boolean; command?: string; exitCode?: number | null; timedOut?: boolean; passed?: number | null; failed?: number | null; failures?: string[]; detail?: string[]; tail?: string; promoted?: boolean; jobId?: string; error?: string }) : null;
    const inner = payload && payload.error === undefined ? payload : null;
    if (!inner) {
      const reason = String((answer && (answer as { error?: string }).error) || (payload && payload.error) || "test_run_failed");
      setMessages((current) => current.concat([{ role: "assistant", content: "Tests: could not run — " + reason, at: stamp() }]));
      return;
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const counts = [
      inner.passed != null ? String(inner.passed) + " passed" : "",
      inner.failed != null ? String(inner.failed) + " failed" : "",
    ].filter(Boolean).join(", ");
    const head = "Tests: " + (inner.success ? "passed" : inner.promoted ? "still running as job " + String(inner.jobId || "") : "failed")
      + (counts ? " · " + counts : "") + " · exit " + String(inner.exitCode ?? "?") + " · " + seconds + "s";
    const lines = [head];
    for (const row of (inner.failures || []).slice(0, 6)) lines.push("- " + row.replace(/\s+/g, " ").slice(0, 160));
    if ((inner.failures || []).length > 6) lines.push("- … " + String((inner.failures || []).length - 6) + " more");
    // A failure is read from the tail: that is where the assertion and the stack are.
    if (!inner.success && !inner.promoted && inner.tail) {
      const tail = String(inner.tail).split(/\r?\n/).slice(-8).join("\n");
      if (tail.trim()) lines.push("", "```", tail, "```");
    }
    if (inner.promoted) lines.push("", "The suite outlived its deadline and kept running; read it with job.output on that id.");
    setMessages((current) => current.concat([{ role: "assistant", content: lines.join("\n"), at: stamp() }]));
  }

  /** /mcp: say which servers are live and why any are not, in the conversation. */
  async function showMcpStatus(): Promise<void> {
    const status = await window.hymnix.mcp.status().catch(() => null);
    if (!status) { setToast({ message: t("MCP status is unavailable") }); window.setTimeout(() => setToast(null), 3200); return; }
    const lines = ["MCP: " + status.servers.length + " server" + (status.servers.length === 1 ? "" : "s") + ", " + status.tools + " tool" + (status.tools === 1 ? "" : "s") + "."];
    for (const server of status.servers) lines.push("- " + server.id + (server.alive === false ? " (exited)" : server.responsive === false ? " (not responding)" : "") + ": " + server.tools.length + " tool" + (server.tools.length === 1 ? "" : "s") + (server.tools.length ? " (" + server.tools.slice(0, 6).join(", ") + (server.tools.length > 6 ? ", …" : "") + ")" : ""));
    for (const error of status.errors) lines.push("- " + error);
    if (!status.servers.length && !status.errors.length) lines.push("No mcp.json was configured for this profile.");
    setMessages((current) => current.concat([{ role: "assistant", content: lines.join("\n"), at: stamp() }]));
  }

  function contextUsageNow() {
const promptText = [systemPrompt.trim(), composerMode === "code" ? t(CODE_MODE_PROMPT) : ""].filter(Boolean).join("\n\n");
const systemTokens = estimateTokens(promptText);
const toolTokens = composerMode === "code" ? estimateTokens(JSON.stringify(toolSpecsRef.current || [])) : 0;
const conversationTokens = estimateTokens(messages.map((item) => item.content || "").join(" "));
const used = systemTokens + toolTokens + conversationTokens;
const budget = Math.max(1, contextBudget);
const scale = Math.max(budget, used) || 1;
return {
  systemTokens, toolTokens, conversationTokens, used, budget,
  percent: Math.round((used / budget) * 100),
  systemPct: (systemTokens / scale) * 100,
  toolsPct: (toolTokens / scale) * 100,
  conversationPct: (conversationTokens / scale) * 100,
};
}
function contextEvolutionNow() {
let cumulative = 0;
return messages.map((item, index) => {
const tokens = estimateTokens(item.content || "");
cumulative += tokens;
return { key: item.id || index, role: item.role, tokens, cumulative, folded: Boolean(item.folded), preview: String(item.content || "").replace(/\s+/g, " ").trim().slice(0, 72) };
}).slice(-8);
}
function showContextStatus(): void {
const usage = contextUsageNow();
const evolution = contextEvolutionNow();
const folded = messages.filter((item) => item.folded).length;
const lines = [
  "### " + t("Context"),
  tf("Used ~{used} of ~{budget} tokens ({percent}%)", { used: String(usage.used), budget: String(usage.budget), percent: String(usage.percent) }),
  t("System prompt") + ": ~" + usage.systemTokens,
  t("Tool schemas") + ": ~" + usage.toolTokens,
  t("Conversation") + ": ~" + usage.conversationTokens + " · " + tf("{count} messages", { count: String(messages.length) }),
];
if (folded) lines.push(tf("Folded messages: {count}", { count: String(folded) }));
if (evolution.length) {
  lines.push("", t("Recent context"));
  for (const row of evolution) lines.push("- " + (row.folded ? t("Folded") : row.role === "user" ? t("You") : t("Assistant")) + " · ~" + row.tokens + " → ~" + row.cumulative + " · " + row.preview);
}
setMessages((current) => [...current, { role: "assistant", content: lines.join("\n"), at: stamp() }]);
setFollowSignal((value) => value + 1);
}
function captureChatSelection(event: { target: EventTarget | null }): void {
  const target = event.target as Element | null;
  if (target?.closest(".selection-side-button")) return;
  const selection = window.getSelection();
  const text = selection?.toString().trim() || "";
  if (!text || !selection?.anchorNode) { setSideSelection(null); return; }
  const anchor = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement;
  if (!anchor?.closest(".chat-viewport")) { setSideSelection(null); return; }
  const range = selection.rangeCount ? selection.getRangeAt(0) : null;
  const rect = range?.getBoundingClientRect();
  if (!rect) { setSideSelection(null); return; }
  setSideSelection({ text: text.slice(0, 4000), x: Math.max(70, Math.min(window.innerWidth - 70, rect.left + rect.width / 2)), y: Math.max(64, rect.top - 6) });
}
function createSideChat(selection?: string): void {
  const id = "side-" + crypto.randomUUID();
  const now = new Date().toISOString();
  const fork = messages.filter((message) => (message.content || "").trim() || message.error).map((message) => { const { images: _images, ...rest } = message; return rest; });
  const row: SideChat = { id, parentId: currentSessionId, title: tf("Side chat {count}", { count: String(parentSideChats.length + 1) }), createdAt: now, updatedAt: now, messages: fork, forkCount: fork.length };
  setSideChats((current) => [row, ...current].slice(0, 50));
  setActiveSideChatId(id);
  setSideDraft(selection ? "> " + selection.replace(/\r?\n/g, "\n> ") + "\n\n" : "");
  setSessionPanelOpen(true);
  window.setTimeout(() => sideComposerRef.current?.focus(), 0);
}
createSideChatRef.current = createSideChat;
function cancelActiveSideChat(): void {
  const active = sideActiveRef.current;
  if (!active) return;
  sideActiveRef.current = null;
  sideRequestRef.current = null;
  void window.hymnix.gateway.cancelChat(active.requestId);
  setSideChats((current) => current.map((row) => row.id === active.sideId ? { ...row, updatedAt: new Date().toISOString(), messages: row.messages.map((message) => message.id === active.assistantId && !message.content && !message.error ? { ...message, error: t("Stopped") } : message) } : row));
  setSideBusy(false);
}
function removeSideChat(id: string): void {
  if (sideActiveRef.current?.sideId === id) cancelActiveSideChat();
  setSideChats((current) => current.filter((row) => row.id !== id));
  if (activeSideChatId === id) { setActiveSideChatId(null); setSideDraft(""); }
}
async function sendSideChat(textOverride?: string): Promise<void> {
  const target = activeSideChat;
  const text = (textOverride ?? sideDraft).trim();
  if (!target || !text || sideBusy) return;
  const cloudTurn = source === "cloud";
  const chatBase = cloudTurn ? cloudBase.trim() : (remoteActive() ? serverBase.trim() : gatewayBase);
  const chatModel = cloudTurn ? (cloudModel.trim() || model) : model;
  const ready = Boolean(sideTurnMockRef.current) || (cloudTurn ? Boolean(chatBase && chatModel) : Boolean(chatModel));
  if (!ready) {
    setToast({ message: t("Pick a model, start Ollama, or switch to Cloud API.") });
    window.setTimeout(() => setToast(null), 3200);
    return;
  }
  const requestId = "side-" + crypto.randomUUID();
  const sideSessionId = "side-" + target.id;
  sideRequestRef.current = requestId;
  const now = new Date().toISOString();
  let assistantId = crypto.randomUUID();
  sideActiveRef.current = { sideId: target.id, parentId: target.parentId, requestId, assistantId };
  const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: text, at: now };
  setSideDraft("");
  setSideBusy(true);
  setSideChats((current) => current.map((row) => row.id === target.id ? { ...row, updatedAt: now, messages: [...row.messages, userMessage, { id: assistantId, role: "assistant", content: "", at: now }] } : row));
  const updateAssistant = (update: (message: ChatMessage) => ChatMessage) => {
    setSideChats((current) => current.map((row) => row.id === target.id ? { ...row, updatedAt: new Date().toISOString(), messages: row.messages.map((message) => message.id === assistantId ? update(message) : message) } : row));
  };
  try {
    let instructionBlock = "";
    try { const found = await window.hymnix.workspace.instructions(); if (found && found.ok) instructionBlock = buildInstructionsBlock(found); } catch { instructionBlock = ""; }
    let skillBlock = "";
    try { const listing = await window.hymnix.skills.list(); if (listing && listing.ok !== false) skillBlock = buildSkillCatalog(listing.skills); } catch { skillBlock = ""; }
    const root = await window.hymnix.workspace.current().catch(() => null);
    const rootPath = String((root as { effective?: string; path?: string } | null)?.effective || (root as { path?: string } | null)?.path || "");
    try { await window.hymnix.rewind.beginTurn({ sessionId: sideSessionId, messageId: userMessage.id || ("side-msg-" + Date.now()), workspace: rootPath }); } catch { /* snapshots are optional */ }
    const envBlock = environmentContextText({ root: rootPath, platform: navigator.platform || "", shell: "" });
    const prompt = [systemPrompt.trim(), composerMode === "code" ? t(CODE_MODE_PROMPT) : "", envBlock, instructionBlock, skillBlock, timeContextText()].filter(Boolean).join("\n\n");
    const wire: WireMessage[] = buildWire([...target.messages, userMessage] as unknown as Message[], prompt) as WireMessage[];
    const sideToolImages: Array<{ mime: string; data: string; name: string }> = [];
    let sidePlan: PlanState | null = loadPlan(window.localStorage, sideSessionId);
    const sideTodo = { id: sideSessionId, get: () => sidePlan, set: (next: PlanState | null) => { sidePlan = next; savePlan(window.localStorage, sideSessionId, next); } };
    let sideGoal: Goal | null = null;
    try { const all = JSON.parse(window.localStorage.getItem("hymnix.goals.v1") || "{}") as Record<string, Goal>; sideGoal = all[sideSessionId] || null; } catch { sideGoal = null; }
    const sideGoalStore = { id: sideSessionId, get: () => sideGoal, set: (next: Goal | null) => { sideGoal = next; try { const all = JSON.parse(window.localStorage.getItem("hymnix.goals.v1") || "{}") as Record<string, Goal>; if (next) all[sideSessionId] = next; else delete all[sideSessionId]; window.localStorage.setItem("hymnix.goals.v1", JSON.stringify(all)); } catch { /* storage is best-effort */ } } };
    let sideDeliverables: Deliverable[] = Array.isArray(target.deliverables) ? [...target.deliverables] : [];
    const sidePresent = { get: () => sideDeliverables, set: (next: Deliverable[]) => { sideDeliverables = next; setSideChats((current) => current.map((row) => row.id === target.id ? { ...row, deliverables: next } : row)); } };
    const sideSpecs = toolSpecs.filter((tool) => { const name = (tool as { function?: { name?: string } } | null)?.function?.name; return !name || !SIDE_CHAT_EXCLUDED_TOOLS.has(name); });
    let specs: unknown[] | undefined = composerMode === "code" ? sideSpecs : undefined;
    let droppedSpecs = false;
    const mockTurns = sideTurnMockRef.current;
    for (let round = 0; round <= TOOL_ROUND_LIMIT; round += 1) {
      if (sideRequestRef.current !== requestId) break;
      if (round > 0) {
        const previousId = assistantId;
        assistantId = crypto.randomUUID();
        if (sideActiveRef.current?.requestId === requestId) sideActiveRef.current.assistantId = assistantId;
        const nextId = assistantId;
        setSideChats((current) => current.map((row) => row.id === target.id ? { ...row, messages: (() => {
          const cleaned = row.messages.filter((message) => !(message.id === previousId && !message.content && !message.error));
          return [...cleaned, { id: nextId, role: "assistant" as const, content: "", at: new Date().toISOString() }];
        })() } : row));
      }
      let turn: { text: string; calls: ToolCallPart[] };
      try {
        if (mockTurns) {
          const scripted = mockTurns[round];
          if (!scripted) throw new Error("side mock exhausted");
          turn = scripted;
          if (turn.text) {
            for (let offset = 0; offset < turn.text.length; offset += 12) {
              if (sideRequestRef.current !== requestId) break;
              const chunk = turn.text.slice(offset, offset + 12);
              updateAssistant((message) => ({ ...message, content: message.content + chunk }));
              await new Promise((resolve) => window.setTimeout(resolve, 8));
            }
          }
        } else {
          turn = await streamTurnFor(wire, requestId, specs, {
            isActive: () => sideRequestRef.current === requestId,
            onText: (content, thinking) => updateAssistant((message) => ({ ...message, content: message.content + content, reasoning: (message.reasoning || "") + thinking })),
          });
        }
      } catch (reason) {
        const detail = reason instanceof Error ? reason.message : String(reason);
        if (!mockTurns && specs && !droppedSpecs && /tool|function/i.test(detail)) { droppedSpecs = true; specs = undefined; continue; }
        throw reason;
      }
      if (sideRequestRef.current !== requestId) break;
      if (!turn.calls.length) break;
      if (round === TOOL_ROUND_LIMIT) {
        updateAssistant((message) => ({ ...message, error: tf("Stopped after {count} tool rounds with no final answer. Send 'keep going' to continue from where it stopped.", { count: String(round) }) }));
        break;
      }
      wire.push({ role: "assistant", content: turn.text, tool_calls: turn.calls.map((call) => ({ id: call.id, type: "function" as const, function: { name: call.name, arguments: call.arguments } })) });
      for (const call of turn.calls) {
        if (sideRequestRef.current !== requestId) break;
        const result = await runToolCall(call, round + 1, { origin: tf("Side chat: {name}", { name: target.title }), isActive: () => sideRequestRef.current === requestId, toolImages: sideToolImages, todo: sideTodo, goal: sideGoalStore, present: sidePresent });
        wire.push({ role: "tool", tool_call_id: call.id, content: result });
      }
      if (sideToolImages.length) {
        const shots = sideToolImages.splice(0, 4);
        const dropped = sideToolImages.splice(0);
        const note = dropped.length ? "\n(" + dropped.length + " more image(s) were not attached)" : "";
        wire.push({ role: "user", content: shots.map((shot) => "[Image: " + shot.name + "]").join("\n") + note, images: shots.map(({ mime, data }) => ({ mime, data })) });
      }
    }
  } catch (reason) {
    const detail = reason instanceof Error ? reason.message : String(reason);
    updateAssistant((message) => ({ ...message, error: detail || t("Connection lost") }));
  } finally {
    void window.hymnix.rewind.endTurn(sideSessionId).catch(() => undefined);
    if (sideRequestRef.current === requestId) {
      sideRequestRef.current = null;
      sideActiveRef.current = null;
      updateAssistant((message) => (message.content || message.error ? message : { ...message, error: t("Connection lost") }));
      setSideBusy(false);
    }
  }
}

function runSlash(input: string): boolean {
    const { command, argument, isCommand } = parseSlashCommand(input);
    if (!isCommand) return false;
    if (command === "model") {
      if (!argument) { setToast({ message: t("Usage: /model <name>") }); window.setTimeout(() => setToast(null), 3200); return true; }
      const match = models.find((item) => item.name.toLowerCase() === argument.toLowerCase()) || models.find((item) => item.name.toLowerCase().includes(argument.toLowerCase()));
      if (!match) { setToast({ message: tf("No model matches {name}", { name: argument }) }); window.setTimeout(() => setToast(null), 3200); return true; }
      setModel(match.name); setToast({ message: tf("Model switched to {name}", { name: match.name }) }); window.setTimeout(() => setToast(null), 2400);
      return true;
    }
    if (command === "side") { createSideChat(); return true; }
if (command === "context") { showContextStatus(); return true; }
if (command === "mcp") { void showMcpStatus(); return true; }
    if (command === "git") { void showGitStatus(); return true; }
    if (command === "diff") { void showGitDiff(); return true; }
    if (command === "test") { void runTests(argument); return true; }
    if (command === "rewind" || command === "undo") { openRewindPicker(); return true; }
    if (command === "office") { void openOfficePreview(argument); return true; }
    if (command === "docx" || command === "pptx" || command === "xlsx") { void exportConversationOffice(command, argument); return true; }
if (command === "clear") { clearCurrentConversation(); return true; }
    if (command === "compact") { compactNow(); return true; }
    if (command === "export") { void exportChat(argument); return true; }
    if (command === "html") { void exportChatHtml(argument); return true; }
    if (command === "json") { void exportChatJson(argument); return true; }
    if (command === "copy") { void copyLastReply(); return true; }
    if (command === "system") {
      setSystemPrompt(argument);
      setToast({ message: argument ? t("System prompt set") : t("System prompt cleared") });
      window.setTimeout(() => setToast(null), 2400);
      return true;
    }
    return false;
  }
  /** The drop handler is installed once on the window, so it reaches the newest addFiles. */
  const addFilesRef = useRef<(files: FileList | File[]) => Promise<void>>(async () => undefined);
  async function addFiles(files: FileList | File[]): Promise<void> {
    const picked: Attachment[] = [];
    for (const file of Array.from(files).slice(0, 6)) {
      if (file.size > 5_000_000) { setStartupNote(tf("{name} is larger than 5 MB and was skipped.", { name: file.name })); window.setTimeout(() => setStartupNote(""), 5000); continue; }
      const kind: Attachment["kind"] = file.type.startsWith("image/") ? "image"
        : (/^(text\/|application\/(json|xml|javascript))/i.test(file.type) || /\.(txt|md|json|js|ts|tsx|css|html|py|sh|yml|yaml|log|csv)$/i.test(file.name)) ? "text" : "file";
      let body: string | undefined;
      if (kind === "text") { try { body = (await file.text()).slice(0, 20000); } catch { /* unreadable file */ } }
      // An image is read as a data URL so the provider can actually receive it; above
      // the cap it stays a name and the message says so.
      let dataUrl: string | undefined;
      if (kind === "image" && file.size <= 5_000_000) {
        try {
          const raw = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("read_failed")); reader.readAsDataURL(file); });
          // Check magic bytes and fit the picture before it rides with the turn. The
          // main process has already normalized read_image this way; composer images
          // used to stop at a raw 2 MB data URL that no model ever received.
          const fitted = await window.hymnix.files.normalizeImage(raw).catch(() => null);
          if (fitted?.ok && fitted.mime && fitted.data) dataUrl = "data:" + fitted.mime + ";base64," + fitted.data;
        } catch { /* keep the name only */ }
      }
      picked.push({ id: crypto.randomUUID(), name: file.name, size: file.size, kind, text: body, ...(dataUrl ? { dataUrl } : {}) });
    }
    if (picked.length) setAttachments((current) => [...current, ...picked].slice(0, 6));
  }
  addFilesRef.current = addFiles;
  function retryMessage(index: number): void {
    if (requestRef.current) return;
    let userIndex = index;
    while (userIndex >= 0 && messages[userIndex].role !== "user") userIndex--;
    if (userIndex < 0) return;
    void send(messages[userIndex].content, messages.slice(0, userIndex), messages[userIndex].images);
  }
  function branchFrom(index: number): void {
    // Branching replaces the conversation, so the previous stream must stop:
    // its deltas only carry a request id and would append to the new session.
    cancel();
    persistCurrentSession();
    const branch = messages.slice(0, index + 1);
    const now = new Date().toISOString();
    const record: LocalChatSession = { id: newSessionId(), name: tf("Branch of {name}", { name: sessionName }), createdAt: now, updatedAt: now, count: branch.length, model, draft: "", messages: branch, pinned: false };
    const next = [record, ...savedSessions].slice(0, 200);
    setSavedSessions(next); writeChatSessions(next);
    setCurrentSessionId(record.id); setSessionName(record.name); setMessages(branch); setDraft(""); setActive("Chat");
    updatePlan(null); setOpenStepId(null);
    setFollowSignal((value) => value + 1);
    setToast({ message: t("Branched into a new conversation") });
    window.setTimeout(() => setToast(null), 2400);
  }
  function cancel() {
    if (!requestRef.current) return;
    window.hymnix.gateway.cancelChat(requestRef.current);
    requestRef.current = null;
    setChatBusy(false);
    // Leave a visible marker: a stopped reply used to look like a truncated one
    // with no way to tell it apart from a finished answer.
    setMessages((current) => {
      const last = current[current.length - 1];
      if (!last || last.role !== "assistant" || last.error) return current;
      // A manual stop is a fact, not a guess about whether content arrived.
        return current.map((item, index) => index === current.length - 1 ? { ...item, stopped: true, tokensPerSecond: undefined } : item);
    });
  }
  function editMessage(index: number): void {
    if (requestRef.current) return;
    const message = messages[index];
    if (!message || message.role !== "user") return;
    setEditingMessageIndex(index); setDraft(message.content); window.setTimeout(() => composerRef.current?.focus(), 0);
  }
  function regenerateMessage(index: number): void {
    if (requestRef.current) return;
    let userIndex = index - 1;
    while (userIndex >= 0 && messages[userIndex].role !== "user") userIndex--;
    if (userIndex < 0) return;
    void send(messages[userIndex].content, messages.slice(0, userIndex), messages[userIndex].images);
  }
  function deleteMessageTurn(index: number): void {
    if (requestRef.current) return;
    const previous = messages;
    let start = index;
    while (start > 0 && messages[start].role !== "user") start--;
    if (messages[start]?.role !== "user") start = index;
    let end = start + 1;
    while (end < messages.length && messages[end].role !== "user") end++;
    if (end <= start) return;
    setMessages([...messages.slice(0, start), ...messages.slice(end)]);
    if (editingMessageIndex != null && editingMessageIndex >= start) { setEditingMessageIndex(null); setDraft(""); }
    setToast({ message: t("Turn deleted"), action: t("Undo"), undo: () => { setMessages(previous); setToast(null); } });
    window.setTimeout(() => setToast((current) => current?.message === t("Turn deleted") ? null : current), 10000);
  }
  async function rewindSideChatFiles(sideId: string, messageId: string | undefined): Promise<void> {
    if (!messageId) return;
    const root = await window.hymnix.workspace.current().catch(() => null);
    const workspacePath = String(root?.effective || root?.path || "");
    const sessionId = "side-" + sideId;
    try {
      const preview = await window.hymnix.rewind.preview({ sessionId, messageId, workspace: workspacePath });
      if (!preview.ok) { setToast({ message: t("Could not restore files") }); window.setTimeout(() => setToast(null), 3200); return; }
      if (!preview.available || !preview.changes.length) { setToast({ message: t("No file changes to rewind for this message") }); window.setTimeout(() => setToast(null), 3200); return; }
      const result = await window.hymnix.rewind.restore({ sessionId, messageId, workspace: workspacePath });
      if (!result.ok) { setToast({ message: t("Could not restore files") }); window.setTimeout(() => setToast(null), 3600); return; }
      const count = (result.restored?.length || 0) + (result.deleted?.length || 0);
      setToast({ message: tf("Files rewound: {count}", { count: String(count) }) }); window.setTimeout(() => setToast(null), 3200);
    } catch { setToast({ message: t("Could not restore files") }); window.setTimeout(() => setToast(null), 3600); }
  }
  async function openRewind(index: number): Promise<void> {
if (requestRef.current) return;
const message = messages[index];
if (!message || message.role !== "user") return;
let preview: RewindPreview = { ok: true, available: false, changes: [] };
let workspacePath = filesRoot;
if (!workspacePath) { const root = await window.hymnix.workspace.current().catch(() => null); workspacePath = String(root?.effective || root?.path || ""); }
if (message.id) {
try { preview = await window.hymnix.rewind.preview({ sessionId: currentSessionId, messageId: message.id, workspace: workspacePath }); }
catch { preview = { ok: false, available: false, changes: [] }; }
}
setRewindPickerOpen(false);
setRewindPrompt({ index, messageId: message.id, text: message.content, workspace: workspacePath, preview });
}
function applyConversationRewind(index: number): void {
const message = messages[index];
if (!message || message.role !== "user") return;
setMessages(messages.slice(0, index));
setDraft(message.content);
setEditingMessageIndex(null);
setAttachments([]);
setError("");
updatePlan(null);
setOpenStepId(null);
setFollowSignal((value) => value + 1);
setRewindPrompt(null);
window.setTimeout(() => composerRef.current?.focus(), 0);
}
async function confirmRewind(restoreFiles: boolean): Promise<void> {
const target = rewindPrompt;
if (!target || target.busy || requestRef.current) return;
let restoredCount = 0;
if (restoreFiles) {
if (!target.messageId) return;
setRewindPrompt({ ...target, busy: true });
let result;
try { result = await window.hymnix.rewind.restore({ sessionId: currentSessionId, messageId: target.messageId, workspace: target.workspace || filesRoot || "" }); }
catch { result = { ok: false }; }
if (!result.ok) {
setRewindPrompt({ ...target, busy: false });
setToast({ message: t("Could not restore files") });
window.setTimeout(() => setToast(null), 3200);
return;
}
restoredCount = (result.restored?.length || 0) + (result.deleted?.length || 0);
}
applyConversationRewind(target.index);
setToast({ message: restoreFiles ? tf("Rewound and restored {count} files", { count: String(restoredCount) }) : t("Rewound to before this message") });
window.setTimeout(() => setToast(null), 3200);
}
function openRewindPicker(): void {
if (requestRef.current) return;
if (!messages.some((message) => message.role === "user")) { setToast({ message: t("No messages to rewind") }); window.setTimeout(() => setToast(null), 2600); return; }
setRewindPickerOpen(true);
}
function resizeComposer(): void {
    const element = composerRef.current;
    if (!element) return;
    element.style.height = "auto";
    const line = Number.parseFloat(getComputedStyle(element).lineHeight) || 20;
    element.style.height = Math.min(element.scrollHeight, line * 8 + 10) + "px";
    element.style.overflowY = element.scrollHeight > line * 8 + 12 ? "auto" : "hidden";
  }
  useEffect(() => { resizeComposer(); }, [draft, active]);

  async function modelAction(action: "start" | "stop" | "delete", name: string, force = false) {
    // Unloading the model that is producing the current reply is destructive; ask first.
    // The confirmation path passes force, because cancel() only schedules a state
    // update: reading chatBusy again in the same tick re-opened the dialog forever.
    if (!force && action === "stop" && chatBusy && model === name) { setUnloadTarget(name); return; }
    setModelBusy(name); setModelNote("");
    try { if (action === "start") await window.hymnix.models.start(name); if (action === "stop") await window.hymnix.models.stop(name); if (action === "delete") await window.hymnix.models.remove(name); await loadModels(); }
    catch (reason) { setModelNote(reason instanceof Error ? reason.message : String(reason)); }
    finally { setModelBusy(""); }
  }
  async function confirmStopAndUnload(): Promise<void> {
    const name = unloadTarget;
    if (!name) return;
    setUnloadTarget(null);
    cancel();
    await modelAction("stop", name, true);
  }
  async function pullModelByName(name: string, resume = false): Promise<"complete" | "paused" | "cancelled" | "failed" | "busy" | "remote"> {
    if (remoteActive()) return "remote";
    if (downloadRequest.current || (pausedModel.current && (!resume || pausedModel.current !== name))) return "busy";
    if (!resume) {
      const sizeGb = catalogSizeGb(name);
      if (sizeGb) {
        try {
          const disk = await window.hymnix.system.disk("");
          const need = sizeGb * 1.1;
          const freeGb = (disk?.free ?? 0) / 1_000_000_000;
          if (disk?.free && freeGb < need) {
            setDownload({ requestId: "", model: name, phase: "failed", error: tf("Needs {need} GB, you have {free} GB free.", { need: need.toFixed(1), free: freeGb.toFixed(1) }) });
            return "failed";
          }
        } catch { /* disk probe unavailable: continue */ }
      }
    }
    const requestId = crypto.randomUUID();
    downloadRequest.current = requestId;
    downloadStop.current = null;
    pausedModel.current = null;
    setModelNote("");
    setDownload({ requestId, model: name, phase: "downloading" });
    const trackProgress = trackDownloadProgress();
    try {
      const result = await window.hymnix.models.pullStream({ requestId, model: name, onProgress: (progress) => {
        if (downloadRequest.current !== requestId || downloadStop.current) return;
        const metrics = trackProgress(progress);
        setDownload((current) => current?.requestId === requestId && current.phase === "downloading" ? {
          ...current, ...metrics,
        } : current);
      } });
      if (result.cancelled && downloadStop.current === "pause") {
        pausedModel.current = name;
        setDownload((current) => current?.requestId === requestId
          ? { ...current, phase: "paused", bytesPerSecond: undefined } : current);
        return "paused";
      }
      if (result.cancelled) {
        setDownload({ requestId, model: name, phase: "cancelled" });
        return "cancelled";
      }
    } catch (reason) {
      if (resume) pausedModel.current = name;
      setDownload({ requestId, model: name, phase: resume ? "paused" : "failed", error: pullErrorMessage(reason) });
      return "failed";
    } finally {
      downloadRequest.current = null;
      downloadStop.current = null;
    }
    setDownload({ requestId, model: name, phase: "complete" });
    void window.hymnix.system.notify({ title: t("Download complete"), body: tf("{model} is ready to load.", { model: name }) }).catch(() => undefined);
    void loadModels();
    return "complete";
  }

  function stopModelDownload(action: "pause" | "cancel") {
    if (action === "cancel" && pausedModel.current) {
      pausedModel.current = null;
      setDownload((current) => current?.phase === "paused" ? { ...current, phase: "cancelled", error: undefined } : current);
      return;
    }
    const requestId = downloadRequest.current;
    if (!requestId || downloadStop.current) return;
    downloadStop.current = action;
    setDownload((current) => current?.requestId === requestId && current.phase === "downloading"
      ? { ...current, phase: action === "pause" ? "pausing" : "cancelling", error: undefined } : current);
    try {
      window.hymnix.models.cancelPull(requestId);
    } catch (reason) {
      downloadStop.current = null;
      setDownload((current) => current?.requestId === requestId
        ? { ...current, phase: "downloading", error: pullErrorMessage(reason) } : current);
    }
  }

  function resumeModelDownload() {
    const name = pausedModel.current;
    if (!name) return;
    void pullModelByName(name, true).then((result) => {
      if (result === "complete") setPullName((current) => current.trim() === name ? "" : current);
    });
  }

  async function pullModel() {
    const name = pullName.trim();
    if (!name) return;
    if (await pullModelByName(name) === "complete") {
      setPullName((current) => current.trim() === name ? "" : current);
    }
  }

  async function chooseWorkspace() {
    setFilesBusy(true); setFilesError("");
    try {
      const root: any = await window.hymnix.workspace.choose();
      if (!root?.path) { setFilesError(t("No workspace selected")); return; }
      setFilesRoot(root.path);
      setWorkspace(root.path.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).pop() || t("Workspace"));
      const tree: any = await window.hymnix.files.tree({ path: root.path, depth: 2, limit: 400 });
      setFileEntries(tree?.results || []);
    } catch (reason) { setFilesError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setFilesBusy(false); }
  }
  async function searchFiles() {
    if (!filesRoot || !fileQuery.trim()) return;
    setFilesBusy(true); setFilesError("");
    try { const result: any = await window.hymnix.files.search({ query: fileQuery.trim(), path: filesRoot, limit: 60 }); setFileHits(result?.results || []); }
    catch (reason) { setFilesError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setFilesBusy(false); }
  }
  async function readFile(path: string) {
    setFilesBusy(true); setFilesError("");
    try { const result: any = await window.hymnix.files.read({ path, start: 1, lines: 400 }); setFileText(String(result?.text || "")); void openPreview(path); }
    catch (reason) { setFilesError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setFilesBusy(false); }
  }
  async function loadHistory() {
    setHistoryBusy(true); setHistoryError("");
    try { const api: any = window.hymnix; const result = await api.adminHistory(adminKey.trim(), { limit: 100, days: 7 }); setHistory(result?.items || []); }
    catch (reason) { setHistoryError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setHistoryBusy(false); }
  }
  async function loadStatus() {
    try { const api: any = window.hymnix; setStatusData(await api.gateway.adminStatus(adminKey.trim())); setStatusError(""); }
    catch (reason) { setStatusError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function loadLogs() {
    try { const api: any = window.hymnix; const result = await api.gateway.adminErrors(adminKey.trim(), 50); setLogItems(Array.isArray(result) ? result : []); setLogError(""); }
    catch (reason) { setLogError(reason instanceof Error ? reason.message : String(reason)); }
  }

  function push(tag: Entry["tag"], text: string) { setTermEntries((current) => [...current, { time: stamp(), tag, text }]); }

  function termOut(tag: "sys" | "out" | "err", text: string) {
    setTermEntries((current) => [...current, { time: stamp(), tag, text }]);
  }

  async function runTerminalBridge(args: string[]) {
    const action = args[0]?.toLowerCase();
    if (args.length !== 1 || (action !== "on" && action !== "off" && action !== "status" && action !== "inbox")) {
      termOut("err", "bridge on | bridge status | bridge inbox | bridge off");
      return;
    }
    if (bridgeBusy.current) return;
    bridgeBusy.current = true;
    termOut("sys", "> bridge " + action);
    try {
      const result = await window.hymnix.terminal.bridge(action);
      if (!result.enabled) {
        setBridgeConnection(null);
        setBridgeReplies([]);
        termOut("sys", t("Local reply bridge is off."));
        return;
      }
      if (action === "on" && result.endpoint && result.token) {
        setBridgeConnection({ endpoint: result.endpoint, token: result.token });
        termOut("sys", t("Local reply bridge is on. Run bridge inbox to read replies."));
      } else if (action === "status") {
        termOut("sys", tf("Local reply bridge is on. Pending replies: {count}", { count: String(result.pending ?? 0) }));
      } else if (action === "inbox") {
        if (result.replies?.length) setBridgeReplies(result.replies);
        else { setBridgeReplies([]); termOut("sys", t("No new bridge replies.")); }
      }
    } catch (reason) {
      termOut("err", reason instanceof Error ? reason.message : String(reason));
    } finally {
      bridgeBusy.current = false;
    }
  }

  async function runTerm() {
    const raw = termCmd.trim();
    if (!raw || termBusy) return;
    const [cmd, ...args] = raw.split(/\s+/);
    const name = cmd.toLowerCase();
    setTermCmd("");
    if (name === "bridge") {
      await runTerminalBridge(args);
      return;
    }
    termOut("sys", "> " + raw);
    termHistory.current = [...termHistory.current, raw];
    termCursor.current = termHistory.current.length;
    try {
      switch (name) {
        case "help":
          termOut("sys", "help · status · version · models · model <name> · start <name> · stop <name> · pull <name>");
          termOut("sys", "tunnel on|off|restart|status · hardware · ps · dir · logtail · export · open <url>");
          termOut("sys", "config · get <key> · set <key> <value> · quota <n> · billing on|off · lang en|zh · clear");
          termOut("sys", "bridge on | bridge status | bridge inbox | bridge off");
          termOut("sys", "其它命令交给工作区 shell 执行");
          return;
        case "clear":
          setTermEntries([]);
          setBridgeReplies([]);
          return;
        case "status":
          termOut("sys", "gateway=" + state + " models=" + models.length + " model=" + (model || "-") + " cwd=" + (filesRoot || "-"));
          termOut("sys", "tunnel=" + tunnelState + " url=" + (tunnelUrl || "-"));
          return;
        case "version":
          termOut("sys", "Hymnix Orbit " + __APP_VERSION__ + " · gateway " + (health?.gateway || "-"));
          return;
        case "models":
          termOut("sys", models.length ? models.map((item) => item.name + (item.loaded ? "*" : "")).join("  ") : "没有已安装模型");
          return;
        case "model": {
          if (!args[0]) { termOut("err", "usage: model <name>"); return; }
          setModel(args[0]);
          termOut("sys", "current model = " + args[0]);
          return;
        }
        case "start":
        case "stop": {
          if (!args[0]) { termOut("err", "usage: " + name + " <name>"); return; }
          await modelAction(name === "start" ? "start" : "stop", args[0]);
          termOut("sys", name + " " + args[0] + " -> done");
          return;
        }
        case "pull": {
          if (!args[0]) { termOut("err", "usage: pull <name>"); return; }
          const result = await pullModelByName(args[0]);
          const outcome = {
            complete: "Download complete: {model}", cancelled: "Download cancelled: {model}", paused: "Download paused: {model}",
            failed: "Download failed: {model}", busy: "Resume or cancel the current model download first.",
            remote: "Switch to local mode to download models.",
          }[result];
          termOut(result === "complete" || result === "cancelled" || result === "paused" ? "sys" : "err", tf(outcome, { model: args[0] }));
          return;
        }
        case "tunnel": {
          const action = (args[0] || "status").toLowerCase();
          if (action === "status") { termOut("sys", "tunnel=" + tunnelState + " url=" + (tunnelUrl || "-")); return; }
          if (action === "on" || action === "start") { applyTunnel(await window.hymnix.network.tunnel("start")); termOut("sys", "tunnel starting"); return; }
          if (action === "off" || action === "stop") { applyTunnel(await window.hymnix.network.tunnel("stop")); termOut("sys", "tunnel stopped"); return; }
          if (action === "restart") { applyTunnel(await window.hymnix.network.tunnel("restart")); termOut("sys", "tunnel restarted"); return; }
          termOut("err", "usage: tunnel on|off|restart|status");
          return;
        }
        case "hardware":
          termOut("sys", "gpu=" + (stats?.gpu ?? "-") + "% vram=" + (stats?.vramUsed ?? "-") + "/" + (stats?.vramTotal ?? "-") + "G ram=" + (stats ? (stats.ramUsed / 1024).toFixed(1) : "-") + "/" + (stats ? (stats.ramTotal / 1024).toFixed(1) : "-") + "G");
          return;
        case "ps": {
          const result = await window.hymnix.terminal.start({ command: "tasklist /FO CSV /NH | findstr /I ollama", cwd: filesRoot || undefined, policy: "workspace" });
          termId.current = result.id;
          setTermBusy(true);
          return;
        }
        case "dir": {
          const result = await window.hymnix.terminal.start({ command: "dir", cwd: filesRoot || undefined, policy: "workspace" });
          termId.current = result.id;
          setTermBusy(true);
          return;
        }
        case "logtail":
          if (!tunnelLog.length) { termOut("sys", "隧道日志为空（先 tunnel on）"); return; }
          tunnelLog.slice(-12).forEach((line) => termOut("out", line));
          return;
        case "config": {
          if (args[0] === "set") {
            const key = args[1];
            const value = args.slice(2).join(" ");
            if (!key || value === "") { termOut("err", "usage: set <key> <value>"); return; }
            const parsed = value === "true" ? true : value === "false" ? false : /^-?\d+$/.test(value) ? Number(value) : value;
            const result: any = await window.hymnix.config.set({ [key]: parsed });
            termOut(result?.ok ? "sys" : "err", "set " + key + " = " + JSON.stringify((result?.changed || {})[key] ?? value) + (result?.rejected?.length ? " rejected=" + result.rejected.join(",") : ""));
            return;
          }
          const info: any = await window.hymnix.config.get();
          Object.entries(info?.values || {}).forEach(([key, value]) => termOut("out", key + " = " + JSON.stringify(value)));
          return;
        }
        case "get": {
          if (!args[0]) { termOut("err", "usage: get <key>"); return; }
          const info: any = await window.hymnix.config.get();
          const value = (info?.values || {})[args[0]];
          termOut(value === undefined ? "err" : "sys", args[0] + " = " + JSON.stringify(value ?? null));
          return;
        }
        case "quota": {
          if (!args[0]) { termOut("err", "usage: quota <n>"); return; }
          const result: any = await window.hymnix.config.set({ daily_quota_tokens: Number(args[0]) });
          termOut("sys", "daily_quota_tokens = " + (result?.changed?.daily_quota_tokens ?? "?"));
          return;
        }
        case "billing": {
          const on = (args[0] || "on").toLowerCase() !== "off";
          const result: any = await window.hymnix.config.set({ billing_enabled: on });
          termOut("sys", "billing_enabled = " + String(result?.changed?.billing_enabled));
          return;
        }
        case "lang": {
          const next = (args[0] || "zh").toLowerCase() === "en" ? "en" : "zh";
          changeLang(next as Lang);
          termOut("sys", "lang = " + next);
          return;
        }
        case "open": {
          if (!args[0]) { termOut("err", "usage: open <url>"); return; }
          await window.hymnix.system.openExternal(args[0]);
          termOut("sys", "opened " + args[0]);
          return;
        }
        case "export": {
          const text = messages.map((item) => (item.role === "user" ? "You" : "Hymnix Orbit") + " [" + (item.at || "") + "]\n" + item.content).join("\n\n");
          const blob = new Blob([text || "empty"], { type: "text/plain;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url; link.download = "hymnix-chat.txt"; link.click();
          URL.revokeObjectURL(url);
          termOut("sys", "exported hymnix-chat.txt");
          return;
        }
        default: {
          setTermBusy(true);
          const result = await window.hymnix.terminal.start({ command: raw, cwd: filesRoot || undefined, policy: "workspace" });
          termId.current = result.id;
          return;
        }
      }
    } catch (reason) {
      termOut("err", reason instanceof Error ? reason.message : String(reason));
    }
  }

  async function copyLastReply() {
    const last = [...messages].reverse().find((item) => item.role === "assistant" && item.content);
    if (!last) return;
    const ok = await copyText(last.content);
    setToast({ message: t(ok ? "Copied" : "Could not copy this reply.") });
    window.setTimeout(() => setToast(null), 3000);
  }
  function loadChat() {
    const current = savedSessions.find((item) => item.id === currentSessionId) || savedSessions[0];
    if (current) openSession(current.id);
    else setStartupNote(t("No saved conversation yet."));
  }
  function clearAllSessions(): void {
    setClearAllConfirm(false);
    const previous = savedSessions;
    const previousPlans = window.localStorage.getItem(PLAN_STORE_KEY);
    setSavedSessions([]); writeChatSessions([]);
    clearPlans(window.localStorage);
    setToast({ message: t("All conversations cleared"), action: t("Undo"), undo: () => { setSavedSessions(previous); writeChatSessions(previous); try { if (previousPlans) window.localStorage.setItem(PLAN_STORE_KEY, previousPlans); } catch { /* storage unavailable: the sessions still come back */ } setToast(null); } });
    window.setTimeout(() => setToast((current) => current?.message === t("All conversations cleared") ? null : current), 10000);
    if (previous.some((item) => item.id === currentSessionId)) startFreshSession();
  }
  /** Build one conversation as Markdown; the same routine for export and clipboard copy. */
  function conversationMarkdown(record: { name: string; model?: string; createdAt?: string; updatedAt?: string; messages: Message[] }, activity: Array<{ title: string; detail?: string; status?: string; durationMs?: number | null }> = []): string {
    return sessionToMarkdown({ name: record.name, model: record.model || "", createdAt: record.createdAt, updatedAt: record.updatedAt || new Date().toISOString(), messages: record.messages }, {
      labels: { user: t("You"), assistant: t("Hymnix Orbit"), folded: t("Folded context"), exported: t("Exported"), model: t("Model"), messages: t("Messages"), created: t("Started"), updated: t("Updated"), error: t("Error"), activity: t("Tool activity") },
      activity,
    });
  }
  async function copyConversation(record: { name: string; model?: string; createdAt?: string; updatedAt?: string; messages: Message[] }, activity: Array<{ title: string; detail?: string; status?: string; durationMs?: number | null }> = []): Promise<void> {
    if (!record.messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3000); return; }
    try {
      if (!(await copyText(conversationMarkdown(record, activity)))) throw new Error("clipboard unavailable");
      setToast({ message: t("Copied conversation as Markdown") });
    } catch {
      setToast({ message: t("Could not copy this conversation.") });
    }
    window.setTimeout(() => setToast(null), 3000);
  }
  async function copyChat(): Promise<void> {
    const record = savedSessions.find((item) => item.id === currentSessionId);
    const activity = evidence.filter((row) => row.kind === "tool").map((row) => ({ title: row.title, detail: row.detail, status: row.status, durationMs: row.durationMs }));
    await copyConversation({ name: sessionName, model: model || record?.model || "", createdAt: record?.createdAt, updatedAt: record?.updatedAt, messages }, activity);
  }
  /** Write one conversation as Markdown and save it through the main process. */
  async function exportConversation(record: { name: string; model?: string; createdAt?: string; updatedAt?: string; messages: Message[] }, activity: Array<{ title: string; detail?: string; status?: string; durationMs?: number | null }> = [], fileName?: string): Promise<void> {
    if (!record.messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3000); return; }
    const markdown = conversationMarkdown(record, activity);
    // The main process owns the file name too: one namer, one date suffix.
    const result = await window.hymnix.sessionExport.write({ name: fileName?.trim() || record.name, markdown }).catch((reason: unknown) => ({ ok: false, path: "", error: String(reason) }));
    setToast({ message: result.ok ? tf("Saved to {path}", { path: String(result.path || "") }) : t("Could not export this conversation.") });
    window.setTimeout(() => setToast(null), 5000);
  }

  // A conversation leaves as one Markdown document with its title, model and times,
  // written by the main process so it does not depend on a browser download.
  async function exportChat(fileName?: string): Promise<void> {
    const record = savedSessions.find((item) => item.id === currentSessionId);
    // The current conversation's tool runs go with it; a history row has only text.
    const activity = evidence.filter((row) => row.kind === "tool").map((row) => ({ title: row.title, detail: row.detail, status: row.status, durationMs: row.durationMs }));
    await exportConversation({ name: sessionName, model: model || record?.model || "", createdAt: record?.createdAt, messages }, activity, fileName);
  }
  async function exportConversationHtml(record: { name: string; model?: string; createdAt?: string; updatedAt?: string; messages: Message[] }, activity: Array<{ title: string; detail?: string; status?: string; durationMs?: number | null }> = [], fileName?: string): Promise<void> {
    if (!record.messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3000); return; }
    const html = sessionToHtml({ name: record.name, model: record.model || "", createdAt: record.createdAt, updatedAt: record.updatedAt || new Date().toISOString(), messages: record.messages }, {
      labels: { user: t("You"), assistant: t("Hymnix Orbit"), folded: t("Folded context"), exported: t("Exported"), model: t("Model"), messages: t("Messages"), created: t("Started"), updated: t("Updated"), error: t("Error"), activity: t("Tool activity") },
      activity,
    });
    const result = await window.hymnix.sessionExport.writeHtml({ name: fileName?.trim() || record.name, html }).catch((reason: unknown) => ({ ok: false, path: "", error: String(reason) }));
    setToast({ message: result.ok ? tf("Saved to {path}", { path: String(result.path || "") }) : t("Could not export this conversation.") });
    window.setTimeout(() => setToast(null), 5000);
  }
  async function exportChatHtml(fileName?: string): Promise<void> {
    const record = savedSessions.find((item) => item.id === currentSessionId);
    const activity = evidence.filter((row) => row.kind === "tool").map((row) => ({ title: row.title, detail: row.detail, status: row.status, durationMs: row.durationMs }));
    await exportConversationHtml({ name: sessionName, model: model || record?.model || "", createdAt: record?.createdAt, updatedAt: record?.updatedAt, messages }, activity, fileName);
  }
  async function exportConversationJson(record: { name: string; model?: string; createdAt?: string; updatedAt?: string; messages: Message[] }, activity: Array<{ title: string; detail?: string; status?: string; durationMs?: number | null }> = [], fileName?: string): Promise<void> {
    if (!record.messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3000); return; }
    const json = sessionToJson({ name: record.name, model: record.model || "", createdAt: record.createdAt, updatedAt: record.updatedAt || new Date().toISOString(), messages: record.messages }, { activity });
    const result = await window.hymnix.sessionExport.writeJson({ name: fileName?.trim() || record.name, json }).catch((reason: unknown) => ({ ok: false, path: "", error: String(reason) }));
    setToast({ message: result.ok ? tf("Saved to {path}", { path: String(result.path || "") }) : t("Could not export this conversation.") });
    window.setTimeout(() => setToast(null), 5000);
  }
  async function exportChatJson(fileName?: string): Promise<void> {
    const record = savedSessions.find((item) => item.id === currentSessionId);
    const activity = evidence.filter((row) => row.kind === "tool").map((row) => ({ title: row.title, detail: row.detail, status: row.status, durationMs: row.durationMs }));
    await exportConversationJson({ name: sessionName, model: model || record?.model || "", createdAt: record?.createdAt, updatedAt: record?.updatedAt, messages }, activity, fileName);
  }
  async function exportSideChatHtml(chat: SideChat): Promise<void> {
    if (!chat.messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3000); return; }
    const html = sessionToHtml({ name: chat.title || t("Side chat"), model: "", createdAt: chat.createdAt, updatedAt: chat.updatedAt, messages: chat.messages }, {
      labels: { user: t("You"), assistant: t("Hymnix Orbit"), folded: t("Folded context"), exported: t("Exported"), model: t("Model"), messages: t("Messages"), created: t("Started"), updated: t("Updated"), error: t("Error"), activity: t("Tool activity") },
    });
    const result = await window.hymnix.sessionExport.writeHtml({ name: chat.title || "side-chat", html }).catch((reason: unknown) => ({ ok: false, path: "", error: String(reason) }));
    setToast({ message: result.ok ? tf("Saved to {path}", { path: String(result.path || "") }) : t("Could not export this conversation.") });
    window.setTimeout(() => setToast(null), 5000);
  }
  function StarBanner() {
    return <button className="star-banner" onClick={() => void window.hymnix.system.openExternal("https://github.com/CarrisFlynn/hymnix-ai-server")} type="button">
      <span className="star-text">{t("If this solved your problem, a star would mean a lot!")}<u>{t("Click here")}</u> →</span>
      <span className="star-pill"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" /></svg>{t("Stars")}</span>
      <span className="star-count">{stars == null ? "★" : stars >= 1000 ? (stars / 1000).toFixed(1) + "k" : String(stars)}</span>
    </button>;
  }
  function renderOllamaNotice() {
    if (remoteActive() || health?.ollama !== false) return null;
    return <div className="card offline-card">
      <div><strong>{t("Model service is offline")}</strong>
        {ollamaError && <span role="alert">{ollamaError}</span>}</div>
      <button type="button" className="btn primary" onClick={() => void startOllama()} disabled={ollamaBusy}>
        {t(ollamaBusy ? "Starting Ollama..." : "Start Ollama")}
      </button>
    </div>;
  }

  /** Read one page through web.fetch — the same guarded path the agent uses. */
  async function readWebPage(): Promise<void> {
    const url = webUrl.trim();
    if (!url) { setWebError(t("Paste a page address first")); return; }
    setWebBusy(true); setWebError(""); setWebPreview(null);
    try {
      const answer = await window.hymnix.tools.call({ requestId: "web-" + Date.now(), tool: "web.fetch", args: { url } });
      const result = (answer && typeof answer === "object" && "result" in answer ? (answer as { result: unknown }).result : answer) as { url?: string; text?: string; title?: string } | null;
      if (!answer || (answer as { ok?: boolean }).ok === false || !result || typeof result.text !== "string") {
        setWebError(t("That page could not be read"));
        return;
      }
      setWebPreview({ ...formatWebContext(result.url || url, result.text, result.title), title: result.title });
    } catch {
      setWebError(t("That page could not be read"));
    } finally {
      setWebBusy(false);
    }
  }
  function insertWebContext(): void {
    if (!webPreview) return;
    setDraft((current) => (current.trim() ? current.trimEnd() + "\n\n" : "") + webPreview.body + "\n\n");
    setWebOpen(false); setWebUrl(""); setWebPreview(null);
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }
  function renderChat() {
    const localOffline = source === "local" && !remoteActive() && health?.ollama === false;
    const noLocalModels = source === "local" && health !== null && !localOffline && models.length === 0;
    const selectedLocalModel = models.find((item) => item.name === model);
    const modelNeedsLoad = source === "local" && !!selectedLocalModel && selectedLocalModel.loaded === false;
    const checkingService = source === "local" && !remoteActive() && health === null;
    const cloudUnconfigured = source === "cloud" && !cloudBase.trim();
    const slashQuery = draft.startsWith("/") && !draft.includes("\n") ? draft.split(/\s/)[0].toLowerCase() : "";
    // A user who does not know a skill's id cannot invoke it: list what is installed
    // beside the built-in commands, built-ins first and never twice.
    const slashMatches = slashQuery
      ? [...SLASH_COMMANDS, ...skillSlash.filter((item) => !SLASH_COMMANDS.some((builtin) => builtin.name === item.name))].filter((item) => item.name.startsWith(slashQuery))
      : [];
    const lastAssistant = [...messages].reverse().find((item) => item.role === "assistant");
    const liveRate = chatBusy && transport.current.startedAt && lastAssistant?.content
      ? estimateTokens(lastAssistant.content) / Math.max(0.4, (Date.now() - transport.current.startedAt) / 1000)
      : null;
    const totalTokens = estimateTokens(messages.map((item) => item.content).join(" "));
  const activeProvider = providers.find((item) => item.id === activeProviderId);
    const effortIndex = Math.max(0, EFFORT_LEVELS.findIndex((level) => level.key === effort));
    const effortLevel = EFFORT_LEVELS[effortIndex];
    const maxSupported = source === "cloud" ? activeProvider?.max_effort === true : false;
    // The slider reads a position, not the rounded level: the fill, the energy layer
    // and the starfield follow the knob continuously, the way the Codex slider does.
    // One source of truth: the knob sits on the level, so the fill, the label and
    // aria-valuenow can never disagree. Dragging changes the level itself.
    // The track only spans the levels that exist: two stops when Max is unavailable,
    // three when it is, so the far right of the bar is always the top usable level.
    const usableStops = maxSupported ? 4 : 3;
    const effortPct = Math.min(1, Math.max(0, effortPos ?? effortIndex / (usableStops - 1)));
    const effortPreviewLevel = EFFORT_LEVELS[effortIndex];
    const energy = energyFor(effortPct);
    // The plugin starts its starfield at the second stop, which leaves the default
    // level with an empty track. Some stars from the first stop keep it alive while
    // still following the same ramp above.
    const starCount = effortPct > 0 ? Math.max(6, particleCountFor(effortPct)) : 0;
    const starAlpha = effortPct > 0 ? Math.min(1, 0.4 + energy * 0.6) : 0;
    const stars = STARS;
    // "No model" means nothing can answer right now: no local service, no cloud
    // profile, no tunnel. A remembered model name must not pretend otherwise.
    const modelUsable = source === "cloud"
      ? Boolean(cloudBase.trim() && cloudModel.trim())
      : mode === "remote" ? Boolean(serverBase.trim()) : (Boolean(model) && health?.ollama === true);
    const sourceLabel = source === "cloud"
      ? (activeProvider?.label || t("Cloud API"))
      : mode === "remote" ? (guestName || t("Remote host")) : t("Local model");
    const modelTitle = modelUsable
      ? (source === "cloud" ? cloudModel : model)
      : t("No model");
    const sessionStart = savedSessions.find((item) => item.id === currentSessionId)?.createdAt;
    const elapsed = sessionStart ? formatDuration(Math.max(0, Math.round((Date.now() - new Date(sessionStart).getTime()) / 1000))) : "";
    const query = modelQuery.trim().toLowerCase();
    const matches = (name: string) => !query || name.toLowerCase().includes(query);
    const providerRows = providers.flatMap((provider) => {
      const names = provider.models.length ? provider.models : [""];
      return names.map((name) => ({ provider, name }));
    }).filter((row) => matches(row.name || row.provider.label));

    const composer = (
      <form className={"composer" + (dropActive ? " drop-active" : "")} onSubmit={(event) => { event.preventDefault(); void send(); }}
        onDragOver={(event) => { if (event.dataTransfer?.types.includes("Files")) { event.preventDefault(); setDropActive(true); } }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(event) => { event.preventDefault(); setDropActive(false); if (event.dataTransfer?.files.length) void addFiles(event.dataTransfer.files); }}>
        {editingMessageIndex !== null && <div className="editing-banner"><span>{t("Editing prompt")}</span><button type="button" onClick={() => { setEditingMessageIndex(null); setDraft(""); }}>{t("Cancel edit")}</button></div>}
        {deliverables.length > 0 && <div className="deliverable-strip" aria-label={t("Deliverables")}>
          <span className="deliverable-label">{t("Deliverables")}</span>
          {deliverables.map((item) => <span className="deliverable-chip" key={item.path}>
            <button type="button" className="deliverable-open" onClick={() => { void window.hymnix.preview.open(item.path); }} title={item.path}>
              <Icon name="Files" /><span>{leafName(item.path)}</span>
            </button>
            <button type="button" className="deliverable-reveal" onClick={() => { void window.hymnix.system.reveal(item.path); }} aria-label={t("Show in folder")} data-tip={t("Show in folder")}>⋯</button>
          </span>)}
          <button type="button" className="deliverable-clear" onClick={() => setDeliverables([])} aria-label={t("Hide deliverables")} data-tip={t("Hide deliverables")}>×</button>
        </div>}
        {attachments.length > 0 && <div className="attachment-strip" aria-label={t("Attachments")}>{attachments.map((item) => <span className="attachment-chip" key={item.id}><span aria-hidden="true">{item.kind === "image" ? "▣" : "▤"}</span><span className="attachment-name">{item.name}</span><small>{Math.max(1, Math.round(item.size / 1024))} KB</small>{item.kind === "image" && (!item.dataUrl || !(source === "cloud" || remoteActive() || localModelSeesImages(model))) && <em className="attach-note">{t("name only")}</em>}<button type="button" aria-label={tf("Remove {name}", { name: item.name })} onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))}>×</button></span>)}</div>}
        {slashMatches.length > 0 && <div className="slash-menu" role="listbox" aria-label={t("Slash commands")}>
          {slashMatches.map((item, index) => <button type="button" role="option" aria-selected={index === slashIndex} key={item.name} className={index === slashIndex ? "active" : ""}
            onMouseEnter={() => setSlashIndex(index)}
            onClick={() => { if (item.insert) { setDraft(item.insert); window.setTimeout(() => composerRef.current?.focus(), 0); } else { runSlash(item.name); setDraft(""); } setSlashIndex(0); }}>
            <code>{item.name}</code><span>{t(item.detail)}</span>
          </button>)}
        </div>}
        <textarea ref={composerRef} aria-label={t("Message")} rows={1} value={draft} onChange={(event) => { setDraft(event.target.value); setSlashIndex(0); }}
          onPaste={(event) => { const files = event.clipboardData?.files; if (files && files.length) { event.preventDefault(); void addFiles(files); } }}
          onKeyDown={(event) => {
            if (slashMatches.length && !event.nativeEvent.isComposing) {
              if (event.key === "ArrowDown") { event.preventDefault(); setSlashIndex((index) => (index + 1) % slashMatches.length); return; }
              if (event.key === "ArrowUp") { event.preventDefault(); setSlashIndex((index) => (index - 1 + slashMatches.length) % slashMatches.length); return; }
              if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
                event.preventDefault();
                const item = slashMatches[Math.min(slashIndex, slashMatches.length - 1)];
                if (event.key === "Enter" && draft.trim().length > item.name.length + 1) { void send(); return; }
                if (item.insert) setDraft(item.insert); else { runSlash(item.name); setDraft(""); }
                return;
              }
            }
            const shouldSend = enterSwaps ? event.key === "Enter" && event.shiftKey : event.key === "Enter" && !event.shiftKey;
            if (shouldSend && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
            if (event.key === "ArrowUp" && !draft.trim() && !event.nativeEvent.isComposing) { const lastUser = messages.map((item, index) => item.role === "user" ? index : -1).filter((index) => index >= 0).at(-1); if (lastUser != null) { event.preventDefault(); editMessage(lastUser); } }
          }} placeholder={t(source === "local" && health?.ollama === false ? "Start the model service to chat." : surface === "orbit" ? "Describe a task. Orbit will read, change and verify the workspace." : "Type a message for a plain conversation.")} />
        <div className="composer-bar">
          <input ref={fileInputRef} type="file" multiple hidden onChange={(event) => { if (event.target.files?.length) void addFiles(event.target.files); event.target.value = ""; }} />
          <button type="button" className="cb-icon" onClick={() => fileInputRef.current?.click()} aria-label={t("Attach a file")} data-tip={t("Attach a file")}><Icon name="Plus" /></button>
          <button type="button" className="cb-icon" onClick={() => { setWebOpen(true); setWebError(""); }} aria-label={t("Read a web page")} data-tip={t("Read a web page")}><Icon name="Gateway" /></button>
          {surface === "orbit" ? <div className="policy-wrap">
            <button type="button" className="cb-chip approval" onClick={() => setPolicyMenu((value) => !value)} aria-expanded={policyMenu} aria-haspopup="listbox" title={t("Tool policy")}>
              <Icon name="Approvals" />{t(TOOL_POLICIES.find((level) => level.id === toolPolicy)?.label || "Workspace writes")}
            </button>
            {policyMenu && <div className="policy-menu" role="listbox" aria-label={t("Tool policy")}>
              {TOOL_POLICIES.map((level) => <button key={level.id} type="button" role="option" aria-selected={toolPolicy === level.id} className={toolPolicy === level.id ? "active" : ""} onClick={() => void chooseToolPolicy(level.id)}>
                <span className="policy-check" aria-hidden="true">{toolPolicy === level.id ? "✓" : ""}</span>
                <span className="policy-copy"><strong>{t(level.label)}</strong><small>{t(level.detail)}</small></span>
              </button>)}
            </div>}
          </div> : <span className="cb-chip surface-flag ai">{t("General chat")}</span>}
          <button type="button" className={"cb-chip model" + (modelUsable ? "" : " is-empty")} onClick={() => setModelPopover((value) => value === "closed" ? "root" : "closed")} aria-expanded={modelPopover !== "closed"} aria-haspopup="dialog">
            <span className="cb-model-name">{modelTitle}</span>
            <span className="cb-model-source">{sourceLabel}</span>
            {modelUsable && <span className="cb-level" data-level={effortLevel.key}>{t(effortLevel.label)}</span>}
            <Icon name="Chevron" />
          </button>
          {(() => { const meter = contextUsageNow(); const percent = Math.min(100, Math.max(0, meter.percent)); return <button type="button" className="cb-chip context-meter" onClick={() => setChatTab("context")} aria-label={t("Context usage")} title={t("Context usage")}><span className="cb-context-ring" style={{ background: "conic-gradient(var(--accent) 0 " + percent + "%, var(--sunken) " + percent + "% 100%)" }} aria-hidden="true" /><span>{meter.percent}%</span></button>; })()}
                    <div className="cb-right">
            {liveRate != null && <span className="composer-rate" data-no-translate>{liveRate.toFixed(1)} tok/s</span>}
            {chatBusy ? <button type="button" className="composer-send stop" onClick={cancel} aria-label={t("Stop generating")} data-tip={t("Stop generating")} data-tip-key="Esc"><span aria-hidden="true">■</span></button> : <button type="submit" className="composer-send" disabled={(!draft.trim() && !attachments.length) || (!modelUsable && !(draft.startsWith("/") && !draft.includes("\n")))} aria-label={t("Send")} data-tip={modelUsable ? t("Send") : t("Start the model service to chat.")} data-tip-key={enterSwaps ? "Shift+Enter" : "Enter"}><span aria-hidden="true">↑</span></button>}
          </div>
        </div>

        {modelPopover !== "closed" && <div className="model-panel" role="dialog" aria-label={t("Model and reasoning")}>
          <div className="mp-head">
            {modelPopover === "models"
              ? <button type="button" className="mp-back" onClick={() => setModelPopover("root")}>‹ {t("Back")}</button>
              : <strong>{t("Model and reasoning")}</strong>}
            <button type="button" className="mp-close" onClick={() => setModelPopover("closed")} aria-label={t("Close")}>×</button>
          </div>
          {modelPopover === "root" ? <div className="mp-body">
            <button type="button" className="mp-row mp-row-button" onClick={() => setModelPopover("models")}>
              <span className="mp-label">{t("Model")}</span>
              <span className="mp-value">{modelTitle}</span>
              <span className="mp-source">{sourceLabel}</span>
              <Icon name="Chevron" />
            </button>
            <div className="mp-row mp-row-slider">
              <div className="mp-slider-head"><span className="mp-label">{t("Reasoning")}</span><strong className="mp-level" data-level={effortLevel.key} style={{ color: effortPct > 0 ? valueColorFor(effortPct) : undefined }}>{t(effortLevel.label)}</strong></div>
              <div className="effort-slider-wrap" data-level={effortPreviewLevel.key} data-dragging={effortPos !== null ? "true" : "false"}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  const ratio = effortRatioFrom(event.currentTarget.getBoundingClientRect(), event.clientX);
                  setEffortPos(ratio);
                  const level = effortHysteresis(ratio, effortIndex, usableStops);
                  if (EFFORT_LEVELS[level].key !== effort) setEffort(EFFORT_LEVELS[level].key);
                }}
                onPointerMove={(event) => {
                  if (event.buttons !== 1) return;
                  const ratio = effortRatioFrom(event.currentTarget.getBoundingClientRect(), event.clientX);
                  setEffortPos(ratio);
                  const level = effortHysteresis(ratio, effortIndex, usableStops);
                  if (EFFORT_LEVELS[level].key !== effort) setEffort(EFFORT_LEVELS[level].key);
                }}
                onPointerUp={() => setEffortPos(null)}
                onPointerCancel={() => setEffortPos(null)}
                role="slider" tabIndex={0} aria-valuemin={0} aria-valuemax={usableStops - 1} aria-valuenow={effortIndex} aria-valuetext={t(effortLevel.label)} aria-label={t("Reasoning effort")}
                onKeyDown={(event) => {
                  const current = effortIndex;
                  let next = current;
                  if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, current - 1);
                  else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(usableStops - 1, current + 1);
                  else if (event.key === "Home") next = 0;
                  else if (event.key === "End") next = usableStops - 1;
                  else return;
                  event.preventDefault();
                  setEffort(EFFORT_LEVELS[next].key);
                }}>
                <div className="effort-rail" aria-hidden="true">
                  <div className="effort-track" />
                  <div className="effort-fill" style={{ width: effortPct * 100 + "%", background: fillBackgroundFor(effortPct) }} />
                  <div className="effort-energy" style={{ width: effortPct * 100 + "%", opacity: energy }}><span className="effort-sweep" /></div>
                  <div className="effort-stars" style={{ width: effortPct * 100 + "%", opacity: starAlpha }}>
                    {stars.slice(0, starCount).map((star) => {
                      const timing = starTiming(star, effortPct);
                      return <span key={star.index} className="effort-star" style={{ top: star.top + "%", "--effort-duration": timing.duration + "s", "--effort-delay": timing.delay + "s" } as React.CSSProperties}>
                        <span className="effort-star-dot" style={{ "--effort-brightness": star.brightness } as React.CSSProperties} />
                      </span>;
                    })}
                  </div>
                </div>
                <span className="effort-ticks" aria-hidden="true">{EFFORT_LEVELS.slice(0, usableStops).map((level, index) => <i key={level.key} data-on={index <= effortIndex ? "1" : "0"} style={{ left: "calc(" + KNOB_INSET + "px + (100% - " + KNOB_INSET * 2 + "px) * " + (index / (usableStops - 1)).toFixed(4) + ")" }} />)}</span>
                <span className="effort-thumb" style={{ left: knobLeft(effortPct) }} aria-hidden="true" />
              </div>
              <div className="effort-stops">{EFFORT_LEVELS.slice(0, usableStops).map((level, index) => (
                <button key={level.key} type="button" data-level={level.key}
                  className={index === effortIndex ? "on" : ""}
                  style={{ left: "calc(" + KNOB_INSET + "px + (100% - " + KNOB_INSET * 2 + "px) * " + (index / (usableStops - 1)).toFixed(4) + ")" }}
                  onClick={() => setEffort(level.key)}>{level.label}</button>
              ))}</div>
              {!maxSupported && <p className="mp-note">{t("Max needs a provider that declares support for it.")}</p>}
            </div>
            <div className="mp-row"><span className="mp-label">{t("Context")}</span><span className="mp-value">~{totalTokens} {t("tokens")}</span></div>
            <div className="mp-row"><span className="mp-label">{t("Tool policy")}</span><span className="mp-value">{t(TOOL_POLICIES.find((level) => level.id === toolPolicy)?.label || "Workspace writes")}</span></div>
          </div> : <div className="mp-body mp-models">
            <input className="mp-search" autoFocus value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} placeholder={t("Search models")} aria-label={t("Search models")} />
            <div className="mp-scroll">
              <div className="mp-group">{mode === "remote" ? t("Remote host models") : t("Local models")}</div>
              {models.filter((item) => matches(item.name)).map((item) => <button type="button" key={item.name} className={"mp-option" + (source === "local" && model === item.name ? " active" : "")} onClick={() => void chooseModel({ kind: "local", model: item.name })}>
                <span className="mp-option-name">{item.name}</span>
                {item.loaded && <span className="chip accent">{t("Loaded")}</span>}
              </button>)}
              {models.length === 0 && <p className="mp-note">{t("No local models yet.")}</p>}

              <div className="mp-group">{t("Cloud API")}</div>
              {providers.length === 0
                ? <button type="button" className="mp-option mp-placeholder" onClick={() => goConfigure("api")}><span className="mp-option-name">{t("Cloud API")} · {t("Not configured")}</span><span className="mp-go">{t("Configure")} →</span></button>
                : providerRows.map(({ provider, name }) => <button type="button" key={provider.id + ":" + name} className={"mp-option" + (source === "cloud" && activeProviderId === provider.id && cloudModel === name ? " active" : "")} onClick={() => void chooseModel({ kind: "cloud", providerId: provider.id, model: name })}>
                  <span className="mp-option-name">{name || provider.label}</span>
                  <span className="mp-option-meta">{provider.label}</span>
                </button>)}
              {providers.length > 0 && <button type="button" className="mp-option mp-placeholder" onClick={() => goConfigure("api")}><span className="mp-option-name">{t("Add another provider")}</span><span className="mp-go">→</span></button>}

              <div className="mp-group">{t("Remote hosts")}</div>
              {mode === "remote"
                ? <button type="button" className="mp-option active" onClick={() => setModelPopover("closed")}><span className="mp-option-name">{serverBase}</span><span className="mp-option-meta">{t("Connected")}</span></button>
                : <button type="button" className="mp-option mp-placeholder" onClick={() => goConfigure("remote")}><span className="mp-option-name">{t("Remote host")} · {t("Not configured")}</span><span className="mp-go">{t("Configure")} →</span></button>}
            </div>
            <div className="mp-foot">
              <button type="button" className="btn" onClick={() => { setModelPopover("closed"); setActive("Models"); setModelsSection("local"); }}>{t("Manage models")}</button>
              <button type="button" className="btn ghost" onClick={() => { setModelPopover("closed"); setActive("Models"); setModelsSection("api"); }}>{t("Provider settings")}</button>
            </div>
          </div>}
        </div>}
      </form>
    );

    const landingHead = <div className={"chat-landing-head " + (surface === "orbit" ? "orbit-landing" : "ai-landing")}>
      {surface === "orbit" && <div className="empty-orbit" aria-hidden="true"><img src={brandIcon} alt="" /></div>}
      <h2>{t(surface === "orbit" ? "What are you working on?" : "What can I help with?")}</h2>
    </div>;
    const readiness = checkingService ? <div className="chat-ready-card ready-line" role="status">
      <span className="orbit-loader" aria-hidden="true" /><span className="ready-title">{t("Checking the model service")}</span>
    </div> : localOffline ? <div className="chat-ready-card ready-line">
      <span className="ready-title">{t("Model service is offline")}</span>
      {ollamaError && <span className="ready-error" role="alert">{ollamaError}</span>}
      <span className="ready-actions"><button className="btn primary" onClick={() => void startOllama()} disabled={ollamaBusy}>{t(ollamaBusy ? "Starting Ollama..." : "Start Ollama")}</button><button className="btn ghost" onClick={() => { setActive("Models"); setModelsSection("local"); }}>{t("View models")}</button></span>
    </div> : noLocalModels ? <div className="chat-ready-card ready-line">
      <span className="ready-title">{t("Choose a model to begin")}</span>
      <span className="ready-actions"><button className="btn primary" onClick={() => { setActive("Models"); setModelsSection("local"); setModelsTab("Discover"); }}>{t("Discover models")}</button><button className="btn ghost" onClick={() => goConfigure("api")}>{t("Add a cloud provider")}</button></span>
    </div> : modelNeedsLoad ? <div className="chat-ready-card ready-line">
      <span className="ready-title">{tf(surface === "orbit" ? "Load {model} to start coding" : "Load {model} to start chatting", { model })}</span>
      <span className="ready-actions"><button className="btn primary" onClick={() => void modelAction("start", model)} disabled={!!modelBusy}>{t(model && modelBusy === model ? "Loading..." : "Load model")}</button><button className="btn ghost" onClick={() => { setActive("Models"); setModelsSection("local"); }}>{t("View models")}</button></span>
    </div> : cloudUnconfigured ? <div className="chat-ready-card ready-line">
      <span className="ready-title">{t("Configure a cloud provider")}</span>
      <span className="ready-actions"><button className="btn primary" onClick={() => goConfigure("api")}>{t("Add a cloud provider")}</button><button className="btn ghost" onClick={() => setSource("local")}>{t("Use local model")}</button></span>
    </div> : null;
    const starters: Array<[string, string]> = surface === "orbit" ? [
      [t("Fix a failing test"), t("Find the failing test, fix the code, and run it until it passes.")],
      [t("Review uncommitted changes"), t("Read the current diff and report risks before committing.")],
      [t("Explain this repository"), t("Map the modules, entry points and the build commands.")],
    ] : [
      [t("Summarize this workspace"), t("Get a short overview of what is in the folder.")],
      [t("Draft a message"), t("Turn a rough idea into something you can send.")],
      [t("Explain a concept"), t("Get a plain explanation with an example.")],
    ];
    const emptyChat = <div className="chat-empty-state">{landingHead}{readiness}<div className={"starter-row" + (surface === "orbit" ? " orbit-starters" : "")}>{starters.map(([label, detail]) => <button type="button" key={label} className="starter" onClick={() => setDraft(detail)}>{label}</button>)}</div>{composer}</div>;

    async function sendToAgent(name: string, text: string): Promise<{ ok: boolean; text?: string; error?: string }> {
    const agent = agentsRef.current[name];
    if (!agent || !text.trim()) return { ok: false, error: "no_agent" };
    setSubagentRunning((current) => current.includes(name) ? current : current.concat([name]));
    const cloudTurn = source === "cloud";
    const base = cloudTurn ? cloudBase.trim() : (remoteActive() ? serverBase.trim() : gatewayBase);
    const key = cloudTurn ? cloudKey.trim() : (remoteActive() ? apiKey.trim() : "");
    const turnModel = cloudTurn ? (cloudModel.trim() || model) : model;
    const history = wireMessages(agent).concat([{ role: "user", content: text.slice(0, 8000) }]);
    const reply: { ok: boolean; text?: string; error?: string } = await window.hymnix.gateway.complete({
      baseUrl: base, apiKey: key, model: turnModel,
      target: cloudTurn ? "cloud" : (remoteActive() ? "remote" : "local"),
      kind: cloudTurn ? providerKind : "openai",
      agentId: cloudTurn ? agentId.trim() : "",
      maxTokens: cloudTurn ? providerMaxTokens : 0,
      messages: history,
    }).catch((reason: unknown) => ({ ok: false, error: String(reason) } as { ok: boolean; text?: string; error?: string }));
    const updated = appendExchange(agentsRef.current, name, text, reply);
    setSubagentRunning((current) => current.filter((item) => item !== name));
    if ("agents" in updated && updated.agents) { agentsRef.current = updated.agents; setAgents(updated.agents); }
    return reply;
  }

  function renderSubagentDetail(name: string) {
    const agent = agents[name];
    if (!agent) return <p className="panel-note">{t("Not found.")}</p>;
    return <div className="subagent-detail">
      <h4>{t("Subagents")}</h4>
      <div className="subagent-breadcrumb">
        <button type="button" className="link-button" onClick={() => setSubagentView(null)}>← {t("Back")}</button>
        <span>{agentPath(agents, name)}</span>
      </div>
      <ul className="subagent-transcript">{agent.messages.length === 0
        ? <li className="panel-note">{t("No messages yet.")}</li>
        : agent.messages.map((message, index) => <li key={index} data-role={message.role}><strong>{message.role === "user" ? t("You") : agent.name}</strong><span>{message.content}</span></li>)}</ul>
      <form className="subagent-composer" onSubmit={(event) => { event.preventDefault(); const text = subagentDraft.trim(); if (!text) return; setSubagentDraft(""); void sendToAgent(name, text); }}>
        <input value={subagentDraft} onChange={(event) => setSubagentDraft(event.target.value)} placeholder={tf("Message {name}", { name })} aria-label={tf("Message {name}", { name })} />
        <button type="submit" className="btn primary" disabled={!subagentDraft.trim() || subagentRunning.includes(name)}>{t("Send")}</button>
      </form>
    </div>;
  }

  /** The newest non-empty line a job printed, trimmed for a one-line row. */
  function lastOutputLine(output?: string): string {
    const rows = String(output || "").split(/\r?\n/).map((row) => stripControl(row).trim()).filter(Boolean);
    return rows.length ? rows[rows.length - 1].slice(0, 120) : "";
  }

  function renderJobsSection() {
    const active = sortJobs(jobs).slice(0, 4);
    return <section className="session-section">
      <h4><button type="button" className="section-grip" draggable aria-label={t("Drag to reorder")} title={t("Drag to reorder")} onDragStart={() => { draggingRef.current = "jobs"; setDraggingSection("jobs"); }} onDragEnd={() => setDraggingSection(null)} onKeyDown={(event) => { if (event.key === "ArrowUp") { event.preventDefault(); moveSectionBy("jobs", -1); } else if (event.key === "ArrowDown") { event.preventDefault(); moveSectionBy("jobs", 1); } }}>⠿</button>{t("Jobs")}{sectionFold("jobs")}</h4>
      {!collapsedSections["jobs"] && <>
      {active.length === 0
        ? <p className="panel-note">{t("No jobs running.")}</p>
        : <ul className="subagent-list">{active.map((job) => <li key={job.id} className="subagent-row" data-state={job.status}>
            <i className="subagent-dot" data-state={job.status === "running" ? "running" : job.status === "failed" ? "failed" : "idle"} aria-hidden="true" />
            <div className="subagent-main">
              <strong>{job.title || job.command || job.id}</strong>
              <small>{t(jobStatusLabel(job.status))} · {formatDuration(Math.max(0, ((job.finishedAt || Date.now()) - job.startedAt) / 1000))}{job.status === "running" && lastOutputLine(job.output) ? " · " + lastOutputLine(job.output).slice(0, 60) : ""}</small>
              {job.error && <p className="subagent-error">{job.error}</p>}
            </div>
            {job.status === "running" && <button type="button" className="link-button" onClick={() => void stopJob(job.id)}>{t("Cancel")}</button>}
            <button type="button" className="link-button" onClick={() => { setJobSelected(job.id); setActive("Jobs"); }}>{t("View output")}</button>
          </li>)}</ul>}</>}
    </section>;
  }

  function renderSubagentsSection() {
    if (subagentView) return <section className="session-section">{renderSubagentDetail(subagentView)}</section>;
    const rows = treeRows(agents);
    // A collapsed parent hides its children; the chevron only flipped a flag before,
    // so the tree never actually folded.
    const collapsed = new Set(rows.filter((row) => row.children > 0 && !expandedAgents.includes(row.name)).map((row) => row.name));
    const folded = rows.filter((row) => {
      let cursor = row.parent || "";
      let guard = 0;
      while (cursor && guard < 32) {
        if (collapsed.has(cursor)) return false;
        const parent = agents[cursor];
        cursor = parent && parent.parent ? parent.parent : "";
        guard += 1;
      }
      return true;
    });
    const visible = subagentsExpanded ? folded : folded.slice(0, 5);
    return <section className="session-section">
      <div className="subagents-head"><h4><button type="button" className="section-grip" draggable aria-label={t("Drag to reorder")} title={t("Drag to reorder")} onDragStart={() => { draggingRef.current = "subagents"; setDraggingSection("subagents"); }} onDragEnd={() => setDraggingSection(null)} onKeyDown={(event) => { if (event.key === "ArrowUp") { event.preventDefault(); moveSectionBy("subagents", -1); } else if (event.key === "ArrowDown") { event.preventDefault(); moveSectionBy("subagents", 1); } }}>⠿</button>{t("Subagents")}{sectionFold("subagents")}</h4>
        <span className="subagents-indicator">{tf("{count} running", { count: String(subagentRunning.length) })}</span></div>
      {!collapsedSections["subagents"] && <>
      {rows.length === 0
        ? <p className="panel-note">{t("No subagents in this conversation.")}</p>
        : <ul className="subagent-list">{visible.map((row) => {
            const running = subagentRunning.includes(row.name);
            const expanded = expandedAgents.includes(row.name);
            const activity = row.lastError ? t("Failed") : running ? t("Running") : t("Idle");
            return <li key={row.name} className="subagent-row" data-state={row.lastError ? "error" : running ? "running" : "idle"} style={{ paddingLeft: row.depth * 14 }}>
              {row.children > 0
                ? <button type="button" className="subagent-chevron" aria-expanded={expanded} aria-label={t("Expand")} onClick={() => setExpandedAgents((current) => expanded ? current.filter((item) => item !== row.name) : current.concat([row.name]))}>{expanded ? "▾" : "▸"}</button>
                : <span className="subagent-chevron empty" aria-hidden="true" />}
              <i className="subagent-dot" data-state={row.lastError ? "failed" : running ? "running" : "idle"} aria-hidden="true" />
              <div className="subagent-main">
                <button type="button" className="subagent-name" onClick={() => setSubagentView(row.name)}>{row.name}</button>
                <small>{activity} · {tf("{count} messages", { count: String(row.messages.length) })}</small>
                <p className="subagent-facts">{tf("Updated {time}", { time: subagentTime(row.updatedAt) })}{row.lastError ? " · " + row.lastError : ""}</p>
              </div>
            </li>;
          })}</ul>}
      {rows.length > 5 && <button type="button" className="link-button" onClick={() => setSubagentsExpanded((value) => { const next = !value; try { localStorage.setItem("hymnix.panel.subagents.v1", next ? "1" : "0"); } catch { /* private mode */ } return next; })}>
        {subagentsExpanded ? t("Show less") : tf("Show the other {count}", { count: String(rows.length - 5) })}
      </button>}
      </>}
    </section>;
  }
  const contextUsage = contextUsageNow();
  const contextEvolution = contextEvolutionNow();
  const foldedCount = messages.filter((item) => item.folded).length;
  const usageText = tf("Used ~{used} of ~{budget} tokens ({percent}%)", { used: String(contextUsage.used), budget: String(contextUsage.budget), percent: String(contextUsage.percent) });
  const contextPanel = <div className="tab-panel">
    <div className="panel-card">
      <h3>{t("Context usage")}</h3>
      <div className="context-summary">{usageText}</div>
      <div className="context-bar" role="img" aria-label={usageText}>
        <i className="system" style={{ width: contextUsage.systemPct + "%" }} />
        <i className="tools" style={{ width: contextUsage.toolsPct + "%" }} />
        <i className="conversation" style={{ width: contextUsage.conversationPct + "%" }} />
      </div>
      <div className="context-rows">
        <div className="context-row"><span><i className="context-dot system" />{t("System prompt")}</span><strong>~{contextUsage.systemTokens}</strong></div>
        <div className="context-row"><span><i className="context-dot tools" />{t("Tool schemas")}</span><strong>~{contextUsage.toolTokens}</strong></div>
        <div className="context-row"><span><i className="context-dot conversation" />{t("Conversation")}</span><strong>~{contextUsage.conversationTokens}</strong></div>
      </div>
      <div className="context-foot">
        <span>{tf("Remaining ~{count} tokens", { count: String(Math.max(0, contextUsage.budget - contextUsage.used)) })}</span>
        {foldedCount > 0 && <span>{tf("Folded messages: {count}", { count: String(foldedCount) })}</span>}
      </div>
    </div>
    <div className="panel-card">
      <h3>{t("Context evolution")}</h3>
      {contextEvolution.length ? <div className="context-evolution">{contextEvolution.map((row) => <div className="context-entry" key={row.key}>
        <span className={"context-role " + row.role}>{row.folded ? t("Folded") : row.role === "user" ? t("You") : t("Assistant")}</span>
        <span className="context-preview">{row.preview || "—"}</span>
        <span className="context-count">+{row.tokens} → {row.cumulative}</span>
      </div>)}</div> : <p className="panel-note">{t("No messages yet.")}</p>}
    </div>
    <div className="panel-card">
      <h3>{t("System prompt")}</h3>
      <textarea className="panel-textarea" value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} placeholder={t("Optional instructions for every reply in this conversation.")} rows={5} />
    </div>
    <div className="panel-card">
      <h3>{t("Conversation")}</h3>
      <div className="panel-row"><span>{t("Workspace")}</span><strong>{filesRoot || t("No workspace selected")}</strong></div>
      <div className="panel-row"><span>{t("Conversation mode")}</span><strong>{composerMode === "code" ? t("Code") : t("Chat")}</strong></div>
      <div className="panel-row"><span>{t("Model")}</span><strong>{modelTitle}</strong></div>
      <div className="panel-row"><span>{t("Reasoning")}</span><strong>{t(effortLevel.label)}</strong></div>
      <div className="panel-actions"><button type="button" className="btn" onClick={() => void chooseWorkspace()}>{t("Choose folder")}</button><button type="button" className="btn ghost" onClick={() => void exportChat()}>{t("Export chat")}</button></div>
    </div>
    <div className="panel-card">
      <h3>{t("Telemetry")}</h3>
      <div className="telemetry-grid">
        {[{ label: "GPU", value: stats?.gpu }, { label: "AI", value: stats?.ai }, { label: "VRAM", value: stats?.vramTotal ? stats.vramUsed == null ? null : stats.vramUsed / stats.vramTotal * 100 : null, text: stats?.vramUsed != null && stats?.vramTotal != null ? stats.vramUsed + "/" + stats.vramTotal + " GB" : undefined }, { label: "RAM", value: stats?.ramTotal ? stats.ramUsed / stats.ramTotal * 100 : null, text: stats ? (stats.ramUsed / 1024).toFixed(1) + "/" + (stats.ramTotal / 1024).toFixed(1) + " GB" : undefined }].map((item) => <div className="telemetry-item" key={item.label}><div><span>{item.label}</span><strong>{item.text || (item.value != null ? Math.round(item.value) + "%" : "—")}</strong></div><div className="telemetry-track"><i style={{ width: Math.max(0, Math.min(100, item.value || 0)) + "%" }} /></div></div>)}
      </div>
    </div>
  </div>;


    const planStatusText = (status: PlanStatus) => status === "done" ? "Done" : status === "running" ? "Running" : status === "failed" ? "Failed" : status === "skipped" ? "Skipped" : "Queued";
    const planStepDuration = (step: PlanStep) => step.startedAt ? Math.max(0, (step.finishedAt || nowTick) - step.startedAt) : null;
    const evidenceById = new Map(evidence.map((row) => [row.id, row]));
    const planSummary = planStatsNow;
    const planPanel = <div className="tab-panel plan-panel">
      <div className="panel-card plan-card">
        <div className="plan-head">
          <div>
            <h3>{t("Plan")}</h3>
                      </div>
          <div className="plan-head-actions">
            <span className="plan-count" title={t("Completed steps")}>{planSummary.done}/{planSummary.total}</span>
            <button type="button" className="btn ghost" onClick={resetPlan} disabled={!planSummary.total}>{t("Clear plan")}</button>
          </div>
        </div>
        {planSummary.total === 0
          ? <div className="plan-empty">
              <strong>{t("No plan yet.")}</strong>
                          </div>
          : <>
              <div className="plan-progress" role="progressbar" aria-valuenow={planPercent(plan)} aria-valuemin={0} aria-valuemax={100} aria-label={t("Plan progress")}><i style={{ width: planPercent(plan) + "%" }} /></div>
              <ol className="plan-steps">
                {plan!.steps.map((step, index) => <li className={"plan-step " + step.status} key={step.id} data-status={step.status}>
                  <span className="plan-index" aria-hidden="true">{index + 1}</span>
                  <button type="button" className="plan-intent" onClick={() => setOpenStepId(openStepId === step.id ? null : step.id)} aria-expanded={openStepId === step.id}>
                    <span className="plan-dot" data-status={step.status} aria-label={t(planStatusText(step.status))} />
                    <span className="plan-text">{step.intent}</span>
                  </button>
                  <span className="plan-meta">
                    {step.status === "running" && <em>{t("Running")}</em>}
                    {step.finishedAt != null && (planStepDuration(step) || 0) >= 10 ? <small className="mono">{formatPlanDuration(planStepDuration(step) || 0)}</small> : null}
                    {step.evidenceIds.length > 0 && <small className="plan-evidence-count">{step.evidenceIds.length} {t("evidence")}</small>}
                  </span>
                  <span className="plan-step-actions">
                    {step.status !== "done" && <button type="button" className="btn ghost" onClick={() => updateStep(step.id, "done")}>{t("Done")}</button>}
                    {step.status !== "skipped" && step.status !== "done" && <button type="button" className="btn ghost" onClick={() => updateStep(step.id, "skipped")}>{t("Skip")}</button>}
                    {step.status !== "running" && step.status !== "queued" && <button type="button" className="btn ghost" onClick={() => updateStep(step.id, "running")}>{t("Reopen")}</button>}
                  </span>
                  {openStepId === step.id && <div className="plan-step-detail">
                    {step.evidenceIds.length === 0
                      ? <p className="panel-note">{t("Nothing recorded for this step yet.")}</p>
                      : <ul className="plan-evidence">{step.evidenceIds.map((id) => evidenceById.get(id)).filter(Boolean).map((row) => <li key={row!.id} data-status={row!.status}>
                          <span className={"evidence-dot " + row!.kind} aria-hidden="true" />
                          <span className="evidence-title">{row!.title}</span>
                          {row!.durationMs != null && row!.durationMs >= 10 && <small className="mono">{formatPlanDuration(row!.durationMs || 0)}</small>}
                          <code className="evidence-detail">{row!.detail.slice(0, 200)}</code>
                        </li>)}</ul>}
                  </div>}
                </li>)}
              </ol>
            </>}
      </div>
      {evidence.length > 0 && <div className="panel-card">
        <h3>{t("Evidence")}</h3>
        <ul className="evidence-list">{evidence.slice(-12).reverse().map((row) => <li key={row.id} data-status={row.status}>
          <span className={"evidence-dot " + row.kind} aria-hidden="true" />
          <span className="evidence-title">{row.title}</span>
          {row.durationMs != null && <small className="mono">{formatPlanDuration(row.durationMs || 0)}</small>}
          <span className="evidence-time">{new Date(row.at).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit" })}</span>
        </li>)}</ul>
      </div>}
    </div>;

    const tracePanel = <div className="tab-panel">
      <div className="panel-card">
        <h3>{t("Tool activity")}</h3>
        {toolCall.status === "idle"
          ? <p className="panel-note">{t("No tool calls in this conversation yet.")}</p>
          : <div className="trace-row"><span className={"trace-dot " + toolCall.status} aria-hidden="true" /><span>{t(toolCall.message || toolCall.status)}</span></div>}
        {approvals.length > 0 && <div className="trace-list">{approvals.map((approval) => <div className="trace-row" key={approval.id}><span className="trace-tool">{approval.tool}</span><span className="mono">{approval.risk}</span><code className="trace-args">{JSON.stringify(approval.argsRedacted || {})}</code><span className="trace-actions"><button type="button" className="btn" onClick={() => void decideApproval(approval.id, "approve")} disabled={approvalsBusy}>{t("Approve")}</button><button type="button" className="btn ghost" onClick={() => void decideApproval(approval.id, "deny")} disabled={approvalsBusy}>{t("Deny")}</button></span></div>)}</div>}
      </div>
      <div className="panel-card">
        <h3>{t("Recent activity")}</h3>
        {termEntries.length === 0
          ? <p className="panel-note">{t("Nothing has been logged yet.")}</p>
          : <div className="trace-log">{termEntries.slice(-40).map((entry, index) => <div className="trace-line" key={index}><span className="term-time">{entry.time}</span><span className={"term-tag " + entry.tag}>{entry.tag.toUpperCase()}</span><span className="trace-text">{entry.text}</span></div>)}</div>}
      </div>
    </div>;

    // Tool runs belong to the conversation, not a separate page: one collapsible
    // row that stays quiet until there is something to show.
    const toolCard = (toolCall.status !== "idle" || approvals.length > 0)
      ? <details className="tool-card">
          <summary><span className={"trace-dot " + toolCall.status} aria-hidden="true" />{t("Tool activity")}{approvals.length > 0 ? " · " + approvals.length + " " + t("pending approvals") : ""}</summary>
          <div className="tool-card-body">
            {toolCall.message ? toolCall.message + "\n" : ""}
            {approvals.map((approval) => "• " + approval.tool + " · " + approval.risk + "\n" + JSON.stringify(approval.argsRedacted || {}, null, 1)).join("\n")}
          </div>
        </details>
      : null;

    return <section className="chat-page" data-surface={surface} onMouseUp={captureChatSelection} onMouseDown={(event) => { const target = event.target as Element | null; if (!target?.closest(".selection-side-button")) setSideSelection(null); }}>
      <div className="chat-main">
      <div className="page-head chat-head">
        <div className="chat-title-row">
          <div className="chat-title-cluster">
            {renamingSession
              ? <form className="rename-session" onSubmit={(event) => { event.preventDefault(); commitRenameSession(); }}><input autoFocus value={renameDraft} onChange={(event) => setRenameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setRenamingSession(false); }} aria-label={t("Conversation name")} /><button className="btn primary" type="submit">{t("Save name")}</button></form>
              : <h1 className="chat-title" title={t("Double-click to rename")} onDoubleClick={beginRenameSession}>{sessionName}</h1>}
          </div>
          <div className="chat-head-actions">
            <button type="button" className="btn ghost side-chat-launch" aria-label={t("New side chat")} onClick={() => createSideChat()}><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10v6.5H7.2L4.5 12v-1.5H3z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg><span>{t("Side chat")}</span></button>
            <button type="button" className="btn ghost icon-button" aria-label={t(sessionPanelOpen ? "Hide session panel" : "Show session panel")} aria-expanded={sessionPanelOpen} ref={sessionPanelToggleRef} data-session-panel-toggle="true" onClick={() => setSessionPanelOpen((value) => !value)}>
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M10.5 3v10" stroke="currentColor" strokeWidth="1.3" /></svg>
            </button>
            <div className="conversation-menu-wrap" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setConversationMenuOpen(false); }}>
              <button type="button" className="btn ghost icon-button" aria-label={t("Conversation actions")} aria-haspopup="menu" aria-expanded={conversationMenuOpen} onClick={() => setConversationMenuOpen((value) => !value)}>⋯</button>
              {conversationMenuOpen && <div className="conversation-menu" role="menu">
                <button type="button" role="menuitem" onClick={beginRenameSession}>{t("Rename conversation")}</button>
                <button type="button" role="menuitem" onClick={() => { toggleCurrentPin(); setConversationMenuOpen(false); }}>{t(savedSessions.find((item) => item.id === currentSessionId)?.pinned ? "Unpin conversation" : "Pin conversation")}</button>
                <button type="button" role="menuitem" onClick={() => { exportChat(); setConversationMenuOpen(false); }}>{t("Export chat")}</button>
                <button type="button" role="menuitem" onClick={() => { void copyChat(); setConversationMenuOpen(false); }}>{t("Copy conversation as Markdown")}</button>
                <hr />
                <button type="button" role="menuitem" className="danger" onClick={() => { clearCurrentConversation(); setConversationMenuOpen(false); }}>{t("Clear conversation")}</button>
              </div>}
            </div>
          </div>
        </div>
        <nav className="chat-tabs" role="tablist" aria-label={t("Conversation views")}>
          {(["chat", "trace", "context", "plan"] as const).filter((tab) => surface === "orbit" || tab === "chat" || tab === "context").map((tab) => <button key={tab} type="button" role="tab" aria-selected={chatTab === tab} className={chatTab === tab ? "active" : ""} onClick={() => setChatTab(tab)}>
            {t(tab === "chat" ? "Chat" : tab === "context" ? "Context" : tab === "plan" ? "Plan" : "Trace")}
            {tab === "plan" && planSummary.total > 0 && <span className="tab-badge">{planSummary.done}/{planSummary.total}</span>}
            {tab === "plan" && loopState && <span className="tab-live" aria-hidden="true" />}
          </button>)}
        </nav>
      </div>
      {chatTab === "chat" && <>
        <ChatViewport messages={messages} footer={toolCard} followSignal={followSignal} empty={emptyChat} busy={chatBusy} onEditMessage={editMessage} onRegenerateMessage={regenerateMessage} onDeleteMessage={deleteMessageTurn} onBranchMessage={branchFrom} onRewindMessage={(index) => void openRewind(index)} onRetryMessage={retryMessage} />
        {loopState && <div className="loop-banner" role="status">
          <span className="tab-live" aria-hidden="true" />
          <span>{loopState.waitingFor
            ? tf("Waiting for your decision on {tool}", { tool: loopState.waitingFor })
            : tf("Working · round {round}", { round: String(loopState.round) })}</span>
          <button type="button" className="btn ghost" onClick={() => setChatTab("plan")}>{t("View plan")}</button>
        </div>}
        {messages.length > 0 && composer}
      </>}
      {chatTab === "context" && <div className="chat-tab-body">{contextPanel}</div>}
      {chatTab === "plan" && <div className="chat-tab-body">{planPanel}</div>}
      {chatTab === "trace" && <div className="chat-tab-body">{tracePanel}</div>}
      </div>
      {sessionPanelOpen && <aside className="session-panel" ref={sessionPanelRef} role="dialog" aria-label={t(activeSideChat ? activeSideChat.title : "Session panel")}>
        <header className="session-panel-head">
          {activeSideChat ? <>
            <button type="button" className="btn ghost icon-button side-panel-back" aria-label={t("Back to session panel")} onClick={() => setActiveSideChatId(null)}>←</button>
            <strong className="side-chat-title">{activeSideChat.title}</strong>
          </> : <strong className="side-chat-title">{t("Session panel")}</strong>}
          <button type="button" className="btn ghost icon-button side-panel-export" aria-label={t("Export as HTML")} title={t("Export as HTML")} onClick={() => { if (activeSideChat) void exportSideChatHtml(activeSideChat); }}>◈</button>
        <button type="button" className="btn ghost icon-button side-panel-close" aria-label={t("Close")} onClick={() => setSessionPanelOpen(false)}>×</button>
        </header>
        {activeSideChat ? <div className="session-panel-body side-chat-body">
          <div className="side-chat-messages" ref={sideMessagesRef}>
            {activeSideChat.messages.length ? activeSideChat.messages.map((message, index) => <Fragment key={message.id || index}>
              {(activeSideChat.forkCount || 0) > 0 && index === activeSideChat.forkCount && <div className="side-fork-divider"><span>{t("Side chat starts here")}</span></div>}
              <article className={"side-bubble " + message.role}>
                <div className="bubble-body">{message.content ? <Markdown text={message.content} /> : (message.error ? null : <p>{t("Thinking...")}</p>)}</div>
                {message.error && <div className="side-bubble-error">{message.error}</div>}
                {message.role === "user" && message.id && <button type="button" className="side-bubble-rewind" disabled={sideBusy} onClick={() => void rewindSideChatFiles(activeSideChat.id, message.id)}>{t("Rewind files")}</button>}
              </article>
            </Fragment>) : <p className="panel-note">{t("No messages yet.")}</p>}
            {activeSideChat.messages.length > 0 && (activeSideChat.forkCount || 0) >= activeSideChat.messages.length && <div className="side-fork-divider"><span>{t("Side chat starts here")}</span></div>}
          </div>
          {activeSideChat.deliverables && activeSideChat.deliverables.length > 0 && <div className="deliverable-strip side-deliverables" aria-label={t("Deliverables")}>
            <span className="deliverable-label">{t("Deliverables")}</span>
            {activeSideChat.deliverables.map((item) => <span className="deliverable-chip" key={item.path}>
              <button type="button" className="deliverable-open" onClick={() => { void window.hymnix.preview.open(item.path); }} title={item.path}>
                <Icon name="Files" /><span>{leafName(item.path)}</span>
              </button>
              <button type="button" className="deliverable-reveal" onClick={() => { void window.hymnix.system.reveal(item.path); }} aria-label={t("Show in folder")} data-tip={t("Show in folder")}>⋯</button>
            </span>)}
            <button type="button" className="deliverable-clear" onClick={() => setSideChats((current) => current.map((row) => row.id === activeSideChat.id ? { ...row, deliverables: [] } : row))} aria-label={t("Hide deliverables")} data-tip={t("Hide deliverables")}>×</button>
          </div>}
          <div className="side-composer">
            <textarea ref={sideComposerRef} value={sideDraft} onChange={(event) => setSideDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!sideBusy) void sendSideChat(); } }} placeholder={t("Message this side chat...")} aria-label={t("Message this side chat...")} rows={1} />
            {sideBusy ? <button type="button" className="composer-send side-send side-stop" aria-label={t("Stop")} onClick={() => cancelActiveSideChat()}>■</button> : <button type="button" className="composer-send side-send" aria-label={t("Send")} disabled={!sideDraft.trim()} onClick={() => void sendSideChat()}>↑</button>}
          </div>
        </div> : <div className="session-panel-body" ref={sessionPanelBodyRef} onScroll={(event) => {
          const value = Math.round(event.currentTarget.scrollTop);
          // The panel is reopened often; where it was scrolled is part of its state.
          window.clearTimeout(panelScrollTimer.current);
          panelScrollTimer.current = window.setTimeout(() => {
            try { localStorage.setItem("hymnix.panel.scroll.v1", String(value)); } catch { /* private mode */ }
          }, 200);
        }}>
          <section className="session-section sidechat-section">
            <div className="sidechat-head"><h4>{t("Side chats")}</h4><button type="button" className="btn" onClick={() => createSideChat()}>{t("New side chat")}</button></div>
            {parentSideChats.length > 0 && <ul className="sidechat-list">{parentSideChats.map((row) => <li key={row.id} className="sidechat-row"><button type="button" className="sidechat-open" onClick={() => { setActiveSideChatId(row.id); window.setTimeout(() => sideComposerRef.current?.focus(), 0); }}>{row.title}</button><button type="button" className="sidechat-delete" aria-label={t("Delete side chat")} onClick={() => removeSideChat(row.id)}>×</button></li>)}</ul>}
          </section>
          {panelOrder.map((key) => <div key={key} className={"session-section-wrap" + (draggingSection === key ? " dragging" : "")}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => { moveSection(draggingRef.current || draggingSection, key); draggingRef.current = null; setDraggingSection(null); }}>
            {key === "environment" && <section className="session-section">
              <h4><button type="button" className="section-grip" draggable aria-label={t("Drag to reorder")} title={t("Drag to reorder")} onDragStart={() => { draggingRef.current = "environment"; setDraggingSection("environment"); }} onDragEnd={() => setDraggingSection(null)} onKeyDown={(event) => { if (event.key === "ArrowUp") { event.preventDefault(); moveSectionBy("environment", -1); } else if (event.key === "ArrowDown") { event.preventDefault(); moveSectionBy("environment", 1); } }}>⠿</button>{t("Environment")}{sectionFold("environment")}</h4>
              {!collapsedSections["environment"] && <>
              <div className="panel-row"><span>{t("Working folder")}</span><strong>{filesRoot || t("No workspace selected")}</strong></div>
              <div className="panel-row"><span>{t("Model")}</span><strong>{modelTitle}</strong></div>
              <div className="panel-row"><span>{t("Conversation mode")}</span><strong>{composerMode === "code" ? t("Code") : t("Chat")}</strong></div>
              </>}
            </section>}
            {key === "subagents" && renderSubagentsSection()}
            {key === "jobs" && renderJobsSection()}
          </div>)}
        </div>}
      </aside>}
      {sideSelection && <button type="button" className="selection-side-button" style={{ left: sideSelection.x, top: sideSelection.y }} onMouseDown={(event) => event.preventDefault()} onClick={() => { const quote = sideSelection.text; setSideSelection(null); window.getSelection()?.removeAllRanges(); createSideChat(quote); }}>{t("Side chat")}</button>}
    </section>;
  }

  function renderProviders() {
    return <div className="models-section">
      <div className="section-head">
        <div><h3>{t("Cloud providers")}</h3></div>
        {!providerForm && <button type="button" className="btn primary" onClick={() => openProviderForm()}>{t("Add provider")}</button>}
      </div>
      {providerError && <div className="error" role="alert">{providerError}</div>}
      {providers.length === 0 && !providerForm && <div className="card empty-state">
        <strong>{t("No cloud provider yet.")}</strong>
                <button type="button" className="btn primary" onClick={() => openProviderForm()}>{t("Add provider")}</button>
      </div>}
      {providers.length > 0 && <div className="provider-list">{providers.map((provider) => <article className={"provider-card" + (provider.id === activeProviderId ? " active" : "")} key={provider.id}>
        <div className="provider-main">
          <span className="provider-dot" data-kind={provider.kind} aria-hidden="true" />
          <div><strong>{provider.label}</strong><small className="mono">{provider.base_url || "—"}</small></div>
        </div>
        <div className="provider-meta">
          <span className="chip">{provider.models.length} {t("models")}</span>
          <span className={"status-pill " + (provider.has_key ? "success" : "warning")}><span className="status-dot" />{provider.has_key ? t("Key saved") : t("No key")}</span>
          {provider.max_effort && <span className="chip accent">Max</span>}
        </div>
        <div className="provider-actions">
          {provider.id === activeProviderId
            ? <span className="chip accent">{t("In use")}</span>
            : <button type="button" className="btn" onClick={() => void providerAction({ action: "select", id: provider.id }).then((ok) => { if (ok) void loadCloud(); })} disabled={providersBusy}>{t("Use this provider")}</button>}
          <button type="button" className="btn ghost" onClick={() => openProviderForm(provider.id)}>{t("Edit")}</button>
          <button type="button" className="btn danger" onClick={() => void providerAction({ action: "delete", id: provider.id })} disabled={providersBusy}>{t("Delete")}</button>
        </div>
      </article>)}</div>}
      {providerForm && renderProviderForm()}
    </div>;
  }

  function renderProviderForm() {
    const form = providerForm;
    if (!form) return null;
    const update = (patch: Partial<typeof form>) => setProviderForm((current) => {
      if (!current) return current;
      const endpointChanged = "base_url" in patch || "api_key" in patch || "kind" in patch || "agent_id" in patch;
      return { ...current, ...patch, ...(endpointChanged ? { probeMessage: "", probeKind: "" as const, probeBusy: "" as const } : {}) };
    });
    const addDraft = () => {
      const name = form.modelDraft.trim();
      if (!name) return;
      update({ models: form.models.includes(name) ? form.models : [...form.models, name], modelDraft: "" });
    };
    const probeConfig = (current: typeof form, model?: string) => ({
      kind: current.kind as "openai" | "anthropic" | "openclaw", baseUrl: current.base_url.trim(), apiKey: current.api_key.trim(),
      model: model || current.models[0] || current.modelDraft.trim(), agentId: current.agent_id.trim(), maxTokens: current.max_tokens
    });
    const testProvider = async () => {
      if (!form.base_url.trim() || form.probeBusy) return;
      update({ probeBusy: "probe", probeMessage: "", probeKind: "" });
      try {
        const result: any = await window.hymnix.provider.probe(probeConfig(form));
        if (result?.ok) {
          const fetched: string[] = Array.isArray(result.models) ? result.models : [];
          update({ probeBusy: "", probeKind: "ok", probeMessage: tf("Connected in {ms} ms", { ms: String(result.latencyMs ?? 0) }), models: fetched.length ? [...new Set([...form.models, ...fetched])] : form.models });
        } else {
          update({ probeBusy: "", probeKind: "error", probeMessage: result?.message || t("Could not connect") });
        }
      } catch (reason) {
        update({ probeBusy: "", probeKind: "error", probeMessage: reason instanceof Error ? reason.message : String(reason) });
      }
    };
    const fetchProviderModels = async () => {
      if (!form.base_url.trim() || form.probeBusy) return;
      update({ probeBusy: "models", probeMessage: "", probeKind: "" });
      try {
        const result: any = await window.hymnix.provider.models(probeConfig(form));
        if (result?.ok && Array.isArray(result.models)) {
          update({ probeBusy: "", probeKind: "ok", probeMessage: tf("Found {count} models", { count: String(result.models.length) }), models: [...new Set([...form.models, ...result.models])] });
        } else {
          update({ probeBusy: "", probeKind: "error", probeMessage: result?.message || t("Could not connect") });
        }
      } catch (reason) {
        update({ probeBusy: "", probeKind: "error", probeMessage: reason instanceof Error ? reason.message : String(reason) });
      }
    };
    return <div className="card provider-form">
      <div className="provider-form-head">
        <h3>{form.id ? t("Edit provider") : t("Add provider")}</h3>
        <button type="button" className="btn ghost" onClick={() => setProviderForm(null)}>{t("Close")}</button>
      </div>
      <div className="segmented provider-form-tabs">
        <button type="button" className={form.tab === "catalog" ? "active" : ""} onClick={() => update({ tab: "catalog" })}>{t("Provider catalog")}</button>
        <button type="button" className={form.tab === "custom" ? "active" : ""} onClick={() => update({ tab: "custom" })}>{t("Custom API")}</button>
      </div>
      {form.tab === "catalog" && <div className="provider-catalog">{PROVIDER_CATALOG.map((preset) => <button type="button" key={preset.id} className={"catalog-pill" + (form.catalogId === preset.id ? " active" : "")} onClick={() => applyCatalog(preset.id)}>
        <strong>{t(preset.label)}</strong><small className="mono">{preset.base ? preset.base.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : t("Custom endpoint")}</small>
      </button>)}</div>}
      <div className="setting-row"><label>{t("Name")}</label><div className="controls"><input value={form.label} onChange={(event) => update({ label: event.target.value })} placeholder="DeepSeek" /></div></div>
      <div className="setting-row"><label>{t("Base URL")}</label><div className="controls"><input className="mono" value={form.base_url} onChange={(event) => update({ base_url: event.target.value })} placeholder="https://api.deepseek.com/v1" /></div></div>
      <div className="setting-row"><label>{t("API key")}</label><div className="controls"><input type="password" value={form.api_key} onChange={(event) => update({ api_key: event.target.value })} placeholder={form.id ? t("Leave empty to keep the saved key") : "sk-..."} /></div></div>
      <div className="setting-row provider-connect-row"><label>{t("Connection")}</label><div className="controls">
        <button type="button" className="btn" onClick={() => void testProvider()} disabled={!!form.probeBusy || !form.base_url.trim()}>{t(form.probeBusy === "probe" ? "Testing..." : "Test connection")}</button>
        <button type="button" className="btn" onClick={() => void fetchProviderModels()} disabled={!!form.probeBusy || !form.base_url.trim()}>{t(form.probeBusy === "models" ? "Fetching models..." : "Fetch models")}</button>
      </div></div>
      {form.probeMessage && <p className={"provider-probe-result " + form.probeKind} role="status">{form.probeKind === "ok" ? "✓ " : "× "}{form.probeMessage}</p>}
      <div className="setting-row"><label>{t("Protocol")}</label><div className="controls segmented">{([["openai", "OpenAI compatible"], ["anthropic", "Anthropic"], ["openclaw", "OpenClaw"]] as const).map(([kind, label]) => <button type="button" key={kind} className={form.kind === kind ? "active" : ""} onClick={() => update({ kind })}>{t(label)}</button>)}</div></div>
      <div className="setting-row"><label>{t("Models")}</label><div className="controls"><input value={form.modelDraft} onChange={(event) => update({ modelDraft: event.target.value })} placeholder="deepseek-chat" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addDraft(); } }} /><button type="button" className="btn" onClick={addDraft}>{t("Add")}</button></div></div>
      {form.models.length > 0 && <div className="chip-row">{form.models.map((name) => <span className="chip" key={name}>{name}<button type="button" aria-label={t("Remove")} onClick={() => update({ models: form.models.filter((entry) => entry !== name) })}>×</button></span>)}</div>}
      <details className="provider-advanced">
        <summary>{t("Advanced")}</summary>
        <div className="setting-row"><label>{t("Agent id")}</label><div className="controls"><input value={form.agent_id} onChange={(event) => update({ agent_id: event.target.value })} placeholder="main" /></div></div>
        <div className="setting-row"><label>{t("Max output tokens")}</label><div className="controls"><input type="number" min={0} step={256} value={form.max_tokens || ""} placeholder="0" onChange={(event) => update({ max_tokens: Math.max(0, Math.floor(Number(event.target.value) || 0)) })} /></div></div>
        <div className="setting-row"><label>{t("Supports Max reasoning")}</label><div className="controls"><button type="button" className={"switch" + (form.max_effort ? " on" : "")} aria-pressed={form.max_effort} aria-label={t("Supports Max reasoning")} onClick={() => update({ max_effort: !form.max_effort })}><span /></button></div></div>
      </details>
      <div className="provider-form-actions">
        <button type="button" className="btn" onClick={() => setProviderForm(null)}>{t("Cancel")}</button>
        <button type="button" className="btn primary" onClick={() => void submitProviderForm()} disabled={providersBusy || !form.base_url.trim()}>{t("Save provider")}</button>
      </div>
    </div>;
  }

  function renderRemote() {
    return <div className="models-section">
      <div className="remote-intro">
        <h3>{t("Remote hosts")}</h3>
              </div>
      {netError && <div className="card gateway-alert" role="alert"><span>{netError}</span><button type="button" className="btn" onClick={() => setNetError("")}>{t("Dismiss")}</button></div>}
      <div className="card">
        <div className="setting-row"><label>{t("Tunnel address")}</label><div className="controls"><input value={serverBase} onChange={(event) => setServerBase(event.target.value)} placeholder="https://xxxx.trycloudflare.com" /></div></div>
        <div className="setting-row"><label>{t("Share name")}</label><div className="controls"><input value={guestName} onChange={(event) => setGuestName(event.target.value)} placeholder="Hymnix Orbit" /></div></div>
        <div className="setting-row"><label>{t("Connection password")}</label><div className="controls"><input type="password" value={guestPassword} onChange={(event) => setGuestPassword(event.target.value)} /><button type="button" className="btn" onClick={() => void testConnection()} disabled={netBusy || shareTest.state === "testing"}>{t(shareTest.state === "testing" ? "Testing..." : "Test connection")}</button><button type="button" className="btn primary" onClick={() => void guestConnect().then((ok) => { if (ok) setShareTest({ state: "ok", message: t("Connected. Chats now run on the friend's hardware.") }); })} disabled={netBusy}>{netBusy ? t("Working...") : mode === "remote" ? t("Reconnect") : t("Connect")}</button></div></div>
        {shareTest.state === "fail" && <ErrorPanel title={t("Could not connect")} cause={shareTest.category || shareTest.message} fix={t("Try again")} onFix={() => void testConnection()} details={shareTest.message} />}
        {shareTest.state === "ok" && <p className="panel-note success-text" role="status">✓ {shareTest.message}</p>}
        {mode === "remote" && <div className="setting-row"><label>{t("Connected")}</label><div className="controls"><span className={"status-pill " + (state === "ready" ? "success" : "warning")}><span className="status-dot" />{serverBase}{health?.gateway && health.gateway !== "direct" ? ` · v${health.gateway}` : ""}</span><button type="button" className="btn danger" onClick={disconnectGuest}>{t("Disconnect and use this computer")}</button></div></div>}
        {mode === "remote" && state !== "ready" && <p className="panel-note" role="status">{t("Remote host is not responding. Check that the host is online and sharing is still running.")}</p>}
        <div className="favourite-row"><button type="button" className="btn tonal" onClick={rememberHost} disabled={!serverBase.trim()}>{t("Save to favourites")}</button></div>
        {savedHosts.length > 0 && <div className="host-list">{savedHosts.map((host) => <div className="host-row" key={host.url}><button type="button" className="panel-link" onClick={() => { setServerBase(host.url); setGuestName(host.name); }}><strong>{host.name}</strong><small>{host.url}</small></button><button type="button" className="btn ghost" onClick={() => forgetHost(host.url)}>{t("Remove")}</button></div>)}</div>}
      </div>
      <div className="card share-cta">
        <div><h3>{t("Share this computer instead")}</h3></div>
        <button type="button" className="btn" onClick={() => setActive("Gateway")}>{t("Open sharing")}</button>
      </div>
    </div>;
  }

  function renderModels() {
    const tabs: Array<"Installed" | "Discover" | "Downloads"> = ["Installed", "Discover", "Downloads"];
    return <section className="page models-page">
      <div className="page-head">
        <div className="page-head-copy"><h2>{t("Models")}</h2></div>
        <div className="page-actions">{modelsSection === "local" && <button type="button" className="btn" onClick={() => void loadModels()}>{t("Refresh models")}</button>}</div>
      </div>
      <nav className="section-tabs" role="tablist" aria-label={t("Model sources")}>
        {([
          ["local", t("Local models"), t("Runs on this computer.")],
          ["api", t("Cloud API"), t("Saved provider profiles.")],
          ["remote", t("Remote hosts"), t("Runs on a friend's machine over a tunnel.")]
        ] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={modelsSection === key} className={modelsSection === key ? "active" : ""} onClick={() => setModelsSection(key)}>
          <strong>{label}</strong>
        </button>)}
      </nav>
      {modelsSection === "local" && <div className="models-section">
        {renderOllamaNotice()}
        <div className="tab-strip model-tabs" role="tablist" aria-label={t("Model sections")}>{tabs.map((tab) => <button role="tab" aria-selected={modelsTab === tab} className={modelsTab === tab ? "tab active" : "tab"} key={tab} onClick={() => setModelsTab(tab)}>{t(tab)}{tab === "Downloads" && downloadOccupied ? <span className="count-badge">1</span> : null}</button>)}</div>
        {modelsTab === "Installed" && <div className="card model-table-card">
          <div className="section-heading"><div><h3 className="card-title">{t("Installed models")}</h3></div></div>
          {models.length === 0 && state === "starting" ? <SkeletonList rows={4} /> : models.length === 0 ? <div className="empty-state"><strong>{t("No model installed yet.")}</strong><button type="button" className="btn primary" onClick={() => setModelsTab("Discover")}>{t("Discover models")}</button></div> : <div className="model-table"><div className="model-table-head"><span>{t("Name")}</span><span>{t("Status")}</span><span>{t("Actions")}</span></div>{models.map((item) => <div className="model-table-row" key={item.name}>
            <span className="catalog-main"><strong>{item.name}</strong><small>{item.name.split(":")[1] || t("Installed model")}</small></span>
            <span className={item.loaded ? "status-pill success" : "status-pill neutral"}><span className="status-dot" />{item.loaded ? t("Loaded") : t("Installed")}</span>
            <span className="controls"><button type="button" className={item.loaded ? "btn" : "btn primary"} onClick={() => { setModel(item.name); void modelAction(item.loaded ? "stop" : "start", item.name); }} disabled={modelBusy === item.name}>{(item.name && modelBusy === item.name) ? t("Loading...") : item.loaded ? t("Unload") : t("Load")}</button><button type="button" className="btn danger" onClick={() => setModelDeleteTarget(item.name)} disabled={modelBusy === item.name}>{t("Delete")}</button></span>
          </div>)}</div>}
        </div>}
        {modelsTab === "Discover" && <ModelCatalog installedNames={models.map((item) => item.name)} filters={catalogFilters} onFiltersChange={setCatalogFilters} lang={lang} remote={remoteActive()} downloadDisabled={!!modelBusy} activeDownload={downloadOccupied ? download?.model : undefined} downloadPaused={download?.phase === "paused"} onDownload={(name) => void pullModelByName(name)} note={modelNote} />}
        {modelsTab === "Downloads" && <div className="card download-list"><h3 className="card-title">{t("Downloads")}</h3>{download ? (() => {
          const percent = download.completed != null && download.total ? Math.floor(100 * download.completed / download.total) : null;
          const eta = download.bytesPerSecond && download.total && download.completed != null && download.bytesPerSecond > 0
            ? Math.max(0, Math.round((download.total - download.completed) / download.bytesPerSecond)) : null;
          return <div className="download-row">
            <span className="model-mark">↓</span>
            <span className="catalog-main"><strong>{download.model}</strong><small>{t(download.phase)} · {download.status || downloadStage(download.status)}</small>
              {download.phase === "downloading" && <div className="download-inline"><div className="progress"><i style={{ width: (percent ?? 0) + "%" }} /></div><small>{percent != null ? percent + "%" : ""}{download.bytesPerSecond ? " · " + downloadBytes(download.bytesPerSecond, lang) + "/s" : ""}{eta != null ? " · " + formatDuration(eta) + " " + t("left") : ""}</small></div>}
            </span>
            <span className="controls"><span className="status-pill">{download.phase === "downloading" ? t("In progress") : t(download.phase)}</span>
              {download.phase === "downloading" && <button type="button" className="btn" onClick={() => stopModelDownload("pause")}>{t("Pause download")}</button>}
              {download.phase === "paused" && <button type="button" className="btn primary" onClick={resumeModelDownload}>{t("Resume download")}</button>}
              {download.phase !== "complete" && download.phase !== "failed" && <button type="button" className="btn danger" onClick={() => stopModelDownload("cancel")}>{t("Cancel download")}</button>}
              {(download.phase === "complete" || download.phase === "failed" || download.phase === "cancelled") && <button type="button" className="btn" onClick={() => setDownload(null)}>{t("Close")}</button>}
            </span>
          </div>;
        })() : <div className="empty-state"><strong>{t("No active downloads")}</strong><button type="button" className="btn primary" onClick={() => setModelsTab("Discover")}>{t("Discover models")}</button></div>}</div>}
      </div>}
      {modelsSection === "api" && renderProviders()}
      {modelsSection === "remote" && renderRemote()}
    </section>;
  }

  function renderTerminal() {
    const hints = [t("↑ history"), "Tab " + t("complete"), t("scroll to inspect")].join(" · ");
    // System rows that carry a warning are promoted to their own level, otherwise
    // the Warn filter had nothing to match and showed system chatter instead.
    const levelOf = (item: Entry): Entry["tag"] => item.tag === "err" ? "err" : item.tag === "warn" ? "warn" : item.tag === "sys" && /warn|警告|deprecat/i.test(item.text) ? "warn" : item.tag;
    const visibleTermEntries = termEntries.filter((item) => (terminalFilter === "All" || levelOf(item) === (terminalFilter === "Info" ? "out" : terminalFilter === "Warn" ? "warn" : terminalFilter === "Error" ? "err" : "sys")) && (!terminalSearch.trim() || item.text.toLowerCase().includes(terminalSearch.trim().toLowerCase())));
    return <section className="term-shell">
      <div className="term-head"><span className="term-title">HYMNIX ORBIT <i>//</i> {t("TERMINAL")}</span><span className="term-clock">{localStamp()}<i className="term-bars"><b /><b /><b /><b /></i></span></div>
      <div className="term-status">
        <span className="term-key">{t("Status")}</span>
        <span className="term-pill">{t("Link")} <b>{t(state)}</b></span>
        <span className="term-pill">{t("Working directory")} <b>{filesRoot || "-"}</b></span>
        <span className="term-pill">{t("Process")} <b>{termBusy ? t("Running") : t("Idle")}</b></span>
        <span className="term-pill">{t("Model")} <b>{model || "-"}</b></span>
        <span className="term-pill">{t("Tunnel")} <b>{t({ off: "Not started", starting: "Starting", up: "Ready", lost: "Disconnected", failed: "Failed" }[tunnelState] || "Not started")}</b></span>
        <span className="term-pill">GPU <b>{stats?.gpu != null ? stats.gpu + "%" : "-"}</b></span>
        <span className="term-pill">VRAM <b>{stats?.vramUsed != null ? stats.vramUsed + "/" + stats.vramTotal + "G" : "-"}</b></span>
        <span className="term-pill">RAM <b>{stats ? (stats.ramUsed / 1024).toFixed(1) + "/" + (stats.ramTotal / 1024).toFixed(1) : "-"}G</b></span>
      </div>
      <div className="term-model">
        <span className="term-key">{t("Model")}</span>
        <select value={model} onChange={(event) => setModel(event.target.value)}>{models.length === 0 && <option value="-">{t("No model list loaded")}</option>}{models.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select>
        <button className="term-btn" onClick={() => setActive("Models")}>{t("Apply")}</button>
        <span className="term-dim">{t("Billing")}</span>
        <span className="term-dim">{t("Quota")} {models.length}</span>
        <button className="term-btn" onClick={() => void loadModels()}>{t("Save")}</button>
      </div>
      {bridgeConnection && <details className="term-bridge-connection">
        <summary>{t("Local reply bridge connection")}</summary>
        <label>{t("Endpoint")} <input aria-label={t("Endpoint")} readOnly value={bridgeConnection.endpoint} /></label>
        <label>{t("Bridge token")} <input aria-label={t("Bridge token")} readOnly value={bridgeConnection.token} /></label>
      </details>}
      <div className="term-mode-switch" role="tablist" aria-label={t("Terminal mode")}>
        <button type="button" role="tab" aria-selected={termMode === "command"} className={termMode === "command" ? "active" : ""} onClick={() => setTermMode("command")}>{t("Command")}</button>
        <button type="button" role="tab" aria-selected={termMode === "shell"} className={termMode === "shell" ? "active" : ""} onClick={() => setTermMode("shell")}>{t("TERMINAL")}</button>
      </div>
      {termMode === "shell" && <TerminalPane lang={lang} cwd={filesRoot} preferredProfile={terminalProfileRequest || undefined} onSessionChange={setPtySession} />}
      <div className="term-logbar"><span className="term-log-title">{t("System log")} <small>{visibleTermEntries.length} {t("entries")}</small></span><div className="term-logfilters">{["All", "Info", "Warn", "Error"].map((filter) => <button className={terminalFilter === filter ? "active" : ""} key={filter} onClick={() => setTerminalFilter(filter)}>{t(filter)}</button>)}</div><input ref={terminalSearchRef} className="term-search" type="search" value={terminalSearch} onChange={(event) => setTerminalSearch(event.target.value)} placeholder={tf("Search logs · {shortcut}", { shortcut: "Ctrl+F" })} aria-label={t("Search logs")} /><span className="term-logactions"><button className="term-link" onClick={() => void copyText(visibleTermEntries.map((item) => item.time + "  " + item.tag.toUpperCase() + "  " + item.text).join("\n"))}>{t("Copy")}</button><button className="term-link" onClick={() => { setTermEntries([]); setBridgeReplies([]); }}>{t("Clear")}</button></span></div>
      <div className={"term-body" + (termMode === "shell" ? " pane-hidden" : "")}>
        {visibleTermEntries.length === 0 ? <div className="term-line"><span className="term-time">--:--:--.---</span><span className="term-tag sys">SYS</span><span className="term-text dim">{termEntries.length ? t("No entries match these filters") : t("No output yet")}</span></div>
          : visibleTermEntries.map((item, index) => { const level = levelOf(item); return <div className="term-line" key={index}><span className="term-time">{item.time}</span><span className={"term-tag " + level}>{level.toUpperCase()}</span><span className="term-text">{item.text}</span></div>; })}
        {bridgeReplies.length > 0 && <section className="term-bridge-replies" aria-label={t("External replies")}>
          {bridgeReplies.map((reply, index) => <div key={index} className="term-line">
            <span className="term-time">{new Date(reply.receivedAt).toLocaleTimeString()}</span>
            <span className="term-tag out">{reply.provider.toUpperCase()}</span>
            <span className="term-text" data-no-translate dir="auto">{reply.text}</span>
          </div>)}
        </section>}
      </div>
      <form className={"term-input" + (termMode === "shell" ? " pane-hidden" : "")} onSubmit={(event) => { event.preventDefault(); void runTerm(); }}>
        <span className="term-caret">&gt;</span>
        <input value={termCmd} onChange={(event) => setTermCmd(event.target.value)} placeholder={t("Type a command…")}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" && termHistory.current.length) { event.preventDefault(); const next = Math.max(0, termCursor.current - 1); termCursor.current = next; setTermCmd(termHistory.current[next] || ""); }
            if (event.key === "ArrowDown" && termHistory.current.length) { event.preventDefault(); const next = Math.min(termHistory.current.length, termCursor.current + 1); termCursor.current = next; setTermCmd(termHistory.current[next] || ""); }
            if (event.key === "Tab") { event.preventDefault(); const builtins = ["help", "status", "models", "clear", "bridge on", "bridge status", "bridge inbox", "bridge off"]; const typed = termCmd.trim(); const match = typed ? builtins.find((name) => name.startsWith(typed)) : undefined; if (match) setTermCmd(match); }
          }} />
        <button className="term-exec" type="submit" disabled={termBusy}>{t("Execute")}</button>
      </form>
      <div className="term-foot"><span>{t("Uptime")} {health?.uptime_s ? health.uptime_s + "s" : "-"}   {t("Log entries")} {termEntries.length}</span></div>
      <div className="term-hint">{t("Commands")}: status · models · model [name] · start/stop [name] · pull [name] · tunnel on|off · hardware · config · set [key] [value] · logtail · export · bridge on|status|inbox|off · {hints}</div>
    </section>;
  }

  /** Carry a conversation to another machine as one file, and read it back. */
  async function exportSessionFile(id: string): Promise<void> {
    const record = savedSessions.find((item) => item.id === id);
    if (!record) return;
    const result = await window.hymnix.sessions.exportFile({ name: record.name, model: record.model, createdAt: record.createdAt, messages: record.messages });
    if (result.ok) { setToast({ message: t("Session exported") }); window.setTimeout(() => setToast(null), 2400); }
  }
  async function importSessionFile(): Promise<void> {
    const result = await window.hymnix.sessions.importFile();
    if (!result.ok) {
      if (!result.canceled) { setToast({ message: t("That file is not a Hymnix session") }); window.setTimeout(() => setToast(null), 2600); }
      return;
    }
    const session = result.session as { name: string; model?: string; createdAt?: string; messages: Array<{ role: "user" | "assistant"; content: string; at?: string; reasoning?: string }> };
    const now = new Date().toISOString();
    const record: LocalChatSession = { id: newSessionId(), name: session.name || t("Imported session"), createdAt: session.createdAt || now, updatedAt: now, count: session.messages.length, model: session.model || model, draft: "", messages: session.messages.map((m) => ({ role: m.role, content: m.content, at: m.at, reasoning: m.reasoning })), pinned: false };
    const next = [record, ...savedSessions].slice(0, 200);
    setSavedSessions(next); writeChatSessions(next);
    setCurrentSessionId(record.id); setSessionName(record.name); setMessages(record.messages); setActive("Chat");
    setToast({ message: t("Session imported") }); window.setTimeout(() => setToast(null), 2400);
  }
  function renderHistory() {
    // Ranked search: every term must appear, a title match comes first, and each row
    // keeps the sentence it matched so the list explains itself.
    const searchable = sessions.map((item) => ({
      id: item.id,
      name: item.name,
      updatedAt: item.at,
      messages: (savedSessions.find((session) => session.id === item.id)?.messages || []).map((message) => ({ role: message.role, content: message.content })),
    }));
    const query = historyQuery.trim();
    const hits = query ? rankSessions(searchable, query) : [];
    const hitById = new Map(hits.map((hit) => [hit.id, hit]));
    const filtered = query
      ? sessions.filter((item) => hitById.has(item.id)).sort((left, right) => (hitById.get(right.id)?.score || 0) - (hitById.get(left.id)?.score || 0))
      : sessions;
    return <section className="view-page">
      <div className="page-head"><div><label>{t("CONVERSATIONS")}</label><h2>{t("History")}</h2><p>{t("Saved conversations on this machine.")}</p></div><button className="btn danger" onClick={() => setClearAllConfirm(true)} disabled={!sessions.length}>{t("Clear all")}</button></div>
      <div className="history-toolbar"><input type="search" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setHistoryQuery(""); } }} placeholder={t("Search conversations...")} aria-label={t("Search conversations")} /><button type="button" className="btn" onClick={() => void importSessionFile()}>{t("Import session")}</button><span className="hint">{filtered.length} {t("conversations")} · ~{formatTokenCount(usageTotals(filtered.map((item) => savedSessions.find((session) => session.id === item.id) || { messages: [] })).tokens)} {t("tokens")}{pricePerMillion > 0 ? " · ~" + formatCost(costOf(usageTotals(filtered.map((item) => savedSessions.find((session) => session.id === item.id) || { messages: [] })).tokens, pricePerMillion)) : ""}</span></div>
      {filtered.length === 0 ? <div className="card empty-state"><div className="empty-orbit" aria-hidden="true"><img src={brandIcon} alt="" /></div><strong>{sessions.length ? t("No conversations match your search") : t("Your conversations will appear here")}</strong><span>{sessions.length ? t("Try another search term.") : t("Messages are saved automatically on this device.")}</span><button className="btn primary" onClick={createSession}>{t("Start chatting")}</button></div> : <div className="list conversation-list">{filtered.map((item) => {
        const record = savedSessions.find((session) => session.id === item.id);
        const snippet = record?.messages.find((message) => message.role === "user")?.content || t("No message preview");
        return <div className="list-row conversation-row" key={item.id}
          onContextMenu={(event) => { event.preventDefault(); const record = savedSessions.find((session) => session.id === item.id); if (!record) return; setHistoryMenu({ id: item.id, x: event.clientX, y: event.clientY }); }}>
          <span className="conversation-mark">✦</span>
          <button className="conversation-open" onClick={() => openSession(item.id)}><strong>{item.name}</strong><small>{hitById.get(item.id)?.snippet || snippet}</small><span className="conversation-meta"><span className="model-chip">{item.model || t("No model")}</span><span className="chip" title={t("Estimated tokens")}>~{formatTokenCount(record ? sessionUsage(record.messages).tokens : 0)}</span>
{pricePerMillion > 0 && record ? <span className="chip" title={t("Estimated cost")}>{formatCost(costOf(sessionUsage(record.messages).tokens, pricePerMillion))}</span> : null}<span>{item.at ? new Date(item.at).toLocaleString(lang === "zh" ? "zh-CN" : "en-US") : ""}</span></span></button>
          <span className="conversation-actions"><button className="icon-action" title={t("Export as Markdown")} aria-label={t("Export as Markdown")} onClick={() => { const row = savedSessions.find((session) => session.id === item.id); if (row) void exportConversation({ name: row.name, model: row.model, createdAt: row.createdAt, updatedAt: row.updatedAt, messages: row.messages }); }}>⤓</button><button className="icon-action" title={t("Export as HTML")} aria-label={t("Export as HTML")} onClick={() => { const row = savedSessions.find((session) => session.id === item.id); if (row) void exportConversationHtml({ name: row.name, model: row.model, createdAt: row.createdAt, updatedAt: row.updatedAt, messages: row.messages }); }}>◈</button><button className="icon-action" title={t("Save as session file")} aria-label={t("Save as session file")} onClick={() => void exportSessionFile(item.id)}>⇪</button><button className="icon-action" title={item.pinned ? t("Unpin") : t("Pin")} aria-label={item.pinned ? t("Unpin conversation") : t("Pin conversation")} onClick={() => togglePinSession(item.id)}>{item.pinned ? "★" : "☆"}</button><button className="icon-action row-delete" title={t("Delete conversation")} aria-label={t("Delete conversation")} onClick={(event) => { event.stopPropagation(); deleteSession(item.id); }}><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6.5 4V2.8h3V4M5 4l.6 9.2h4.8L11 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></span>
        </div>;
      })}</div>}
      {historyMenu && (() => {
        const target = savedSessions.find((session) => session.id === historyMenu.id);
        if (!target) return null;
        return <>
                  <div className="history-menu-backdrop" role="presentation" onMouseDown={() => setHistoryMenu(null)} onContextMenu={(event) => { event.preventDefault(); setHistoryMenu(null); }} />
                  <div className="conversation-menu history-menu" role="menu" style={{ left: Math.min(historyMenu.x, window.innerWidth - 220), top: Math.min(historyMenu.y, window.innerHeight - 150) }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setHistoryMenu(null); } }}>
            <button type="button" role="menuitem" onClick={() => { openSession(historyMenu.id); setHistoryMenu(null); }}>{t("Open")}</button>
            <button type="button" role="menuitem" onClick={() => { void exportConversation(target); setHistoryMenu(null); }}>{t("Export as Markdown")}</button>
            <button type="button" role="menuitem" onClick={() => { void copyConversation({ name: target.name, model: target.model, createdAt: target.createdAt, updatedAt: target.updatedAt, messages: target.messages }); setHistoryMenu(null); }}>{t("Copy conversation as Markdown")}</button>
            <button type="button" role="menuitem" onClick={() => { void exportConversationHtml(target); setHistoryMenu(null); }}>{t("Export as HTML")}</button>
            <hr />
            <button type="button" role="menuitem" className="danger" onClick={() => { deleteSession(historyMenu.id); setHistoryMenu(null); }}>{t("Delete conversation")}</button>
          </div>
        </>;
      })()}
    </section>;
  }

  function renderGateway() {
    const online = hostClients.length ? hostClients.filter((client) => client.online !== false).length : (health?.clients_online ?? 0);
    const passwordScore = passwordStrength(hostPassword).score;
    const steps = [
      { key: "name", label: t("Name this computer"), done: !!hostName.trim() },
      { key: "password", label: t("Set a share password"), done: hostPassword.trim().length >= 10 && passwordScore >= 2 },
      { key: "share", label: t("Start sharing"), done: tunnelState === "up" },
    ];
    return <section className="view-page">
      <div className="page-head"><div><label>{t("SHARING & CONNECTIONS")}</label><h2>{t("Sharing")}</h2></div><button className="btn ghost" onClick={() => { void loadNetwork(); void loadCloud(); void loadHealth(); void loadHostClients(); }}>{t("Refresh")}</button></div>
      {netError && <div className="card gateway-alert" role="alert"><span>{netError}</span><button type="button" className="btn" onClick={() => setNetError("")}>{t("Dismiss")}</button></div>}
      {!remoteActive() && (health?.gateway_ready === false || health?.gateway_state === "failed") && <div className="card gateway-alert"><span><strong>{t("Gateway status")}:</strong> {health?.gateway_error || health?.gateway_last_error || t("Gateway failed to start")}</span><button type="button" className="btn" onClick={() => void window.hymnix.restartGateway().then(() => loadHealth(true)).catch(() => loadHealth(true))}>{t("Restart gateway")}</button></div>}
<div className="sharing-summary card"><span className={"status-pill " + (tunnelState === "up" ? "success" : "neutral")}><span className="status-dot" />{t(tunnelState === "up" ? "Sharing" : "Not sharing")}</span><span>{t("Clients online")}: <strong>{online}</strong></span><span className="public-link">{tunnelUrl || t("No public link yet")}</span><span className="status-pill neutral">{t("Gateway version")}: {health?.gateway && health.gateway !== "direct" ? health.gateway : __APP_VERSION__}</span>{tunnelUrl && <button className="btn tonal" onClick={() => void copyText(tunnelUrl)}>{t("Copy link")}</button>}{tunnelUrl && <button className="btn" onClick={() => setQrOpen(true)}>{t("Show QR code")}</button>}</div>
      <div className="section-head"><div><h3>{t("Share this computer")}</h3></div></div>

        <div className="card">
          <h3 className="card-title">{t("Host a server")}</h3>
          <ol className="share-steps">{steps.map((step, index) => <li key={step.key} className={step.done ? "done" : ""}><span className="share-step-number">{step.done ? "✓" : index + 1}</span>{step.label}</li>)}</ol>
          <div className="setting-row"><label>{t("Share name")}</label><div className="controls"><input value={hostName} onChange={(event) => setHostName(event.target.value)} placeholder="Hymnix Orbit" /><button className="btn" onClick={() => void saveIdentity()}>{t("Save")}</button></div></div>
          <div className="setting-row"><label>{t("Share password")}</label><div className="controls"><input type="password" value={hostPassword} onChange={(event) => setHostPassword(event.target.value)} placeholder={t("Set a password")} /><button className="btn" onClick={() => { const next = Array.from(crypto.getRandomValues(new Uint8Array(10))).map((value) => "abcdefghjkmnpqrstuvwxyz23456789"[value % 32]).join(""); setHostPassword(next); void window.hymnix.network.saveIdentity({ host_password: next }); }}>{t("Generate")}</button><button className="btn" onClick={() => void copyText(hostPassword)} disabled={!hostPassword}>{t("Copy")}</button></div></div>
          <PasswordMeter password={hostPassword} />
          {!!hostPassword.trim() && passwordScore < 2 && <p className="panel-note warning-text">{t("Use at least 10 characters so friends cannot guess the password.")}</p>}
          <div className="setting-row"><label>{t("Tunnel state")}</label><div className="controls"><span className="inline-status"><span className="dot" data-state={tunnelState === "up" ? "ready" : tunnelState === "starting" ? "connecting" : tunnelState === "failed" || tunnelState === "lost" ? "error" : "idle"} aria-hidden="true" /><strong>{t({ off: "Not started", starting: "Starting", up: "Ready", lost: "Disconnected", failed: "Failed" }[tunnelState] || "Not started")}</strong></span><button className="btn primary" onClick={() => { if (tunnelState === "up" || tunnelState === "starting") { if (online > 0) setStopShareConfirm(true); else void toggleTunnel("stop"); } else void toggleTunnel("start"); }} disabled={netBusy || (tunnelState !== "up" && tunnelState !== "starting" && !(hostName.trim() && hostPassword.trim().length >= 10 && passwordScore >= 2))} title={tunnelState === "up" || tunnelState === "starting" ? undefined : !hostName.trim() ? t("Give this computer a name first.") : !hostPassword.trim() ? t("Sharing without a password is blocked.") : passwordScore < 2 ? t("Use at least 10 characters so friends cannot guess the password.") : undefined}>{tunnelState === "up" || tunnelState === "starting" ? t("Stop sharing") : t("Start sharing")}</button><button className="btn" onClick={() => void toggleTunnel("restart")} disabled={netBusy || !(hostName.trim() && hostPassword.trim().length >= 10 && passwordScore >= 2)}>{t("Restart")}</button></div></div>
          <div className="setting-row"><label>{t("Public address")}</label><div className="controls"><input className="mono" readOnly value={tunnelUrl || t("Not started")} /><button className="btn" onClick={() => void copyText(tunnelUrl)} disabled={!tunnelUrl}>{t("Copy")}</button><button className="btn" onClick={() => setQrOpen(true)} disabled={!tunnelUrl}>{t("QR code")}</button></div></div>
                            </div>
        <div className="card">
          <h3 className="card-title">{t("Connected people")}</h3>
          {hostClients.length ? <div className="client-list">{hostClients.map((client: any, index: number) => <div className="client-row" key={client.ip || index}>
            <span className="avatar">{index + 1}</span>
            <span><strong>{tf("Client {n}", { n: String(index + 1) })}</strong><small>{client.last_seen || ""} · {client.requests ?? 0} {t("requests")}</small></span>
            <span className="status-pill neutral">{client.online === false ? t("Offline") : t("Online")}</span>
            <button className="btn danger" onClick={() => void disconnectClient(String(client.ip || ""))} disabled={!client.ip}>{t("Disconnect")}</button>
          </div>)}</div> : <div className="empty-inline">{online ? tf("{count} connected · refresh to list them", { count: String(online) }) : t("No one is connected right now.")}</div>}
        </div>

      {renderMonitor()}
    </section>;
  }
    /** A tag is shown in the reader's language; old rows without one stay untagged. */
  function labelText(label?: { zh: string; en: string }): string {
    if (!label) return "";
    return getLang() === "zh" ? label.zh : label.en;
  }
  function renderChangelog() {
    return <section className="view-page">
      <div className="page-head">
        <div><label>{t("RELEASE NOTES")}</label><h2>{t("Changelog")}</h2></div>
        <div className="page-actions" />
      </div>
      {changelog.length === 0
        ? <div className="empty-state"><strong>{t("Nothing to show yet")}</strong><span>{t("The release notes ship with the app.")}</span></div>
        : <div className="release-list">{changelog.map((release) => <article className="release-card" key={release.version}>
            <div className="release-card-head">
              <span className="release-version">v{release.version}</span>
              {release.latest && <span className="release-latest">{t("Latest")}</span>}
              {release.date && <span className="release-date">{release.date}</span>}
            </div>
            <h3 className="release-headline">{release.headline}</h3>
            <div className="release-sections">
              {release.sections.map((section) => <section className="release-section" key={section.title}>
                <h4>{section.title}</h4>
                <ul>{section.items.map((item, index) => <li key={index}>{item.label && <code className="release-code">{item.label}</code>}{item.text}</li>)}</ul>
              </section>)}
            </div>
          </article>)}
        </div>}
    </section>;
  }

  function renderPlugins() {
    const enabledCount = plugins.filter((item) => item.enabled).length;
    const loadedCount = plugins.filter((item) => item.loaded).length;
    return <section className="view-page plugin-page">
      <div className="page-head"><div><label>{t("EXTENSIONS")}</label><h2>{t("Plugin center")}</h2></div>
        <div className="header-actions"><button type="button" className="btn ghost" onClick={() => void loadPlugins()} disabled={pluginsBusy || !!pluginActionBusy}>{t(pluginsBusy ? "Loading plugins..." : "Refresh plugins")}</button><button type="button" className="btn primary" onClick={() => void installPlugin()} disabled={pluginsBusy || !!pluginActionBusy}>{t("Install local plugin")}</button></div>
      </div>
      <div className="plugin-summary card"><span>{tf("Installed {count} · Enabled {enabled} · Loaded {loaded}", { count: String(plugins.length), enabled: String(enabledCount), loaded: String(loadedCount) })}</span></div>
      {pluginsError && <div className="error" role="alert">{pluginsError}</div>}
      {pluginsBusy && plugins.length === 0 && !pluginsError && <div className="card empty-state" role="status"><strong>{t("Loading plugins...")}</strong></div>}
      {!pluginsBusy && !pluginsError && plugins.length === 0 && <div className="card empty-state"><strong>{t("No plugins installed")}</strong></div>}
      <div className="plugin-grid">{plugins.map((item) => {
        const permissions = Array.isArray(item.permissions) ? item.permissions : [];
        const granted = Array.isArray(item.granted) ? item.granted : [];
        const allGranted = permissions.every((permission) => granted.includes(permission));
        const busy = pluginActionBusy !== "";
        return <article className="card plugin-card" key={item.id}>
          <header className="plugin-card-head"><div><h3>{t(item.name)}</h3><p className="plugin-meta">{item.id} · {t("Version")} {item.version || "—"} · {t("Author")} {item.author || "—"}</p></div><span className={item.loaded ? "status-pill success" : item.enabled ? "status-pill neutral" : "status-pill neutral"}>{t(item.loaded ? "Loaded" : item.enabled ? "Enabled" : "Disabled")}</span></header>
          <p className="plugin-description">{t(item.description || "No description")}</p>
          <div className="plugin-meta-row"><span>{t("Capabilities")}: {item.capabilities.length ? item.capabilities.map((value) => t(value)).join(" · ") : "—"}</span><span>{item.source ? t(item.source === "trusted" ? "Trusted source" : "Unverified local source") : ""}</span></div>
          {item.error && <div className="plugin-error" role="alert">{t("Plugin manifest rejected")}: {t(item.error)}</div>}
          <div className="plugin-permissions"><strong>{t("Requested permissions")}</strong>{permissions.length ? permissions.map((permission) => {
            const hasPermission = granted.includes(permission);
            return <div className="plugin-permission" key={permission}><code>{permission}</code><span className={hasPermission ? "permission-state granted" : "permission-state"}>{t(hasPermission ? "Granted" : "Not granted")}</span><button type="button" className="btn ghost" disabled={busy} aria-pressed={hasPermission} onClick={() => void changePlugin(hasPermission ? "revoke" : "grant", item.id, permission)}>{t(hasPermission ? "Revoke" : "Grant")}</button></div>;
          }) : <span className="plugin-no-permissions">{t("No permissions requested")}</span>}</div>
          {!allGranted && <p className="plugin-permission-note">{t("All requested permissions must be granted first.")}</p>}
          <div className="plugin-actions"><button type="button" className={item.enabled ? "btn" : "btn primary"} disabled={busy || (!item.enabled && (!allGranted || !!item.error))} onClick={() => void changePlugin(item.enabled ? "disable" : "enable", item.id)}>{t(item.enabled ? "Disable" : "Enable")}</button>{item.enabled && <button type="button" className="btn" disabled={busy} onClick={() => void changePlugin(item.loaded ? "reload" : "load", item.id)}>{t(item.loaded ? "Reload" : "Load")}</button>}<button type="button" className="btn danger" disabled={busy} onClick={() => setPluginDeleteTarget(item)}>{t("Uninstall")}</button></div>
        </article>;
      })}</div>
    </section>;
  }
  function renderMonitor() {
    const statusLabel = state === "ready" ? t("Ready") : state === "connecting" ? t("Starting") : t(state);
    const clients = Array.isArray(statusData?.clients) ? statusData.clients : [];
    const recent = Array.isArray(statusData?.recent) ? statusData.recent : [];
    return <section className="view-page">
      <div className="page-head"><div><label>{t("GATEWAY MONITOR")}</label><h2>{t("Monitor")}</h2></div><div className="header-actions"><label className="inline-toggle"><input type="checkbox" checked={monitorAutoRefresh} onChange={(event) => setMonitorAutoRefresh(event.target.checked)} />{t("Auto refresh · 5s")}</label><button className="btn ghost" onClick={() => { void loadHealth(); if (adminKey.trim()) void loadStatus(); void pollTunnel(); }}>{t("Refresh")}</button></div></div>
      <div className="metric-grid">
        <div className="metric-card"><span>{t("Status")}</span><strong><i className={"status-dot " + (state === "ready" ? "success" : "warning")} />{statusLabel}</strong></div>
        <div className="metric-card"><span>{t("Models")}</span><strong>{health?.models ?? models.length}</strong></div>
        <div className="metric-card"><span>{t("Clients online")}</span><strong>{hostClients.length ? hostClients.filter((client) => client.online !== false).length : (health?.clients_online ?? statusData?.online ?? 0)}</strong></div>
        <div className="metric-card"><span>{t("Uptime")}</span><strong>{formatDuration(health?.uptime_s)}</strong></div>
      </div>
      <div className="card monitor-details"><h3 className="card-title">{t("Service details")}</h3>
        <div className="detail-grid"><span>{t("Version")}</span><strong className="mono">{statusData?.gateway?.version || "—"}</strong><span>{t("Connection")}</span><strong>{health?.gateway || "—"}</strong><span>{t("Gateway address")}</span><strong className="mono">{gatewayBase.replace("http://", "")}</strong><span>{t("Model service")}</span><strong>{health?.ollama ? t("Online") : t("Offline")}</strong><span>{t("Tunnel")}</span><strong>{t({ off: "Not started", starting: "Starting", up: "Ready", lost: "Disconnected", failed: "Failed" }[tunnelState] || "Not started")}</strong><span>{t("Public address")}</span><strong className="mono">{tunnelUrl || "—"}</strong></div>
      </div>
      <div className="card"><div className="setting-row admin-key-row"><label>{t("Admin key")}</label><div className="controls"><input type="password" value={adminKey} onChange={(event) => setAdminKey(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void loadStatus(); }} placeholder={t("Admin key")} /><button className="btn primary" onClick={() => void loadStatus()}>{t("Load details")}</button><button className="btn" onClick={() => void rememberAdminKey(true)} disabled={!adminKey.trim()}>{t("Remember on this device")}</button><button className="btn ghost" onClick={() => void rememberAdminKey(false)}>{t("Forget")}</button></div></div>{statusError && <p className="error">{statusError}</p>}</div>
      <div className="card"><h3 className="card-title">{t("Connected clients")}</h3>{clients.length ? <div className="client-list">{clients.map((client: any, index: number) => <div className="client-row" key={index}><span className="avatar">{index + 1}</span><span><strong>{t("Client")} {index + 1}</strong><small>{t("Last active")} · {formatDuration(client.last_seen ? Math.max(0, Math.floor((Date.now() - new Date(client.last_seen).getTime()) / 1000)) : undefined)}</small></span><span className="status-pill neutral">{client.online === false ? t("Offline") : t("Online")}</span></div>)}</div> : null}</div>
      <div className="card"><h3 className="card-title">{t("Recent activity")}</h3>{recent.length ? <div className="activity-list">{recent.slice(0, 8).map((entry: any, index: number) => <div className="activity-row" key={index}><span className="activity-dot" /><span><strong>{entry.model || entry.path || t("Gateway request")}</strong><small>{entry.t || entry.ts || ""} · {entry.status || ""}</small></span><span>{entry.elapsed_ms ? `${entry.elapsed_ms} ms` : ""}</span></div>)}</div> : null}</div>
    </section>;
  }

  function renderSupport() {
    return <section className="view-page">
      <div className="page-head"><div><label>{t("SUPPORT")}</label><h2>{t("Sponsor")}</h2></div></div>
      <div className="card">
        <div className="setting-row"><label>{t("Sponsor")}</label><div className="controls"><button className="btn primary" onClick={() => void window.hymnix.system.openExternal("https://ifdian.net/a/hymnixstudio")}>{t("Open sponsor page")}</button></div></div>
        <div className="setting-row"><label>{t("Source code")}</label><div className="controls"><button className="btn" onClick={() => void window.hymnix.system.openExternal("https://github.com/CarrisFlynn/hymnix-ai-server")}>github.com/CarrisFlynn/hymnix-ai-server</button></div></div>
        <div className="setting-row"><label>{t("License")}</label><div className="controls"><span>{t("Open source. See LICENSE in the repository.")}</span></div></div>
        <div className="setting-row"><label>{t("Aurora project email")}</label><div className="controls"><button className="btn" onClick={() => void copyText("aurora.hymn@outlook.com")}>aurora.hymn@outlook.com</button></div></div>
        <div className="setting-row"><label>{t("Hymnix Studio email")}</label><div className="controls"><button className="btn" onClick={() => void copyText("hymnixstudio@outlook.com")}>hymnixstudio@outlook.com</button></div></div>
        <div className="setting-row"><label>{t("Carris personal email")}</label><div className="controls"><button className="btn" onClick={() => void copyText("shayhyhmnix@gmail.com")}>shayhyhmnix@gmail.com</button></div></div>
        <div className="setting-row"><label>{t("Carris on X")}</label><div className="controls"><button className="btn" onClick={() => void window.hymnix.system.openExternal("https://x.com/ShayHymnix")}>x.com/ShayHymnix</button></div></div>
      </div>
    </section>;
  }
  async function setSetting(key: keyof typeof DEFAULT_UI_SETTINGS, value: unknown) {
    setUiSettings((current) => ({ ...current, [key]: value }) as typeof current);
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1600);
    if (key === "gpuAcceleration" || key === "cacheDir" || key === "dpiScaling") {
      setRestartKeys((current) => current.includes(key) ? current : [...current, key]);
    }
    try { const saved = await window.hymnix.settings.set({ [key]: value }); setUiSettings({ ...DEFAULT_UI_SETTINGS, ...saved }); }
    catch (reason) { setStartupNote(reason instanceof Error ? reason.message : String(reason)); }
  }
  function enabledSearchEngines(): string[] {
    const current = Array.isArray(uiSettings.searchEngines) ? uiSettings.searchEngines : DEFAULT_SEARCH_ENGINES;
    return SEARCH_ENGINE_ORDER.filter((id) => current.includes(id));
  }
  async function toggleSearchEngine(id: string): Promise<void> {
    const current = enabledSearchEngines();
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    if (!next.length) { setToast({ message: t("Keep at least one search engine enabled") }); window.setTimeout(() => setToast(null), 2600); return; }
    setSearchTests({});
    await setSetting("searchEngines", next);
  }
  async function moveSearchEngine(id: string, direction: -1 | 1): Promise<void> {
    const current = enabledSearchEngines();
    const index = current.indexOf(id); const target = index + direction;
    if (index < 0 || target < 0 || target >= current.length) return;
    const next = current.slice(); [next[index], next[target]] = [next[target], next[index]];
    await setSetting("searchEngines", next);
  }
  async function testEnabledSearchEngines(): Promise<void> {
    const engines = enabledSearchEngines();
    if (!engines.length || searchTesting) return;
    setSearchTesting(true); setSearchTests({});
    try {
      const report = await window.hymnix.web.test({ engines, query: "OpenAI" }).catch(() => null);
      const results = report?.results || [];
      const map: Record<string, { ok: boolean; ms: number; hits: number; error?: string }> = {};
      for (const row of results) map[row.engine] = { ok: row.ok, ms: row.ms, hits: row.hits, ...(row.error ? { error: row.error } : {}) };
      setSearchTests(map);
      if (!results.length) setToast({ message: t("Search test failed") });
    } catch { setToast({ message: t("Search test failed") }); }
    finally { setSearchTesting(false); }
  }
async function exportConversationOffice(kind: "docx" | "pptx" | "xlsx", rawPath: string): Promise<void> {
  if (!messages.length) { setToast({ message: t("Nothing to export yet.") }); window.setTimeout(() => setToast(null), 3200); return; }
  const roleLabel = (role: string): string => role === "user" ? t("You") : t("Assistant");
  const clean = (text: string): string => text.replace(/\r\n/g, "\n").trim();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const overwrite = /(?:^|\s)--(?:overwrite|force)\b/i.test(rawPath);
  const typed = rawPath.replace(/(?:^|\s)--(?:overwrite|force)\b/gi, " ").trim().replace(/^["']|["']$/g, "");
  let target = typed || ("orbit-export-" + kind + "-" + stamp + "." + kind);
  const absolute = /^[A-Za-z]:[\\/]/.test(target) || /^[\\/]/.test(target);
  if (!absolute) {
    const root = await window.hymnix.workspace.current().catch(() => null);
    const base = String(root?.effective || root?.path || "").replace(/[\\/]+$/, "");
    if (base) target = base + "/" + target;
  }
  const title = sessionName || t("Conversation");
  try {
    const result = kind === "docx"
      ? await window.hymnix.office.createDocx({ path: target, title, overwrite, paragraphs: messages.slice(0, 1000).map((message) => roleLabel(message.role) + ":\n" + clean(message.content).slice(0, 1800)) })
      : kind === "pptx"
        ? await window.hymnix.office.createPptx({ path: target, title, overwrite, slides: [{ title, bullets: [] }, ...messages.slice(0, 59).map((message) => { const lines = clean(message.content).split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 20).map((line) => line.slice(0, 500)); return { title: (roleLabel(message.role) + " · " + (lines[0] || t("Message"))).slice(0, 80), bullets: lines.length ? lines : [t("Message")] }; })] })
        : await window.hymnix.office.createXlsx({ path: target, title, overwrite, sheets: [{ name: "Messages", rows: [[t("Role"), t("Message")], ...messages.slice(0, 199).map((message) => [roleLabel(message.role), clean(message.content).slice(0, 500)])] }] });
    if (!result.ok) { setToast({ message: result.message || t("Request failed") }); window.setTimeout(() => setToast(null), 4200); return; }
    setToast({ message: tf("Exported to {path}", { path: result.path }) }); window.setTimeout(() => setToast(null), 4200);
    void openOfficePreview(result.path);
  } catch (reason) {
    setToast({ message: reason instanceof Error ? reason.message : String(reason) }); window.setTimeout(() => setToast(null), 4200);
  }
}
function closeOfficePreview(): void { setOfficePreviewOpen(false); setOfficePreviewBusy(false); setOfficePreviewData(null); setOfficePreviewError(""); setOfficePreviewPath(""); }
async function openOfficePreview(rawPath: string): Promise<void> {
  const path = rawPath.trim().replace(/^["']|["']$/g, "");
  if (!path) { setToast({ message: t("Usage: /office <path>") }); window.setTimeout(() => setToast(null), 3200); return; }
  setOfficePreviewOpen(true); setOfficePreviewBusy(true); setOfficePreviewPath(path); setOfficePreviewData(null); setOfficePreviewError("");
  try {
    const result = await window.hymnix.office.preview(path);
    setOfficePreviewData(result);
    if (!result.ok) setOfficePreviewError(result.message || t("Preview failed"));
  } catch (reason) { setOfficePreviewError(reason instanceof Error ? reason.message : String(reason)); }
  finally { setOfficePreviewBusy(false); }
}
async function handleImageReferenceFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  const next = [...imageGenReferences];
  for (const file of files) {
    if (next.length >= 4) { setImageGenNotice(t("At most 4 reference images.")); break; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setImageGenNotice(t("Reference image must be PNG, JPEG or WebP.")); continue; }
    if (file.size > 8 * 1024 * 1024) { setImageGenNotice(t("Reference image is larger than 8 MB.")); continue; }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("read_failed")); reader.readAsDataURL(file); });
      next.push({ name: file.name, dataUrl });
      setImageGenNotice("");
    } catch { setImageGenNotice(t("Reference image could not be read.")); }
  }
  setImageGenReferences(next);
}
async function generateImageNow(): Promise<void> {
  const prompt = imageGenPrompt.trim();
  if (!prompt || imageGenBusy) return;
  setImageGenBusy(true); setImageGenNotice(""); setImageGenImages([]);
  try {
    const result = await window.hymnix.mediaGen.image({ prompt, size: imageGenSize.trim() || undefined, count: Math.min(4, Math.max(1, Math.round(Number(imageGenCount) || 1))), ...(imageGenReferences.length ? { referenceImages: imageGenReferences.map((item) => ({ name: item.name, dataUrl: item.dataUrl })) } : {}) });
    if (result.ok) setImageGenImages((result.images || []).map((item) => ({ ...(item.url ? { url: item.url } : {}), ...(item.dataUrl ? { dataUrl: item.dataUrl } : {}), ...(item.path ? { path: item.path } : {}) })));
    else setImageGenNotice(result.error?.message || t("Generation failed"));
  } catch (reason) { setImageGenNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setImageGenBusy(false); }
}
async function handleVideoFrameFile(kind: "first" | "last", file: File): Promise<void> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setVideoGenNotice(t("Frame image must be PNG, JPEG or WebP.")); return; }
  if (file.size > 8 * 1024 * 1024) { setVideoGenNotice(t("Frame image is larger than 8 MB.")); return; }
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("read_failed")); reader.readAsDataURL(file); });
    if (kind === "first") setVideoGenFirstFrame({ name: file.name, dataUrl }); else setVideoGenLastFrame({ name: file.name, dataUrl });
    setVideoGenNotice("");
  } catch { setVideoGenNotice(t("Frame image could not be read.")); }
}
async function generateVideoNow(): Promise<void> {
  const prompt = videoGenPrompt.trim();
  if (!prompt || videoGenBusy) return;
  setVideoGenBusy(true); setVideoGenNotice(""); setVideoGenUrl("");
  try {
    const result = await window.hymnix.mediaGen.video({ prompt, durationSeconds: Math.min(30, Math.max(1, Math.round(Number(videoGenDuration) || 5))), aspectRatio: videoGenAspect.trim() || undefined, ...(videoGenFirstFrame ? { firstFrame: { name: videoGenFirstFrame.name, dataUrl: videoGenFirstFrame.dataUrl } } : {}), ...(videoGenLastFrame ? { lastFrame: { name: videoGenLastFrame.name, dataUrl: videoGenLastFrame.dataUrl } } : {}) });
    if (result.ok) setVideoGenUrl(result.videoUrl || "");
    else setVideoGenNotice(result.error?.message || t("Generation failed"));
  } catch (reason) { setVideoGenNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setVideoGenBusy(false); }
}
async function refreshSub2api(): Promise<void> {
  try { const state = await window.hymnix.sub2api.state(); setSub2apiState(state); setSub2apiBase(state.baseUrl || "https://sub.svpai.net"); }
  catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
}
async function saveSub2apiBase(url: string): Promise<void> {
  setSub2apiBusy(true);
  try {
    const state = await window.hymnix.sub2api.setBaseUrl(url.trim());
    setSub2apiState(state); setSub2apiBase(state.baseUrl || "https://sub.svpai.net");
    setSub2apiModels([]); setSub2apiBalance(""); setSub2apiNotice("");
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function loginSub2api(): Promise<void> {
  if (!sub2apiEmail.trim() || !sub2apiPassword) { setSub2apiNotice(t("Enter your email and password first.")); return; }
  setSub2apiBusy(true); setSub2apiNotice("");
  try {
    const result = await window.hymnix.sub2api.login(sub2apiEmail.trim(), sub2apiPassword);
    setSub2apiState(result.state);
    if (result.models.length) setSub2apiModels(result.models);
    if (!result.ok) setSub2apiNotice(result.error?.message || t("Sign in failed"));
    else { setSub2apiPassword(""); setSub2apiNotice(tf("Signed in as {email}", { email: result.state.email || sub2apiEmail.trim() })); }
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function syncSub2apiModels(): Promise<void> {
  setSub2apiBusy(true); setSub2apiNotice("");
  try {
    const result = await window.hymnix.sub2api.syncModels();
    if (result.ok) { setSub2apiModels(result.data.models); setSub2apiNotice(tf("Models synced: {count}", { count: String(result.data.count) })); }
    else setSub2apiNotice(result.error?.message || t("Request failed"));
    setSub2apiState(await window.hymnix.sub2api.state());
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function rotateSub2apiKey(): Promise<void> {
  setSub2apiBusy(true); setSub2apiNotice("");
  try {
    const result = await window.hymnix.sub2api.ensureKey(true);
    setSub2apiState(result.state);
    if (result.ok) setSub2apiNotice(tf("Key rotated: {key}", { key: result.state.keyMasked || "—" }));
    else setSub2apiNotice(result.error?.message || t("Request failed"));
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function applySub2api(): Promise<void> {
  setSub2apiBusy(true); setSub2apiNotice("");
  try {
    const result = await window.hymnix.sub2api.apply();
    setSub2apiState(result.state);
    if (!result.ok) setSub2apiNotice(result.error?.message || t("Request failed"));
    else { await loadCloud(); await loadProviders(); setSub2apiNotice(tf("Sub2API applied: {model}", { model: result.model || "" })); }
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function logoutSub2api(): Promise<void> {
  setSub2apiBusy(true);
  try { const state = await window.hymnix.sub2api.logout(); setSub2apiState(state); setSub2apiModels([]); setSub2apiBalance(""); setSub2apiPassword(""); setSub2apiNotice(t("Signed out.")); }
  catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function redeemSub2api(): Promise<void> {
  const code = sub2apiCode.trim();
  if (!code) return;
  setSub2apiBusy(true); setSub2apiNotice("");
  try {
    const result = await window.hymnix.sub2api.redeem(code);
    if (result.ok) { setSub2apiCode(""); setSub2apiBalance(typeof result.data.balance === "number" ? String(result.data.balance) : ""); setSub2apiNotice(t("Redeemed.")); }
    else setSub2apiNotice(result.error?.message || t("Redeem failed"));
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
async function refreshSub2apiBalance(): Promise<void> {
  setSub2apiBusy(true);
  try {
    const result = await window.hymnix.sub2api.balance();
    if (result.ok) { setSub2apiBalance(String(result.data.balance)); setSub2apiNotice(tf("Balance: {balance}", { balance: "¥" + result.data.balance.toFixed(2) })); }
    else setSub2apiNotice(result.error?.message || t("Request failed"));
  } catch (reason) { setSub2apiNotice(reason instanceof Error ? reason.message : String(reason)); }
  finally { setSub2apiBusy(false); }
}
  async function resetSection(section: string): Promise<void> {
    if (section === "General") {
      changeLang("en"); setWorkspace("Default workspace");
    } else if (section === "Appearance") {
      changeTheme("camellia-white");
      setDensityPreference("comfortable"); setTextScalePreference(100);
      setMotionPreference(false); setSoftenAccent(false);
    } else if (section === "Startup and runtime") {
      const patch = { betaChannel: false, runAtStartup: false, dpiScaling: false, startFullscreen: false, autoUpdate: true, smoothScroll: true, gpuAcceleration: true };
      setUiSettings((current) => ({ ...current, ...patch }));
      try { setUiSettings({ ...DEFAULT_UI_SETTINGS, ...await window.hymnix.settings.set(patch) }); } catch { /* keep defaults in memory */ }
    } else if (section === "Models and storage") {
      await setSetting("cacheDir", ""); await setSetting("previewMode", "inapp");
    } else if (section === "Search") {
      await setSetting("searchEngines", DEFAULT_SEARCH_ENGINES.slice());
      await setSetting("searchSearxUrl", "");
      await setSetting("searchApiKeys", {});
      setSearchTests({});
    } else if (section === "Sharing and security") {
      try { localStorage.removeItem("hymnix.hosts"); } catch { /* private mode */ }
      setSavedHosts([]); setHostPassword(""); setGuestPassword(""); setShareTest({ state: "idle", message: "" });
    } else if (section === "Shortcuts") {
      setEnterSwaps(false);
    }
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1600);
  }
  async function chooseCacheDir() {
    // Uses its own picker: the workspace picker also repointed the file browser
    // root and the terminal working directory at the cache folder.
    try {
      const picked = await window.hymnix.workspace.chooseCacheDir();
      if (picked?.selected && picked.path) await setSetting("cacheDir", picked.path);
    } catch { /* cancelled */ }
  }
  async function openPreview(target: string) {
    if (uiSettings.previewMode === "browser") { await window.hymnix.system.openExternal(/^https?:/i.test(target) ? target : "file:///" + target.replace(/\\/g, "/")); return; }
    try { await window.hymnix.preview.open(target); setPreviewOpen(true); }
    catch (reason) { setStartupNote(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function closePreview() { try { await window.hymnix.preview.close(); } catch { /* ignore */ } setPreviewOpen(false); }
  async function saveIdentity() {
    try {
      await window.hymnix.network.saveIdentity({ host_name: hostName, host_password: hostPassword });
      setNetError("");
    } catch (reason) { setNetError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function loadCloud() {
    try {
      const info: any = await window.hymnix.cloud.get();
      setCloudBase(String(info?.base_url || ""));
      setCloudModel(String(info?.model || ""));
      setCloudMasked(String(info?.api_key_masked || ""));
      // The stored key comes back only over loopback; keeping it in state is what
      // makes a chat turn work right after a restart.
      setCloudKey(String(info?.api_key || ""));
      setSource(info?.chat_source === "cloud" ? "cloud" : "local");
      setProviderKind(normalizeProviderKind(info?.kind));
      setAgentId(String(info?.agent_id || ""));
      setProviderMaxTokens(Number(info?.max_tokens || 0) || 0);
      setCloudStatus("");
    } catch (reason) { setCloudStatus(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function loadProviders(): Promise<void> {
    try {
      const data = await window.hymnix.providers.list();
      setProviders(Array.isArray(data.providers) ? data.providers : []);
      setActiveProviderId(String(data.active || ""));
      setProviderError("");
    } catch (reason) { setProviderError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function providerAction(payload: Record<string, unknown>): Promise<boolean> {
    setProvidersBusy(true); setProviderError("");
    try {
      const data = await window.hymnix.providers.save(payload);
      setProviders(Array.isArray(data.providers) ? data.providers : []);
      setActiveProviderId(String(data.active || ""));
      if (data.ok === false) { setProviderError(String(data.detail || data.error || "provider_error")); return false; }
      return true;
    } catch (reason) { setProviderError(reason instanceof Error ? reason.message : String(reason)); return false; }
    finally { setProvidersBusy(false); }
  }
  async function loadToolPolicy(): Promise<void> {
    try {
      const data = await window.hymnix.config.get();
      const value = String((data?.values as Record<string, unknown>)?.tool_policy || "workspace");
      setToolPolicy(value === "read" || value === "full" ? value : "workspace");
    } catch { /* gateway not ready yet */ }
  }
  async function applyToolPolicy(next: "read" | "workspace" | "full"): Promise<void> {
    const previous = toolPolicy;
    setToolPolicy(next);
    try { await window.hymnix.config.set({ tool_policy: next }); }
    catch (reason) { setToolPolicy(previous); setStartupNote(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function chooseToolPolicy(next: "read" | "workspace" | "full"): Promise<void> {
    setPolicyMenu(false);
    // Widening to full access is a consent decision: the dialog spells out what
    // stops happening, and nothing changes until the box is ticked.
    if (next === "full" && toolPolicy !== "full") { setRiskAcknowledged(false); setPolicyConfirm({ next }); return; }
    await applyToolPolicy(next);
  }
  function openProviderForm(id?: string): void {
    const existing = id ? providers.find((item) => item.id === id) : undefined;
    const preset = existing ? undefined : (PROVIDER_CATALOG.find((item) => item.id === "deepseek") || PROVIDER_CATALOG[0]);
    setProviderForm({
      id: existing?.id || "", label: existing?.label || preset?.label || "", kind: existing?.kind || preset?.kind || "openai",
      base_url: existing?.base_url || preset?.base || "", api_key: "", models: existing?.models ? [...existing.models] : preset ? [...preset.models] : [],
      max_effort: existing?.max_effort || false, agent_id: existing?.agent_id || "", max_tokens: existing?.max_tokens || 0,
      tab: existing ? "custom" : "catalog", catalogId: existing ? "custom" : "deepseek", modelDraft: "",
      probeBusy: "", probeMessage: "", probeKind: ""
    });
  }
  function applyCatalog(id: string): void {
    const preset = PROVIDER_CATALOG.find((item) => item.id === id);
    setProviderForm((current) => current ? {
      ...current, catalogId: id,
      label: preset ? preset.label : current.label,
      kind: preset ? preset.kind : current.kind,
      base_url: preset ? preset.base : current.base_url,
      models: preset && preset.models.length ? [...preset.models] : current.models,
      probeBusy: "", probeMessage: "", probeKind: ""
    } : current);
  }
  async function submitProviderForm(): Promise<void> {
    if (!providerForm) return;
    const ok = await providerAction({ action: "save", provider: {
      id: providerForm.id, label: providerForm.label || "Provider", kind: providerForm.kind,
      base_url: providerForm.base_url, api_key: providerForm.api_key, models: providerForm.models,
      max_effort: providerForm.max_effort, agent_id: providerForm.agent_id, max_tokens: providerForm.max_tokens
    } });
    if (ok) { setProviderForm(null); setToast({ message: t("Provider saved") }); window.setTimeout(() => setToast(null), 2200); }
  }
  async function chooseModel(choice: { kind: "local" | "cloud" | "remote"; model: string; providerId?: string }): Promise<void> {
    setModelPopover("closed"); setModelQuery("");
    if (choice.kind === "local") { setSource("local"); setModel(choice.model); return; }
    if (choice.kind === "cloud" && choice.providerId) {
      const ok = await providerAction({ action: "select", id: choice.providerId, model: choice.model });
      if (ok) await loadCloud();
      return;
    }
    setModel(choice.model);
  }
  function goConfigure(target: "api" | "remote"): void {
    setModelPopover("closed");
    setActive("Models");
    setModelsSection(target);
    if (target === "api" && !providerForm) openProviderForm();
  }
  function providerDraft() {
    return { kind: providerKind, baseUrl: cloudBase.trim(), apiKey: cloudKey.trim(), model: cloudModel.trim(), agentId: agentId.trim(), maxTokens: providerMaxTokens };
  }
  function switchProviderKind(kind: ProviderKind): void {
    setProviderKind(kind);
    const preset = PROVIDER_PRESETS.find((item) => item.kind === kind) || PROVIDER_PRESETS[0];
    // Only replace an address or model that came from a preset; anything the user
    // typed for a different backend must survive the switch.
    setCloudBase((current) => (!current.trim() || PROVIDER_PRESETS.some((item) => item.base === current.trim()) ? preset.base : current));
    setCloudModel((current) => (!current.trim() || PROVIDER_PRESETS.some((item) => item.model === current.trim()) ? preset.model : current));
    setProviderModels([]);
    setCloudStatus("");
  }
  async function saveCloud() {
    try {
      const info: any = await window.hymnix.cloud.save({ kind: providerKind, base_url: cloudBase.trim(), model: cloudModel.trim(), api_key: cloudKey.trim(), agent_id: agentId.trim(), max_tokens: providerMaxTokens, chat_source: source, cloud_enabled: source === "cloud" });
      setCloudMasked(String(info?.api_key_masked || ""));
      // Keep the key in state: the field is masked on screen, and the next chat
      // turn must not go out without it.
      setCloudStatus(t("Provider settings saved."));
    } catch (reason) { setCloudStatus(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function testCloud() {
    setProviderBusy(true);
    setCloudStatus(t("Testing..."));
    try {
      const result: any = await window.hymnix.provider.probe(providerDraft());
      if (result?.ok) {
        const list: string[] = Array.isArray(result.models) ? result.models : [];
        setProviderModels(list);
        const names = list.slice(0, 4).join(", ");
        setCloudStatus(`${result.latencyMs ?? 0} ms · ${t("Reachable, models:")} ${list.length}${names ? " · " + names : ""}`);
      } else {
        setCloudStatus(String(result?.message || t("Could not reach this provider.")));
      }
    } catch (reason) { setCloudStatus(reason instanceof Error ? reason.message : String(reason)); }
    finally { setProviderBusy(false); }
  }
  async function fetchProviderModels() {
    setProviderBusy(true);
    setCloudStatus(t("Fetching models..."));
    try {
      const result: any = await window.hymnix.provider.models(providerDraft());
      const list: string[] = Array.isArray(result?.models) ? result.models : [];
      setProviderModels(list);
      setCloudStatus(result?.ok ? tf("{count} models returned", { count: String(list.length) }) : String(result?.message || t("No models were returned.")));
    } catch (reason) { setCloudStatus(reason instanceof Error ? reason.message : String(reason)); }
    finally { setProviderBusy(false); }
  }
  async function loadNetwork() {
    try { const info: any = await window.hymnix.network.info(); setHostName(String(info?.host_name || "")); setHostPassword(String(info?.host_password || "")); setTunnelUrl(String(info?.tunnel || "")); }
    catch (reason) { setNetError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function applyTunnel(payload: any) {
    setTunnelState(String(payload?.state || "off"));
    setTunnelUrl(String(payload?.url || ""));
    const nextLog: string[] = Array.isArray(payload?.log) ? payload.log.slice(-12) : [];
    // Diff against the previous snapshot held in a ref. Doing it inside the state
    // updater pushed terminal rows from a render-time function, which StrictMode
    // ran twice and duplicated every tunnel line.
    const fresh = nextLog.filter((line) => !tunnelLogRef.current.includes(line));
    tunnelLogRef.current = nextLog;
    setTunnelLog(nextLog);
    if (fresh.length) setTermEntries((current) => [...current, ...fresh.map((line) => ({ time: stamp(), tag: "sys" as const, text: "[tunnel] " + line }))]);
  }
  async function pollTunnel() {
    try { applyTunnel(await window.hymnix.network.tunnelStatus()); }
    catch { /* gateway not ready yet */ }
  }
  async function loadHostClients(): Promise<void> {
    try { const result: any = await window.hymnix.network.clients(); setHostClients(Array.isArray(result?.clients) ? result.clients : []); }
    catch { /* gateway not ready yet */ }
  }
  async function toggleTunnel(action: "start" | "stop" | "restart") {
    setNetBusy(true); setNetError("");
    try { applyTunnel(await window.hymnix.network.tunnel(action)); }
    catch (reason) { setNetError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setNetBusy(false); }
  }
  function disconnectGuest(): void {
    // Guests had no way back: setMode("remote") was the only transition in the
    // whole file, so a wrong host meant restarting the app.
    cancel();
    setMode("local");
    setApiKey("");
    setShareTest({ state: "idle", message: "" });
    setToast({ message: t("Using this computer again") });
    window.setTimeout(() => setToast(null), 2400);
    void loadHealth(true);
  }
  // The update card is a state machine, not a button that opens a page: check,
  // download, install, and say which of those failed. Portable builds report that
  // they cannot update at all instead of offering a dead end.
  const applyUpdateStateRef = useRef<(state: unknown) => void>(() => undefined);
  async function checkUpdates(): Promise<void> {
    setUpdateState({ status: "checking", title: t("Checking for updates…"), detail: "", url: "" });
    try {
      const result = await window.hymnix.updates.check();
      applyUpdateState(result);
    } catch (reason) {
      setUpdateState({ status: "error", title: t("Could not check for updates"), detail: reason instanceof Error ? reason.message : String(reason), url: "" });
    }
  }
  // Copy and flow follow DSH's updater: a plain statement of where the update stands,
  // the version in the sentence, and a failure that says which step broke and why.
  function applyUpdateState(raw: unknown): void {
    const state = (raw || {}) as { phase?: string; current?: string; version?: string; percent?: number; failedOperation?: string; error?: string; upToDate?: boolean };
    const version = state.version || "";
    const current = state.current || __APP_VERSION__;
    if (state.phase === "disabled") {
      setUpdateState({ status: "unsupported", title: t("This build cannot update itself"), detail: t("Portable builds do not install over themselves. Download the installer to move to a new version."), url: "" });
      return;
    }
    if (state.phase === "checking") { setUpdateState({ status: "checking", title: t("Checking for updates…"), detail: "", url: "" }); return; }
    if (state.phase === "available") { setUpdateState({ status: "available", title: tf("New version available: {version}", { version }), detail: tf("Current version: {version}", { version: current }), url: "" }); return; }
    if (state.phase === "downloading") { setUpdateState({ status: "downloading", title: tf("Downloading {percent}%…", { percent: String(state.percent ?? 0) }), detail: t("The update is downloading in the background. You can continue using the app."), url: "" }); return; }
    if (state.phase === "ready") { setUpdateState({ status: "ready", title: tf("Version {version} is ready to install", { version }), detail: t("The app will close during the update and reopen automatically when it is complete."), url: "" }); return; }
    if (state.phase === "installing") { setUpdateState({ status: "installing", title: t("Preparing to restart…"), detail: "", url: "" }); return; }
    if (state.phase === "error") {
      const network = /network|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up/i.test(state.error || "");
      const title = state.failedOperation === "download" ? t("Could not download the update")
        : state.failedOperation === "install" ? t("Could not install the update")
          : t("Could not check for updates");
      const detail = network ? t("Check your connection and try again.") : (state.error || t("Try again later."));
      setUpdateState({ status: "error", title, detail, url: "" });
      return;
    }
    setUpdateState({ status: "current", title: t("You're up to date!"), detail: tf("Current version: {version}", { version: current }), url: "" });
  }
  // The event stream and the seed hook both arrive here; without this assignment the
  // card only ever updated from the button's own return value.
  applyUpdateStateRef.current = applyUpdateState;
  async function downloadUpdate(): Promise<void> {
    setUpdateState({ status: "downloading", title: tf("Downloading {percent}%…", { percent: "0" }), detail: t("The update is downloading in the background. You can continue using the app."), url: "" });
    try { applyUpdateState(await window.hymnix.updates.download()); }
    catch (reason) { setUpdateState({ status: "error", title: t("Could not download the update"), detail: reason instanceof Error ? reason.message : String(reason), url: "" }); }
  }
  async function installUpdate(): Promise<void> {
    setUpdateState({ status: "installing", title: t("Preparing to restart…"), detail: "", url: "" });
    try { applyUpdateState(await window.hymnix.updates.install()); }
    catch (reason) { setUpdateState({ status: "error", title: t("Could not check for updates"), detail: reason instanceof Error ? reason.message : String(reason), url: "" }); }
  }
async function guestConnect(): Promise<boolean> {
    setNetBusy(true); setNetError("");
    try {
      const result: any = await window.hymnix.network.connect(serverBase.trim(), guestName.trim(), guestPassword);
      if (!isGatewayCompatible(result?.gateway, __APP_VERSION__)) { setNetError(tf("Remote gateway version {version} is not compatible with this Orbit {local}.", { version: String(result?.gateway || ""), local: __APP_VERSION__ })); return false; }
      setApiKey(String(result?.token || "")); setMode("remote"); return true;
    }
    catch (reason) { setNetError(reason instanceof Error ? reason.message : String(reason)); return false; }
    finally { setNetBusy(false); }
  }
  async function testConnection(): Promise<void> {
    if (!serverBase.trim() || !guestPassword) { setShareTest({ state: "fail", message: t("Enter the link and password first."), category: t("Both fields are required.") }); return; }
    setShareTest({ state: "testing", message: t("Testing connection...") });
    try {
      const result: any = await window.hymnix.network.connect(serverBase.trim(), guestName.trim(), guestPassword);
      if (result?.ok === false) throw new Error(result?.error || "connect failed");
      if (!isGatewayCompatible(result?.gateway, __APP_VERSION__)) throw new Error(tf("Remote gateway version {version} is not compatible with this Orbit {local}.", { version: String(result?.gateway || ""), local: __APP_VERSION__ }));
      setShareTest({ state: "ok", message: tf("Connected to {name}", { name: String(result?.name || guestName || t("the host")) }) });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      const { hint } = classifyConnectError(message);
      setShareTest({ state: "fail", message, category: t(hint) });
    }
  }
  function rememberHost(): void {
    if (!serverBase.trim()) return;
    const next = [{ url: serverBase.trim(), name: guestName.trim() || t("Friend's server"), at: new Date().toISOString() }, ...savedHosts.filter((item) => item.url !== serverBase.trim())].slice(0, 12);
    setSavedHosts(next);
    try { localStorage.setItem("hymnix.hosts", JSON.stringify(next)); } catch { /* private mode */ }
    setToast({ message: t("Host saved to favourites") });
    window.setTimeout(() => setToast(null), 2200);
  }
  function forgetHost(url: string): void {
    const next = savedHosts.filter((item) => item.url !== url);
    setSavedHosts(next);
    try { localStorage.setItem("hymnix.hosts", JSON.stringify(next)); } catch { /* private mode */ }
  }
  async function disconnectClient(ip: string): Promise<void> {
    try { await window.hymnix.network.disconnect(ip); await loadStatus(); }
    catch (reason) { setStatusError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function rememberAdminKey(remember: boolean): Promise<void> {
    try {
      if (remember && adminKey.trim()) await window.hymnix.credentials.set("adminKey", adminKey.trim());
      else await window.hymnix.credentials.remove("adminKey");
      setToast({ message: t(remember ? "Admin key stored in the Windows credential vault" : "Admin key removed from this device") });
      window.setTimeout(() => setToast(null), 2600);
    } catch (reason) { setStartupNote(reason instanceof Error ? reason.message : String(reason)); }
  }
  function requestClose(): void {
    let behaviour = "ask";
    try { behaviour = localStorage.getItem("hymnix.closeBehaviour") || "ask"; } catch { /* private mode */ }
    if (tunnelState === "up" && behaviour === "ask") { setClosePromptOpen(true); return; }
    if (tunnelState === "up" && behaviour === "tray") { void window.hymnix.window.control("hide"); return; }
    void window.hymnix.window.control("close");
  }
  function keepSharing(remember: boolean): void {
    if (remember) { try { localStorage.setItem("hymnix.closeBehaviour", "tray"); } catch { /* private mode */ } }
    setClosePromptOpen(false);
    void window.hymnix.window.control("hide");
  }
  async function stopSharingAndClose(): Promise<void> {
    if (tunnelState === "up" || tunnelState === "starting") await toggleTunnel("stop");
    setClosePromptOpen(false);
    void window.hymnix.window.control("close");
  }
  async function loadMemorySummary(): Promise<void> {
    try { const result = await window.hymnix.memory.list(); setMemoryNotes(result.notes || []); } catch { setMemoryNotes([]); }
    try { const hooks = await window.hymnix.hooks.list(); setHookInfo({ enabled: hooks.enabled, hooks: hooks.hooks || [], error: hooks.error }); } catch { setHookInfo({ enabled: false, hooks: [] }); }
  }
  function renderSettings() {
    const hooksSummary = hookInfo.error ? t("The hooks file cannot be read") : hookInfo.hooks.length ? tf("{count} hooks configured", { count: String(hookInfo.hooks.length) }) : t("No hooks configured");
    const memorySummary = memoryNotes.length ? tf("{count} notes kept about this workspace", { count: String(memoryNotes.length) }) : t("Nothing remembered yet");
    const sections = ["General", "Appearance", "Startup and runtime", "Models and storage", "Image and video", "Search", "Sub2API", "Advanced", "Sharing and security", "Shortcuts", "About"];
    // Ranked once per render: the nav buttons and the auto-jump share the same fuzzy order.
    const sectionEntries = sections.map((section) => ({ section, label: t(section), detail: section }));
    const visibleSections = rankSearch(settingsFilter, sectionEntries).map(({ item }) => item.section);
    const sw = (key: keyof typeof DEFAULT_UI_SETTINGS, label: string, hint: string, disabled = false, restart = false) => <div className={disabled ? "setting-row disabled" : "setting-row"} aria-disabled={disabled}>
      <label>{t(label)}{restart && <span className="chip warning">{t("Restart needed")}</span>}</label>
      <div className="controls"><button type="button" className={"switch" + (uiSettings[key] ? " on" : "")} aria-pressed={!!uiSettings[key]} aria-label={t(label)} disabled={disabled} onClick={() => void setSetting(key, !uiSettings[key])}><span /></button></div>
    </div>;
    // Only sections that actually hold settings offer a reset; About and Shortcuts have
    // nothing to restore, so they get a plain heading.
    const resettable = new Set(["General", "Appearance", "Startup and runtime", "Models and storage", "Search", "Sharing and security"]);
    const head = (title: string, section: string) => <div className="card-head"><h3 className="card-title">{t(title)}</h3>{resettable.has(section) ? <button type="button" className="btn ghost reset-button" onClick={() => void resetSection(section)}>{t("Reset to default")}</button> : null}</div>;
    // Clicking a card switches to that preset straight away. There is no separate
    // light/dark/auto switch and no hover preview: the card itself is the choice,
    // and only the theme that is actually active can be ticked.
    const themeCards = (mode: "light" | "dark") => THEMES.filter((preset) => preset.mode === mode).map((preset) => {
      const selected = theme === preset.id;
      return <button type="button" key={preset.id} className={"theme-card " + (selected ? "selected" : "")} onClick={() => { changeTheme(preset.id); setToast({ message: t("Saved") }); window.setTimeout(() => setToast(null), 1800); }} aria-pressed={selected} title={t(preset.label)}>
        <span className="theme-preview" style={{ background: preset.bg }}>
          <i style={{ background: preset.surface }} />
          <i style={{ background: preset.swatch }} />
        </span>
        <span className="theme-card-copy"><strong>{t(preset.label)}</strong></span>
        {selected && <span className="theme-check">✓</span>}
      </button>;
    });
    return <section className="view-page">
      <div className="page-head"><div><label>{t("APPLICATION")}</label><h2>{t("Settings")}</h2></div></div>
      <div className="settings-layout"><nav className="settings-nav" aria-label={t("Settings sections")}><div className="settings-search"><input ref={settingsSearchRef} value={settingsFilter} onChange={(event) => { const value = event.target.value; setSettingsFilter(value); const query = value.trim().toLowerCase(); if (!query) return; const first = rankSearch(value, sectionEntries)[0]?.item.section; if (first && !t(settingsSection).toLowerCase().includes(query)) setSettingsSection(first); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setSettingsFilter(""); } }} placeholder={t("Search settings")} aria-label={t("Search settings")} /></div>{visibleSections.map((section) => <button className={settingsSection === section ? "active" : ""} key={section} onClick={() => setSettingsSection(section)}>{t(section)}</button>)}{visibleSections.length === 0 && <p className="panel-note">{t("No matching settings")}</p>}</nav><div className="settings-content" ref={settingsContentRef}>
        {restartKeys.length > 0 && <div className="restart-bar" role="status"><span>{tf("{count} changes need a restart", { count: String(restartKeys.length) })}</span><button type="button" className="btn primary" onClick={() => void window.hymnix.window.control("restart")}>{t("Restart now")}</button><button type="button" className="btn ghost" onClick={() => setRestartKeys([])}>{t("Later")}</button></div>}
        {settingsSection === "General" && <div className="card">{head("General", "General")}
          <div className="setting-row"><label>{t("Language")}</label><div className="controls segmented"><button className={lang === "en" ? "active" : ""} onClick={() => changeLang("en")}>English</button><button className={lang === "zh" ? "active" : ""} onClick={() => changeLang("zh")}>中文</button></div></div>
          <div className="setting-row"><label>{t("Workspace")}</label><div className="controls"><input value={workspace === "Default workspace" ? t("Default workspace") : workspace} onChange={(event) => setWorkspace(event.target.value)} aria-label={t("Workspace name")} /></div></div>
        </div>}
        {settingsSection === "Image and video" && <>
          <div className="card">{head("Image generation", "Image generation")}
            <div className="setting-row"><label>{t("Base URL")}</label><div className="controls"><input value={uiSettings.imageGenBaseUrl || ""} onChange={(event) => setUiSettings((current) => ({ ...current, imageGenBaseUrl: event.target.value }))} onBlur={(event) => void setSetting("imageGenBaseUrl", event.target.value.trim())} placeholder="https://api.openai.com/v1" aria-label={t("Base URL")} /></div></div>
            <div className="setting-row"><label>{t("API key")}</label><div className="controls"><input type="password" value={uiSettings.imageGenApiKey || ""} onChange={(event) => setUiSettings((current) => ({ ...current, imageGenApiKey: event.target.value }))} onBlur={(event) => void setSetting("imageGenApiKey", event.target.value.trim())} aria-label={t("API key")} autoComplete="off" /></div></div>
            <div className="setting-row"><label>{t("Model")}</label><div className="controls"><input value={uiSettings.imageGenModel || ""} onChange={(event) => setUiSettings((current) => ({ ...current, imageGenModel: event.target.value }))} onBlur={(event) => void setSetting("imageGenModel", event.target.value.trim())} placeholder="gpt-image-1" aria-label={t("Model")} /></div></div>
            <div className="setting-row"><label>{t("Image protocol")}</label><div className="controls"><select value={uiSettings.imageGenProtocol || ""} onChange={(event) => { const value = event.target.value; setUiSettings((current) => ({ ...current, imageGenProtocol: value })); void setSetting("imageGenProtocol", value); }} aria-label={t("Image protocol")}><option value="">{t("Auto")}</option><option value="openai">{t("OpenAI compatible")}</option><option value="minimax">{t("MiniMax native")}</option><option value="dashscope-sync">{t("DashScope sync")}</option><option value="dashscope-async">{t("DashScope Qwen async")}</option></select></div></div>
            <div className="setting-row"><label>{t("Size")}</label><div className="controls"><input value={imageGenSize} onChange={(event) => setImageGenSize(event.target.value)} placeholder="1024x1024" aria-label={t("Size")} /><input type="number" min={1} max={4} value={imageGenCount} onChange={(event) => setImageGenCount(Number(event.target.value) || 1)} aria-label={t("Count")} /></div></div>
            <div className="setting-row"><label>{t("Reference image")}</label><div className="controls">
              <input ref={imageGenRefInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" hidden aria-label={t("Reference image")} onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void handleImageReferenceFiles(files); }} />
              <button type="button" className="btn" onClick={() => imageGenRefInputRef.current?.click()}>{t("Choose reference image")}</button>
              {imageGenReferences.map((item, index) => <span className="gen-ref-item" key={index}><img className="gen-ref-thumb" src={item.dataUrl} alt="" /><span className="chip">{item.name}</span><button type="button" className="btn ghost" onClick={() => setImageGenReferences((current) => current.filter((_, itemIndex) => itemIndex !== index))}>{t("Clear")}</button></span>)}
            </div></div>
            <div className="setting-row"><label>{t("Prompt")}</label><div className="controls"><input value={imageGenPrompt} onChange={(event) => setImageGenPrompt(event.target.value)} placeholder={t("Image prompt")} aria-label={t("Image prompt")} onKeyDown={(event) => { if (event.key === "Enter") void generateImageNow(); }} /><button type="button" className="btn primary" onClick={() => void generateImageNow()} disabled={imageGenBusy || !imageGenPrompt.trim()}>{imageGenBusy ? t("Generating...") : t("Generate image")}</button></div></div>
            {imageGenNotice && <p className="panel-note" role="status">{imageGenNotice}</p>}
            {imageGenImages.length > 0 && <div className="gen-gallery">{imageGenImages.map((item, index) => { const src = item.dataUrl || item.url; if (!src) return null; return item.path ? <button type="button" className="gen-image-open" key={index} title={item.path} aria-label={t("Open image")} onClick={() => { void window.hymnix.preview.open(item.path!); }}><img src={src} alt="" /></button> : <img key={index} src={src} alt="" />; })}</div>}
          </div>
          <div className="card">{head("Video generation", "Video generation")}
            <div className="setting-row"><label>{t("Base URL")}</label><div className="controls"><input value={uiSettings.videoGenBaseUrl || ""} onChange={(event) => setUiSettings((current) => ({ ...current, videoGenBaseUrl: event.target.value }))} onBlur={(event) => void setSetting("videoGenBaseUrl", event.target.value.trim())} placeholder="https://api.example.com/v1" aria-label={t("Base URL")} /></div></div>
            <div className="setting-row"><label>{t("API key")}</label><div className="controls"><input type="password" value={uiSettings.videoGenApiKey || ""} onChange={(event) => setUiSettings((current) => ({ ...current, videoGenApiKey: event.target.value }))} onBlur={(event) => void setSetting("videoGenApiKey", event.target.value.trim())} aria-label={t("API key")} autoComplete="off" /></div></div>
            <div className="setting-row"><label>{t("Model")}</label><div className="controls"><input value={uiSettings.videoGenModel || ""} onChange={(event) => setUiSettings((current) => ({ ...current, videoGenModel: event.target.value }))} onBlur={(event) => void setSetting("videoGenModel", event.target.value.trim())} aria-label={t("Model")} /></div></div>
            <div className="setting-row"><label>{t("Video protocol")}</label><div className="controls"><select value={uiSettings.videoGenProtocol || ""} onChange={(event) => { const value = event.target.value; setUiSettings((current) => ({ ...current, videoGenProtocol: value })); void setSetting("videoGenProtocol", value); }} aria-label={t("Video protocol")}><option value="">{t("Auto")}</option><option value="generic">{t("Generic async")}</option><option value="minimax">{t("MiniMax native")}</option><option value="dashscope">{t("DashScope native")}</option></select></div></div>
            <div className="setting-row"><label>{t("Duration (seconds)")}</label><div className="controls"><input type="number" min={1} max={30} value={videoGenDuration} onChange={(event) => setVideoGenDuration(Number(event.target.value) || 5)} aria-label={t("Duration (seconds)")} /><input value={videoGenAspect} onChange={(event) => setVideoGenAspect(event.target.value)} placeholder="16:9" aria-label={t("Aspect ratio")} /></div></div>
            <div className="setting-row"><label>{t("First frame")}</label><div className="controls">
              <input ref={videoFirstInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={t("First frame")} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void handleVideoFrameFile("first", file); }} />
              <button type="button" className="btn" onClick={() => videoFirstInputRef.current?.click()}>{t("Choose first frame")}</button>
              {videoGenFirstFrame && <><img className="gen-ref-thumb" src={videoGenFirstFrame.dataUrl} alt="" /><span className="chip">{videoGenFirstFrame.name}</span><button type="button" className="btn ghost" onClick={() => setVideoGenFirstFrame(null)}>{t("Clear")}</button></>}
            </div></div>
            <div className="setting-row"><label>{t("Last frame")}</label><div className="controls">
              <input ref={videoLastInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={t("Last frame")} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void handleVideoFrameFile("last", file); }} />
              <button type="button" className="btn" onClick={() => videoLastInputRef.current?.click()}>{t("Choose last frame")}</button>
              {videoGenLastFrame && <><img className="gen-ref-thumb" src={videoGenLastFrame.dataUrl} alt="" /><span className="chip">{videoGenLastFrame.name}</span><button type="button" className="btn ghost" onClick={() => setVideoGenLastFrame(null)}>{t("Clear")}</button></>}
            </div></div>
            <div className="setting-row"><label>{t("Prompt")}</label><div className="controls"><input value={videoGenPrompt} onChange={(event) => setVideoGenPrompt(event.target.value)} placeholder={t("Video prompt")} aria-label={t("Video prompt")} onKeyDown={(event) => { if (event.key === "Enter") void generateVideoNow(); }} /><button type="button" className="btn primary" onClick={() => void generateVideoNow()} disabled={videoGenBusy || !videoGenPrompt.trim()}>{videoGenBusy ? t("Generating...") : t("Generate video")}</button></div></div>
            {videoGenNotice && <p className="panel-note" role="status">{videoGenNotice}</p>}
            {videoGenUrl && <div className="gen-video"><video src={videoGenUrl} controls /></div>}
          </div>
        </>}
        {settingsSection === "Sub2API" && <div className="card">{head("Sub2API", "Sub2API")}
          <div className="setting-row"><label>{t("Gateway URL")}</label><div className="controls"><input value={sub2apiBase} onChange={(event) => setSub2apiBase(event.target.value)} onBlur={(event) => { if (event.target.value.trim() !== (sub2apiState?.baseUrl || "")) void saveSub2apiBase(event.target.value); }} placeholder="https://sub.svpai.net" aria-label={t("Gateway URL")} /></div></div>
          <div className="setting-row"><label>{t("Email")}</label><div className="controls"><input value={sub2apiEmail} onChange={(event) => setSub2apiEmail(event.target.value)} placeholder={t("Email")} aria-label={t("Email")} autoComplete="off" /></div></div>
          <div className="setting-row"><label>{t("Password")}</label><div className="controls"><input type="password" value={sub2apiPassword} onChange={(event) => setSub2apiPassword(event.target.value)} placeholder={t("Password")} aria-label={t("Password")} autoComplete="off" onKeyDown={(event) => { if (event.key === "Enter") void loginSub2api(); }} /><button type="button" className="btn primary" onClick={() => void loginSub2api()} disabled={sub2apiBusy}>{t("Sign in")}</button></div></div>
          <div className="setting-row"><label>{t("Status")}</label><div className="controls sub2api-status">
            <span className={"status-pill " + (sub2apiState?.loggedIn ? "success" : "neutral")}><span className="status-dot" />{sub2apiState?.loggedIn ? (sub2apiState.email || t("Signed in")) : t("Not signed in")}</span>
            {sub2apiState?.hasApiKey && <span className="chip">{t("API key")}: {sub2apiState.keyMasked}</span>}
            {sub2apiState && <span className="chip">{t("Models")}: {sub2apiState.modelsCount}</span>}
            {sub2apiBalance && <span className="chip">{t("Balance")}: ¥{sub2apiBalance}</span>}
          </div></div>
          <div className="setting-row"><label>{t("Models")}</label><div className="controls sub2api-actions">
            <button type="button" className="btn" onClick={() => void syncSub2apiModels()} disabled={sub2apiBusy || !sub2apiState?.loggedIn}>{t("Sync models")}</button>
            <button type="button" className="btn" onClick={() => void rotateSub2apiKey()} disabled={sub2apiBusy || !sub2apiState?.loggedIn}>{t("Rotate key")}</button>
            <button type="button" className="btn primary" onClick={() => void applySub2api()} disabled={sub2apiBusy || !sub2apiState?.loggedIn || !sub2apiState?.hasApiKey}>{t("Apply to chat")}</button>
            <button type="button" className="btn ghost" onClick={() => void refreshSub2apiBalance()} disabled={sub2apiBusy || !sub2apiState?.loggedIn}>{t("Refresh balance")}</button>
            <button type="button" className="btn ghost" onClick={() => void logoutSub2api()} disabled={sub2apiBusy || !sub2apiState?.loggedIn}>{t("Logout")}</button>
          </div></div>
          {sub2apiModels.length > 0 && <div className="sub2api-models">{sub2apiModels.slice(0, 12).map((item) => <span className="chip" key={item.id}>{item.id}{item.builtin ? " · " + t("Builtin") : ""}</span>)}{sub2apiModels.length > 12 && <span className="chip">+{sub2apiModels.length - 12}</span>}</div>}
          <div className="setting-row"><label>{t("Redeem code")}</label><div className="controls"><input value={sub2apiCode} onChange={(event) => setSub2apiCode(event.target.value)} placeholder={t("Redeem code")} aria-label={t("Redeem code")} /><button type="button" className="btn" onClick={() => void redeemSub2api()} disabled={sub2apiBusy || !sub2apiState?.loggedIn || !sub2apiCode.trim()}>{t("Redeem")}</button></div></div>
          {sub2apiNotice && <p className="panel-note" role="status">{sub2apiNotice}</p>}
        </div>}
        {settingsSection === "Advanced" && <div className="card">{head("Advanced", "Advanced")}
          <div className="setting-row"><label>{t("Cost per 1M tokens")}</label><div className="controls"><input type="number" min={0} step={0.01} value={pricePerMillion || ""} onChange={(event) => setPricePerMillion(Number(event.target.value) || 0)} placeholder={t("Not set")} aria-label={t("Cost per 1M tokens")} /></div></div>
          <div className="setting-row"><label>{t("Hooks")}</label><div className="controls">
            <button type="button" className={"switch" + (uiSettings.hooksEnabled ? " on" : "")} aria-pressed={Boolean(uiSettings.hooksEnabled)} aria-label={t("Hooks")} onClick={() => void setSetting("hooksEnabled", !uiSettings.hooksEnabled)}><span /></button>
            <button type="button" className="btn" onClick={() => void window.hymnix.hooks.open()}>{t("Edit hooks")}</button>
          </div></div>
          <div className="setting-row"><label>{t("Memory")}</label><div className="controls">
            <button type="button" className="btn" onClick={() => void window.hymnix.memory.clear().then(() => void loadMemorySummary())}>{t("Clear memory")}</button>
          </div></div>
        </div>}

        {settingsSection === "Appearance" && <><div className="card">{head("Appearance", "Appearance")}
          <div className="setting-row"><label>{t("Appearance mode")}</label><div className="controls segmented" role="group" aria-label={t("Appearance mode")}><button className={appearanceMode === "light" ? "active" : ""} aria-pressed={appearanceMode === "light"} onClick={() => changeAppearanceMode("light")}>{t("Light")}</button><button className={appearanceMode === "dark" ? "active" : ""} aria-pressed={appearanceMode === "dark"} onClick={() => changeAppearanceMode("dark")}>{t("Dark")}</button><button className={appearanceMode === "auto" ? "active" : ""} aria-pressed={appearanceMode === "auto"} onClick={() => changeAppearanceMode("auto")}>{t("Auto")}</button></div></div>
          <div className="theme-gallery-section"><div className="gallery-heading"><strong>{t("Light themes")}</strong><small>4</small></div><div className="theme-gallery">{themeCards("light")}</div></div><div className="theme-gallery-section"><div className="gallery-heading"><strong>{t("Dark themes")}</strong><small>5</small></div><div className="theme-gallery">{themeCards("dark")}</div></div>
          <div className="setting-row"><label>{t("Density")}</label><div className="controls segmented"><button className={density === "comfortable" ? "active" : ""} onClick={() => setDensityPreference("comfortable")}>{t("Comfortable")}</button><button className={density === "compact" ? "active" : ""} onClick={() => setDensityPreference("compact")}>{t("Compact")}</button></div></div>
          <div className="setting-row"><label>{t("Text size")}</label><div className="controls scale-control"><input type="range" min="90" max="150" step="5" value={textScale} onChange={(event) => setTextScalePreference(Number(event.target.value))} aria-label={t("Text size")} /><output>{textScale}%</output></div></div>
          <div className="setting-row"><label>{t("Conversation text size")}</label><div className="controls scale-control"><input type="range" min="10" max="22" step="1" value={uiSettings.contentFontSize} onChange={(event) => void setSetting("contentFontSize", Number(event.target.value))} aria-label={t("Conversation text size")} /><output>{uiSettings.contentFontSize}px</output></div></div>
          <div className="setting-row"><label>{t("Code text size")}</label><div className="controls scale-control"><input type="range" min="10" max="16" step="1" value={uiSettings.codeFontSize} onChange={(event) => void setSetting("codeFontSize", Number(event.target.value))} aria-label={t("Code text size")} /><output>{uiSettings.codeFontSize}px</output></div></div>
          <div className="setting-row"><label>{t("Terminal text size")}</label><div className="controls scale-control"><input type="range" min="10" max="20" step="1" value={uiSettings.terminalFontSize} onChange={(event) => void setSetting("terminalFontSize", Number(event.target.value))} aria-label={t("Terminal text size")} /><output>{uiSettings.terminalFontSize}px</output></div></div>
          <div className="setting-row"><label>{t("Reduce motion")}</label><div className="controls"><button className={"switch" + (reduceMotion ? " on" : "")} aria-label={t("Reduce motion")} aria-pressed={reduceMotion} onClick={() => setMotionPreference(!reduceMotion)}><span /></button></div></div>
          {(theme.startsWith("neon") || theme.startsWith("cyan")) && <div className="setting-row"><label>{t("Soften accent")}</label><div className="controls"><button className={"switch" + (softenAccent ? " on" : "")} aria-label={t("Soften accent")} aria-pressed={softenAccent} onClick={() => setSoftenAccent((value) => !value)}><span /></button></div></div>}
        </div></>}
        {settingsSection === "Startup and runtime" && <div className="card">{head("Startup and runtime", "Startup and runtime")}{sw("betaChannel", "Join client beta", "Pre-release builds, may be unstable")}{sw("runAtStartup", "Run at system startup", "Start minimized in the tray")}{sw("startFullscreen", "Start in fullscreen", "Open the window fullscreen")}</div>}
        {settingsSection === "Models and storage" && <div className="card">{head("Models and storage", "Models and storage")}
          <div className="setting-row path-row"><label>{t("Cache storage location")}</label><div className="controls"><input readOnly value={uiSettings.cacheDir || paths?.cache || paths?.cacheDefault || ""} title={uiSettings.cacheDir || paths?.cache || ""} /><button className="btn" onClick={() => void chooseCacheDir()}>{t("Choose folder")}</button>{uiSettings.cacheDir && <button className="btn ghost" onClick={() => void setSetting("cacheDir", "")}>{t("Reset")}</button>}</div></div>
          <div className="setting-row"><label>{t("File preview")}</label><div className="controls segmented"><button className={uiSettings.previewMode === "inapp" ? "active" : ""} onClick={() => void setSetting("previewMode", "inapp")}>{t("In-app window")}</button><button className={uiSettings.previewMode === "browser" ? "active" : ""} onClick={() => void setSetting("previewMode", "browser")}>{t("Default browser")}</button></div></div>
          <div className="setting-row path-row"><label>{t("Data folder")}</label><div className="controls"><input readOnly value={paths?.appData || ""} title={paths?.appData || ""} /><button className="btn" onClick={() => { if (paths?.appData) void window.hymnix.system.reveal(paths.appData); }} disabled={!paths?.appData}>{t("Open folder")}</button></div></div>
        </div>}
        {settingsSection === "Search" && <div className="card">{head("Search", "Search")}
<div className="setting-row"><label>{t("Search engines")}</label><div className="controls"><button type="button" className="btn" onClick={() => void testEnabledSearchEngines()} disabled={searchTesting || !enabledSearchEngines().length}>{searchTesting ? t("Testing...") : t("Test enabled engines")}</button></div></div>
<div className="search-engine-list">{[...enabledSearchEngines(), ...SEARCH_ENGINE_ORDER.filter((id) => !enabledSearchEngines().includes(id))].map((id) => { const enabled = enabledSearchEngines().includes(id); const position = enabledSearchEngines().indexOf(id); const testRow = searchTests[id]; return <div className={"search-engine-row" + (enabled ? "" : " disabled")} data-engine={id} key={id}><label className="search-engine-toggle"><input type="checkbox" checked={enabled} onChange={() => void toggleSearchEngine(id)} /><span>{SEARCH_ENGINE_LABELS[id]}</span></label><div className="search-engine-meta">{enabled && testRow ? <span className={"search-engine-status" + (testRow.ok ? " ok" : "")}>{testRow.ok ? "✓ " + testRow.hits + " · " + testRow.ms + " ms" : (testRow.error || t("Search test failed"))}</span> : null}{enabled ? <button type="button" className="btn ghost icon-button" aria-label={t("Move up")} disabled={position === 0} onClick={() => void moveSearchEngine(id, -1)}>↑</button> : null}{enabled ? <button type="button" className="btn ghost icon-button" aria-label={t("Move down")} disabled={position === enabledSearchEngines().length - 1} onClick={() => void moveSearchEngine(id, 1)}>↓</button> : null}</div></div>; })}</div>
{[["exa", "Exa API key"], ["tavily", "Tavily API key"], ["firecrawl", "Firecrawl API key"], ["parallel", "Parallel API key"]].map(([id, label]) => <div className="setting-row" key={id}><label>{t(label)}</label><div className="controls"><input type="password" value={(uiSettings.searchApiKeys || {})[id] || ""} onChange={(event) => setUiSettings((current) => ({ ...current, searchApiKeys: { ...(current.searchApiKeys || {}), [id]: event.target.value } }))} onBlur={(event) => void setSetting("searchApiKeys", { ...(uiSettings.searchApiKeys || {}), [id]: event.target.value.trim() })} placeholder={t(label)} aria-label={t(label)} autoComplete="off" /></div></div>)}
<div className="setting-row"><label>{t("SearXNG URL")}</label><div className="controls"><input value={uiSettings.searchSearxUrl || ""} onChange={(event) => setUiSettings((current) => ({ ...current, searchSearxUrl: event.target.value }))} onBlur={(event) => void setSetting("searchSearxUrl", event.target.value.trim())} placeholder="https://searx.example.com" aria-label={t("SearXNG URL")} /></div></div>
</div>}
{settingsSection === "Sharing and security" && <div className="card settings-link-card">{head("Sharing and security", "Sharing and security")}<button className="btn primary" onClick={() => setActive("Gateway")}>{t("Open sharing settings")}</button></div>}
        {settingsSection === "Shortcuts" && <div className="card">{head("Shortcuts", "Shortcuts")}
          <div className="setting-row"><label>{t("Send with Shift+Enter")}</label><div className="controls"><button type="button" className={"switch" + (enterSwaps ? " on" : "")} aria-pressed={enterSwaps} aria-label={t("Send with Shift+Enter")} onClick={() => setEnterSwaps((value) => !value)}><span /></button></div></div>
          {shortcutError && <p className="error" role="alert">{shortcutError}</p>}
          {shortcutGroups(shortcuts).map((group) => <div className="shortcut-edit-group" key={group.name}>
            <h4 className="shortcut-edit-heading">{t(group.name)}</h4>
            {group.items.map((command) => <div className="shortcut-edit-row" key={command.id}>
              <span className="shortcut-edit-label">{t(command.label)}</span>
              <span className="shortcut-keys">{command.fixed ? <kbd>{t("Fixed")}</kbd> : bindingKeycaps(command.binding, PLATFORM).map((cap) => <kbd key={cap}>{cap}</kbd>)}</span>
              {command.fixed
                ? <span className="chip">{t("Locked")}</span>
                : <>
                    <button type="button" className={"btn" + (recordingId === command.id ? " primary" : "")} onClick={() => { setShortcutError(""); setRecordingId(recordingId === command.id ? null : command.id); }}>{t(recordingId === command.id ? "Press keys…" : "Change")}</button>
                    {command.overridden && <button type="button" className="btn ghost" onClick={() => { setShortcutError(""); setShortcutOverrides((current) => withoutOverride(current, command.id)); }}>{t("Reset")}</button>}
                  </>}
            </div>)}
          </div>)}
          <div className="shortcut-edit-foot">
            <button type="button" className="btn ghost" onClick={() => { setShortcutOverrides({}); setShortcutError(""); setRecordingId(null); }}>{t("Reset all shortcuts")}</button>
                      </div>
        </div>}
        {settingsSection === "About" && <div className="card">{head("About", "About")}<div className="about-brand"><img src={brandIcon} alt="" /><span><strong>Hymnix Orbit</strong><small>{__APP_VERSION__} · Hymnix Studio</small></span></div><div className="setting-row"><label>{t("Updates")}<span className="hint">{updateState.title || tf("Installed version {version}", { version: __APP_VERSION__ })}</span>{updateState.detail ? <span className="hint">{updateState.detail}</span> : null}</label><div className="controls">
              <button className="btn" onClick={() => void checkUpdates()} disabled={updateState.status === "checking" || updateState.status === "downloading" || updateState.status === "installing"}>{t(updateState.status === "checking" ? "Checking..." : "Check for updates")}</button>
              {updateState.status === "available" && <button className="btn primary" onClick={() => void downloadUpdate()}>{t("Download update")}</button>}
              {updateState.status === "downloading" && <button className="btn" disabled>{tf("Downloading {percent}%…", { percent: "…" })}</button>}
              {updateState.status === "ready" && <button className="btn primary" onClick={() => void installUpdate()}>{t("Restart and install")}</button>}
              {updateState.status === "error" && <button className="btn" onClick={() => void (updateState.title.includes("check") ? checkUpdates() : updateState.title.includes("download") ? downloadUpdate() : checkUpdates())}>{t("Retry update")}</button>}
              <button className="btn ghost" onClick={() => void window.hymnix.system.openExternal("https://github.com/CarrisFlynn/hymnix-ai-server/releases")}>{t("View releases")}</button>
            </div></div><div className="setting-row"><label>{t("Help")}</label><div className="controls"><button className="btn" onClick={() => setActive("Support")}>{t("Sponsor")}</button><button className="btn ghost" onClick={() => setActive("Changelog")}>{t("Changelog")}</button></div></div></div>}
      </div></div>
    </section>;
  }
  // ---- automation ----------------------------------------------------------
  const subagentTime = (ms: number): string => new Date(ms).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit" });
  const automationStamp = (ms: number): string => new Date(ms).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const automationText = (task: import("../shared/protocol").AutomationTask): string => {
    const rule = task.rule;
    if (rule.kind === "daily") return tf("Every day at {time}", { time: rule.time });
    if (rule.kind === "weekly") return tf("Every {days} at {time}", { days: rule.weekdays.map((day) => t(WEEKDAY_KEYS[day])).join(getLang() === "zh" ? "、" : ", "), time: rule.time });
    if (rule.kind === "every") return tf("Every {minutes} minutes", { minutes: String(Math.max(1, Math.round(rule.seconds / 60))) });
    if (rule.kind === "cron") return tf("Cron {expression}", { expression: rule.expression });
    if (rule.kind === "rrule") return t("Recurring rule") + " " + (rule.rrule.split("\n").find((line) => line.startsWith("RRULE")) || "").slice(6, 40);
    return tf("Once at {time}", { time: automationStamp(rule.at) });
  };
  /** DSH prints the absolute time and a relative hint beside it; this is the hint. */
  function relativeWhen(ms: number): string {
    const diff = ms - Date.now();
    const abs = Math.abs(diff);
    const minute = 60000, hour = 3600000, day = 86400000;
    const zh = getLang() === "zh";
    if (abs < minute) return zh ? "即将" : "soon";
    const value = abs < hour ? Math.round(abs / minute) : abs < day ? Math.round(abs / hour) : Math.round(abs / day);
    const unit = abs < hour ? (zh ? "分钟" : value === 1 ? "minute" : "minutes") : abs < day ? (zh ? "小时" : value === 1 ? "hour" : "hours") : (zh ? "天" : value === 1 ? "day" : "days");
    if (zh) return diff > 0 ? `${value} ${unit}后` : `${value} ${unit}前`;
    return diff > 0 ? `in ${value} ${unit}` : `${value} ${unit} ago`;
  }
  const automationNext = (task: import("../shared/protocol").AutomationTask): string => {
    if (!task.enabled || task.nextAt == null) return t("Paused");
    return automationStamp(task.nextAt);
  };
  function openAutomationForm(task?: import("../shared/protocol").AutomationTask): void {
    setAutomationError("");
    if (!task) {
      setAutomationForm({ id: "", title: "", prompt: "", kind: "daily", time: "09:00", weekdays: [1], minutes: 60, atLocal: "", expression: "0 9 * * 1-5", rruleText: "DTSTART:20261201T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", target: "session", cwd: "", dirty: true, conflict: false, baseline: 0 });
      return;
    }
    const rule = task.rule;
    setAutomationForm({
      id: task.id, title: task.title, prompt: task.prompt,
      kind: rule.kind,
      time: rule.kind === "daily" || rule.kind === "weekly" ? rule.time : "09:00",
      weekdays: rule.kind === "weekly" ? rule.weekdays : [1],
      minutes: rule.kind === "every" ? Math.max(1, Math.round(rule.seconds / 60)) : 60,
      atLocal: rule.kind === "at" ? new Date(rule.at - new Date(rule.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "",
      expression: rule.kind === "cron" ? rule.expression : "0 9 * * 1-5",
      rruleText: rule.kind === "rrule" ? rule.rrule : "DTSTART:20261201T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
      target: task.target?.kind || "session",
      cwd: task.cwd || "",
      dirty: false, conflict: false, baseline: task.updatedAt,
    });
  }
  function askAgentForTask(): void {
    setActive("Chat");
    startFreshSession();
    setDraft(t("Create a scheduled task: "));
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }
  function openTaskEditor(task: import("../shared/protocol").AutomationTask): void {
    openAutomationForm(task);
    setAutomationTab("rules");
  }
  function closeAutomationEditor(): void {
    // A draft survives navigation on purpose, but closing the editor drops it.
    setAutomationForm(null);
    setAutomationError("");
  }
  async function clearEndedTasks(): Promise<void> {
    const ended = automationTasks.filter((task) => !task.enabled && task.rule.kind === "at" && (task.nextAt == null || task.nextAt < Date.now()));
    for (const task of ended) await window.hymnix.automation.remove(task.id).catch(() => undefined);
    const list = await window.hymnix.automation.list();
    setAutomationTasks(list.tasks || []);
  }
  async function discardConflict(): Promise<void> {
    const form = automationForm;
    if (!form || !form.id) { closeAutomationEditor(); return; }
    const latest = automationTasks.find((task) => task.id === form.id);
    if (!latest) { closeAutomationEditor(); return; }
    openAutomationForm(latest);
  }
  async function reviewConflict(): Promise<void> {
    // Reapply the draft's fields onto the newest record, without writing.
    const form = automationForm;
    if (!form || !form.id) return;
    const latest = automationTasks.find((task) => task.id === form.id);
    if (!latest) return;
    setAutomationForm({ ...form, baseline: latest.updatedAt, conflict: false, dirty: true });
    setAutomationError("");
  }

  async function saveAutomation(): Promise<void> {
    if (!automationForm) return;
    const form = automationForm;
    let rule: import("../shared/protocol").ScheduleRule;
    if (form.kind === "rrule") rule = { kind: "rrule", rrule: (form.rruleText || "").trim() };
    else if (form.kind === "cron") rule = { kind: "cron", expression: (form.expression || "0 9 * * 1-5").trim() };
    else if (form.kind === "daily") rule = { kind: "daily", time: form.time || "09:00" };
    else if (form.kind === "weekly") rule = { kind: "weekly", time: form.time || "09:00", weekdays: form.weekdays.length ? form.weekdays : [1] };
    else if (form.kind === "every") rule = { kind: "every", seconds: Math.max(60, Math.round(form.minutes * 60)) };
    else {
      const at = form.atLocal ? new Date(form.atLocal).getTime() : NaN;
      if (!Number.isFinite(at)) { setAutomationError(t("Pick a date and a time")); return; }
      rule = { kind: "at", at };
    }
    setAutomationError("");
    try {
      const result = form.id
        ? await window.hymnix.automation.update(form.id, { title: form.title, prompt: form.prompt, rule, target: { kind: form.target }, cwd: form.cwd.trim(), expectedUpdatedAt: form.baseline })
        : await window.hymnix.automation.create({ title: form.title, prompt: form.prompt, rule, target: { kind: form.target }, cwd: form.cwd.trim() });
      if (!result.ok) {
        // A newer revision wins; keep the draft and let the user review or discard it.
        if (result.error === "conflict") { setAutomationForm({ ...form, conflict: true }); setAutomationError(t("This task changed while you were editing.")); return; }
        setAutomationError(t(automationErrorText(result.error)));
        return;
      }
      const list = await window.hymnix.automation.list();
      setAutomationTasks(list.tasks || []);
      setAutomationForm(null);
    } catch (reason) { setAutomationError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function toggleAutomation(task: import("../shared/protocol").AutomationTask): Promise<void> {
    await window.hymnix.automation.update(task.id, { enabled: !task.enabled }).catch(() => undefined);
    const list = await window.hymnix.automation.list().catch(() => null);
    if (list) setAutomationTasks(list.tasks || []);
  }
  async function runAutomationNow(task: import("../shared/protocol").AutomationTask): Promise<void> {
    const result = await window.hymnix.automation.runNow(task.id).catch(() => ({ ok: false }));
    if (!result.ok) setToast({ message: t("No window is listening right now.") });
  }
  async function removeAutomation(task: import("../shared/protocol").AutomationTask): Promise<void> {
    await window.hymnix.automation.remove(task.id).catch(() => undefined);
    const list = await window.hymnix.automation.list().catch(() => null);
    if (list) setAutomationTasks(list.tasks || []);
  }

  function renderJobs() {
    const live = selectedJob;
    const output = (live?.output || "").slice(-20000);
    return <section className="view-page jobs-page">
      <div className="page-head"><div><label>{t("DEVELOPER")}</label><h2>{t("Background jobs")}</h2></div>
        <div className="page-actions"><button type="button" className="btn ghost" onClick={() => void clearJobs()}>{t("Clear finished")}</button></div>
      </div>
      <form className="card job-launcher" onSubmit={(event) => { event.preventDefault(); void startJob(); }}>
        <input value={jobCommand} onChange={(event) => setJobCommand(event.target.value)} placeholder={t("Run a command in the workspace…")} aria-label={t("Command")} spellCheck={false} />
        <button type="submit" className="btn primary" disabled={jobBusy || !jobCommand.trim()}>{t("Run")}</button>
              </form>
      <div className="segmented job-filter" role="group" aria-label={t("Show jobs")}>
        {(["all", "running", "finished"] as const).map((value) => <button key={value} type="button" className={jobFilter === value ? "active" : ""} aria-pressed={jobFilter === value} onClick={() => setJobFilter(value)}>{t(value === "all" ? "All" : value === "running" ? "Running" : "Finished")}{value === "running" && runningJobs ? " · " + runningJobs : ""}</button>)}
      </div>
      {visibleJobs.length === 0 ? <div className="card jobs-empty"><p className="panel-note">{t("No jobs running.")}</p></div> : <div className="jobs-layout">
        <div className="card job-list">
          <div className="job-list-head"><h3 className="card-title">{t("Jobs")}</h3><span className="chip">{visibleJobs.length}</span></div>
          {visibleJobs.length === 0
            ? <p className="panel-note">{t("No jobs running.")}</p>
            : <ul className="job-rows">{visibleJobs.map((job) => <li key={job.id} className={"job-row" + (job.id === live?.id ? " selected" : "")} data-status={job.status}>
                <button type="button" className="job-row-main" onClick={() => setJobSelected(job.id)} aria-pressed={job.id === live?.id}>
                  <span className="job-dot" data-status={job.status} aria-hidden="true" />
                  <span className="job-text"><strong>{job.title}</strong><small>{t(job.kind === "shell" ? "Shell" : job.kind === "model" ? "Model" : job.kind === "gateway" ? "Gateway" : "Plugin")} · {t(jobStatusLabel(job.status))}</small></span>
                  <span className="job-time mono">{formatElapsed(jobElapsed(job, nowTick))}</span>
                </button>
                {job.status === "running" && <button type="button" className="btn ghost job-stop" onClick={() => void stopJob(job.id)}>{t("Stop")}</button>}
                {job.status !== "running" && job.exitCode != null && <span className="job-exit mono">exit {job.exitCode}</span>}
              </li>)}</ul>}
        </div>
        <div className="card job-detail">
          {live ? <>
            <div className="job-detail-head">
              <div><h3 className="card-title">{live.title}</h3><small className="mono">{live.command || t("No command")}</small></div>
              <div className="job-detail-meta">
                <span className={"status-pill " + (live.status === "running" ? "warning" : live.status === "failed" ? "danger" : "success")}><span className="status-dot" />{t(jobStatusLabel(live.status))}</span>
                <span className="mono">{formatElapsed(jobElapsed(live, nowTick))}</span>
                {live.status === "running" && <button type="button" className="btn danger" onClick={() => void stopJob(live.id)}>{t("Cancel")}</button>}
              </div>
            </div>
            <pre className="job-output" aria-live="off" data-no-translate>{output || t("Waiting for output…")}</pre>
          </> : <div className="job-detail-empty"><strong>{t("Nothing selected.")}</strong><span>{t("Pick a job on the left to read its output.")}</span></div>}
        </div>
      </div>}
    </section>;
  }
  // ---- agents and code pages ------------------------------------------------
  /**
 * The empty state DSH ships: a document and a clock, drawn inline so it inherits the
 * theme colours instead of shipping a bitmap per theme.
 */
function PlusGlyph() {
  return <svg className="automation-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;
}
function ChevronGlyph() {
  return <svg className="automation-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6.5 8 10.5l4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function SearchGlyph() {
  return <svg className="automation-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M10.2 10.2 13.5 13.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>;
}
function ClearGlyph() {
  return <svg className="automation-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>;
}
function ClockGlyph() {
  return <svg className="automation-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M8 4.6V8l2.6 1.6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>;
}

function AutomationGlyph() {
  // The illustration DSH ships: a document with a clock, drawn inline so it takes the
  // theme's colours instead of a bitmap per theme.
  return <svg className="automation-glyph" viewBox="0 0 110 92" role="presentation" aria-hidden="true">
    <rect x="14" y="10" width="52" height="66" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
    <line x1="24" y1="26" x2="56" y2="26" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="36" x2="50" y2="36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="46" x2="56" y2="46" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="24" y1="56" x2="44" y2="56" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="72" cy="58" r="20" fill="none" stroke="currentColor" strokeWidth="2" />
    <line x1="72" y1="58" x2="72" y2="46" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <line x1="72" y1="58" x2="81" y2="63" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}

function renderAutomation() {
    const form = automationForm;
    const statusOf = (task: import("../shared/protocol").AutomationTask): "active" | "paused" | "ended" => {
      if (task.enabled) return "active";
      if (task.rule.kind === "at" && (task.nextAt == null || task.nextAt < Date.now())) return "ended";
      return "paused";
    };
    const query = automationQuery.trim().toLowerCase();
    const rows = automationTasks
      .filter((task) => automationFilter === "all" || statusOf(task) === automationFilter)
      .filter((task) => !query || task.title.toLowerCase().includes(query) || task.prompt.toLowerCase().includes(query) || (task.target && "sessionId" in task.target ? String(task.target.sessionId || "").toLowerCase().includes(query) : false))
      .slice()
      .sort((left, right) => (left.nextAt ?? Number.MAX_SAFE_INTEGER) - (right.nextAt ?? Number.MAX_SAFE_INTEGER));
    const emptyTitle = query ? t("No matching tasks")
      : automationFilter === "paused" ? t("No paused automation tasks")
        : automationFilter === "ended" ? t("No ended automation tasks")
          : automationFilter === "active" ? t("No active automation tasks") : t("No tasks yet. Tasks created in your sessions appear here.");
    const endedCount = automationTasks.filter((task) => statusOf(task) === "ended").length;
    const dirty = Boolean(form && (form.id === "" ? (form.title.trim() || form.prompt.trim()) : form.dirty));
    return <section className="view-page">
      <div className="page-head">
        <div><label>{t("AUTOMATION")}</label><h2>{t("Automation tasks")}</h2></div>
        <div className="page-actions">
          <span className="automation-create-group">
            <button type="button" className="btn primary" onClick={askAgentForTask}><PlusGlyph />{t("New")}</button>
            <div className="conversation-menu-wrap" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAutomationMenuOpen(false); }}>
              <button type="button" className="btn primary automation-create-more" aria-label={t("Choose a creation method")} aria-haspopup="menu" aria-expanded={automationMenuOpen} onClick={() => setAutomationMenuOpen((open) => !open)}><ChevronGlyph /></button>
              {automationMenuOpen && <div className="conversation-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setAutomationMenuOpen(false); askAgentForTask(); }}>{t("Create in a session")}</button>
                <button type="button" role="menuitem" onClick={() => { setAutomationMenuOpen(false); openAutomationForm(); }}>{t("Create manually")}</button>
              </div>}
            </div>
          </span>
        </div>
      </div>

      <div className="history-toolbar">
        <div className="segmented" role="group" aria-label={t("Task status")}>
          {(['active', 'paused', 'ended', 'all'] as const).map((value) => <button key={value} type="button" aria-pressed={automationFilter === value} className={automationFilter === value ? "active" : ""} onClick={() => setAutomationFilter(value)}>{t(value === "all" ? "All" : value === "active" ? "Enabled" : value === "paused" ? "Paused" : "Ended")}</button>)}
        </div>
        <input type="search" aria-label={t("Search tasks")} placeholder={t("Search automation tasks")} value={automationQuery} onChange={(event) => setAutomationQuery(event.target.value)} />
      </div>

      {automationTasks.length === 0
        ? <div className="card empty-state">
            <div className="empty-orbit" aria-hidden="true"><AutomationGlyph /></div>
            <strong>{t("No tasks yet. Tasks created in your sessions appear here.")}</strong>
                        <button type="button" className="btn" onClick={() => openAutomationForm()}>{t("New automation task")}</button>
          </div>
        : rows.length === 0
          ? <div className="card empty-state"><strong>{emptyTitle}</strong>{automationQuery ? <span>{t("Try All, or clear the search.")}</span> : null}</div>
          : <div className="list">{rows.map((task) => {
              const state = statusOf(task);
              return <div className="list-row" key={task.id}>
                <span className="automation-mark" aria-hidden="true"><ClockGlyph /></span>
                <button type="button" className="conversation-open" aria-expanded={automationSelected === task.id} onClick={() => { setAutomationSelected(task.id); openTaskEditor(task); }}>
                  <strong>{task.title}</strong>
                  <small>
                    {state !== "active" ? <span className="automation-meta">{t(state === "ended" ? "Ended" : "Paused")}</span> : null}
                    <span className="automation-meta">{automationText(task)}</span>
                    {state === "active" && task.nextAt != null ? <span className="automation-meta">{t("Next scheduled time: ")}{automationStamp(task.nextAt)} <span className="automation-relative">{relativeWhen(task.nextAt)}</span></span> : null}
                  </small>
                </button>
              </div>;
            })}</div>}

      {receiptsFor && (() => {
        const task = automationTasks.find((item) => item.id === receiptsFor);
        if (!task) return null;
        const runs = task.runs.slice().reverse();
        return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setReceiptsFor(null); }}>
          <section className="confirm-dialog automation-dialog" role="dialog" aria-modal="true" aria-labelledby="receipts-title">
            <h3 id="receipts-title">{tf("Deliveries for {title}", { title: task.title })}</h3>
                        <div className="automation-receipts">
              {runs.length === 0 ? <p className="empty-inline">{t("No delivery yet.")}</p> : runs.map((run, index) => <div className="automation-receipt" key={index}>
                <span className={"status-pill " + (run.status === "sent" ? "success" : run.status === "blocked" ? "neutral" : "danger")}>{t(automationRunLabel(run.status))}</span>
                <span className="automation-receipt-time">{automationStamp(run.at)}</span>
                <span className="automation-receipt-detail">{run.detail || "—"}</span>
              </div>)}
            </div>
            <div className="dialog-actions"><button type="button" className="btn" onClick={() => setReceiptsFor(null)}>{t("Close")}</button></div>
          </section>
        </div>;
      })()}

      {form && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAutomationEditor(); }}>
        <section className="confirm-dialog automation-dialog automation-editor" role="dialog" aria-modal="true" aria-labelledby="automation-form-title">
          <h3 id="automation-form-title">{t(form.id ? "Task details" : "New automation task")}</h3>
          {form.conflict && <div className="automation-conflict" role="alert">
            <strong>{t("This task changed elsewhere. Review the latest values with your edits, or discard your changes.")}</strong>
            <div className="automation-conflict-actions">
              <button type="button" className="btn" onClick={() => void reviewConflict()}>{t("Review with my edits")}</button>
              <button type="button" className="btn ghost" onClick={() => void discardConflict()}>{t("Discard")}</button>
            </div>
          </div>}
          <div className="segmented" role="tablist" aria-label={t("Task detail views")}>{(['rules', 'records'] as const).map((tab) => <button key={tab} type="button" role="tab" aria-selected={automationTab === tab} className={automationTab === tab ? "active" : ""} onClick={() => setAutomationTab(tab)}>{t(tab === "rules" ? "Rules" : "Records")}</button>)}</div>
          {automationTab === "rules" ? <>
            <label className="automation-field"><span>{t("Name")}</span><input value={form.title} onChange={(event) => setAutomationForm({ ...form, title: event.target.value, dirty: true })} /></label>
            <label className="automation-field"><span>{t("Instruction")}</span><textarea value={form.prompt} onChange={(event) => setAutomationForm({ ...form, prompt: event.target.value, dirty: true })} rows={4} /></label>
            <div className="automation-field"><span>{t("Repeat")}</span>
              <div className="segmented">{(['daily', 'weekly', 'every', 'at', 'cron', 'rrule'] as const).map((kind) => <button key={kind} type="button" className={form.kind === kind ? "active" : ""} aria-pressed={form.kind === kind} onClick={() => setAutomationForm({ ...form, kind, dirty: true })}>{t(kind === "daily" ? "Daily" : kind === "weekly" ? "Weekly" : kind === "every" ? "Interval" : kind === "at" ? "Once" : kind === "cron" ? "Cron" : "Custom")}</button>)}</div>
            </div>
            {(form.kind === "daily" || form.kind === "weekly") && <label className="automation-field"><span>{t("Time")}</span><input type="time" value={form.time} onChange={(event) => setAutomationForm({ ...form, time: event.target.value, dirty: true })} /></label>}
            {form.kind === "weekly" && <div className="automation-field"><span>{t("Days")}</span><div className="automation-days">{WEEKDAY_KEYS.map((key, index) => <button key={key} type="button" className={form.weekdays.includes(index) ? "active" : ""} aria-pressed={form.weekdays.includes(index)} onClick={() => setAutomationForm({ ...form, weekdays: form.weekdays.includes(index) ? form.weekdays.filter((day) => day !== index) : form.weekdays.concat([index]), dirty: true })}>{t(key)}</button>)}</div></div>}
            {form.kind === "every" && <label className="automation-field"><span>{t("Every (minutes)")}</span><input type="number" min={1} value={form.minutes} onChange={(event) => setAutomationForm({ ...form, minutes: Math.max(1, Number(event.target.value) || 1), dirty: true })} /></label>}
            {form.kind === "at" && <label className="automation-field"><span>{t("When")}</span><input type="datetime-local" value={form.atLocal} onChange={(event) => setAutomationForm({ ...form, atLocal: event.target.value, dirty: true })} /></label>}
            {form.kind === "rrule" && <label className="automation-field"><span>{t("Custom")}</span><textarea value={form.rruleText} onChange={(event) => setAutomationForm({ ...form, rruleText: event.target.value, dirty: true })} rows={3} spellCheck={false} /></label>}
            {form.kind === "cron" && <label className="automation-field"><span>{t("Cron expression")}</span><input value={form.expression} onChange={(event) => setAutomationForm({ ...form, expression: event.target.value, dirty: true })} placeholder="0 9 * * 1-5" spellCheck={false} /></label>}
            <div className="automation-field"><span>{t("Run in")}</span>
              <div className="segmented">{(['session', 'new_once', 'new'] as const).map((kind) => <button key={kind} type="button" className={form.target === kind ? "active" : ""} aria-pressed={form.target === kind} onClick={() => setAutomationForm({ ...form, target: kind, dirty: true })}>{t(kind === "session" ? "Current linked session" : kind === "new_once" ? "Create a session and reuse it" : "New session for every run")}</button>)}</div>
            </div>
            <label className="automation-field"><span>{t("Linked workspace")}</span>
              <select value={form.cwd === (filesRoot || "") ? "@default" : form.cwd === "" ? "@ungrouped" : form.cwd} onChange={(event) => {
                const value = event.target.value;
                setAutomationForm({ ...form, cwd: value === "@default" ? (filesRoot || "") : value === "@ungrouped" ? "" : value, dirty: true });
              }}>
                <option value="@default">{t("Default workspace")}{filesRoot ? " — " + filesRoot : ""}</option>
                <option value="@ungrouped">{t("Ungrouped")}</option>
              </select>
            </label>
          </> : <div className="automation-records">
            {(() => {
              const task = form.id ? automationTasks.find((item) => item.id === form.id) : undefined;
              const runs = task ? task.runs.slice().reverse() : [];
              if (!runs.length) return <p className="empty-inline">{t("No delivery yet.")}</p>;
              return runs.map((run, index) => <div className="automation-receipt" key={index}>
                <span className={"status-pill " + (run.status === "sent" ? "success" : run.status === "blocked" ? "neutral" : "danger")}>{t(automationRunLabel(run.status))}</span>
                <span className="automation-receipt-time">{automationStamp(run.at)}</span>
                <span className="automation-receipt-detail">{run.detail || "—"}</span>
              </div>);
            })()}
          </div>}
          {automationError && <p className="error" role="alert">{automationError}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={() => closeAutomationEditor()}>{t("Close")}</button>
            {form.id && (() => {
              const current = automationTasks.find((task) => task.id === form.id);
              if (!current) return null;
              return <>
                <button type="button" className="btn" onClick={() => void runAutomationNow(current)}>{t("Run now")}</button>
                <button type="button" className="btn" onClick={() => void toggleAutomation(current)}>{t(current.enabled ? "Pause task" : "Resume task")}</button>
              </>;
            })()}
            {form.id && <button type="button" className="btn danger" onClick={() => { const id = form.id; setAutomationForm(null); void window.hymnix.automation.remove(id).then(() => window.hymnix.automation.list()).then((list) => setAutomationTasks(list.tasks || [])); }}>{t("Delete")}</button>}
            <button type="button" className="btn primary" disabled={!dirty || !form.title.trim() || !form.prompt.trim()} onClick={() => void saveAutomation()}>{t("Save")}</button>
          </div>
        </section>
      </div>}
    </section>;
  }

    sendRef.current = send;

  function renderContextOverview() {
    const nowMs = Date.now();
    const today = new Date(nowMs);
    const dateKey = (date: Date) => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    const dayAt = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const dayFormat = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { weekday: "short" });
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = dayAt(index - 6);
      return { key: dateKey(date), label: dayFormat.format(date), tokens: 0, sessions: 0 };
    });
    const dayMap = new Map(days.map((day) => [day.key, day]));
    const heatDays = Array.from({ length: 28 }, (_, index) => {
      const date = dayAt(index - 27);
      return { key: dateKey(date), tokens: 0 };
    });
    const heatMap = new Map(heatDays.map((day) => [day.key, day]));
    const records = [...savedSessions].map((session) => {
      const stamp = Date.parse(session.updatedAt || session.createdAt || "") || 0;
      const usage = sessionUsage(session.messages);
      const key = stamp ? dateKey(new Date(stamp)) : "";
      const day = dayMap.get(key);
      if (day) { day.tokens += usage.tokens; day.sessions += 1; }
      const heat = heatMap.get(key);
      if (heat) heat.tokens += usage.tokens;
      return { session, stamp, usage };
    }).sort((left, right) => right.stamp - left.stamp);
    const tokens7 = days.reduce((sum, day) => sum + day.tokens, 0);
    const sessions7 = days.reduce((sum, day) => sum + day.sessions, 0);
    const allUsage = usageTotals(savedSessions);
    const cost7 = pricePerMillion > 0 ? costOf(tokens7, pricePerMillion) : null;
    const maxDay = Math.max(1, ...days.map((day) => day.tokens));
    const maxHeat = Math.max(1, ...heatDays.map((day) => day.tokens));
    const promptShare = allUsage.tokens > 0 ? Math.round((allUsage.prompts / allUsage.tokens) * 100) : 0;
    const cutoff = contextFilter === "7d" ? 7 * 86_400_000 : contextFilter === "30d" ? 30 * 86_400_000 : Infinity;
    const needle = contextQuery.trim().toLowerCase();
    const filtered = records.filter(({ session, stamp }) => {
      if (cutoff !== Infinity) {
        if (!stamp || nowMs - stamp > cutoff) return false;
      }
      if (!needle) return true;
      return (session.name || "").toLowerCase().includes(needle) || (session.model || "").toLowerCase().includes(needle);
    });
    const tokenText = (value: number) => "~" + formatTokenCount(value) + " " + t("tokens");
    return <section className="view-page context-page">
      <div className="page-head"><div><h2>{t("Context")}</h2></div></div>
      <div className="metric-grid">
        <div className="metric-card"><span>{t("7-day tokens")}</span><strong>~{formatTokenCount(tokens7)}</strong></div>
        <div className="metric-card"><span>{t("7-day conversations")}</span><strong>{sessions7}</strong></div>
        <div className="metric-card"><span>{t("7-day cost")}</span><strong>{cost7 == null ? "—" : formatCost(cost7)}</strong></div>
        <div className="metric-card"><span>{t("All conversations")}</span><strong>{savedSessions.length}</strong></div>
      </div>
      <div className="context-overview-grid">
        <div className="card context-chart-card">
          <h3 className="card-title">{t("Last 7 days")}</h3>
          <div className="context-chart" role="img" aria-label={t("Last 7 days")}>
            {days.map((day) => <div className="context-chart-col" key={day.key} title={day.key + " · " + tokenText(day.tokens)}>
              <span className="context-chart-value">{day.tokens ? "~" + formatTokenCount(day.tokens) : "—"}</span>
              <div className="context-chart-track"><i style={{ height: Math.max(day.tokens ? 6 : 0, Math.round((day.tokens / maxDay) * 100)) + "%" }} /></div>
              <span className="context-chart-day">{day.label}</span>
            </div>)}
          </div>
        </div>
        <div className="card context-mix-card">
          <h3 className="card-title">{t("Conversation mix")}</h3>
          <div className="context-mix-body">
            <div className="context-donut" role="img" aria-label={t("Conversation mix")} style={{ background: "conic-gradient(var(--accent-fill) 0 " + promptShare + "%, color-mix(in srgb, var(--text) 28%, transparent) " + promptShare + "% 100%)" }}>
              <span>~{formatTokenCount(allUsage.tokens)}</span>
            </div>
            <div className="context-mix-legend">
              <div className="context-mix-row"><span><i className="context-dot system" />{t("Prompt tokens")}</span><strong>~{formatTokenCount(allUsage.prompts)}</strong></div>
              <div className="context-mix-row"><span><i className="context-dot conversation" />{t("Reply tokens")}</span><strong>~{formatTokenCount(allUsage.replies)}</strong></div>
            </div>
          </div>
        </div>
      </div>
      <div className="card context-heatmap-card">
        <h3 className="card-title">{t("Activity")}</h3>
        <div className="context-heatmap" role="img" aria-label={t("Activity in the last 28 days")}>
          {heatDays.map((day) => {
            const level = day.tokens === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((day.tokens / maxHeat) * 4)));
            return <i key={day.key} data-level={level} title={day.key + " · " + tokenText(day.tokens)} />;
          })}
        </div>
      </div>
      <div className="context-sessions-head">
        <h3 className="card-title">{t("Conversations")}</h3>
        <div className="context-filters">
          <input type="search" value={contextQuery} onChange={(event) => setContextQuery(event.target.value)} placeholder={t("Search conversations...")} aria-label={t("Search conversations")} />
          <div className="segmented" role="group" aria-label={t("Conversations")}>
            {(["all", "7d", "30d"] as const).map((value) => <button key={value} type="button" className={contextFilter === value ? "active" : ""} aria-pressed={contextFilter === value} onClick={() => setContextFilter(value)}>{t(value === "all" ? "All" : value === "7d" ? "7 days" : "30 days")}</button>)}
          </div>
        </div>
      </div>
      {filtered.length ? <div className="context-sessions">{filtered.slice(0, 60).map(({ session, stamp, usage }) => <button type="button" className="context-session card" key={session.id} onClick={() => { openSession(session.id); setChatTab("context"); }}>
        <strong>{session.name || t("New chat")}</strong>
        <small>{stamp ? new Date(stamp).toLocaleString(lang === "zh" ? "zh-CN" : "en-US") : "—"}{session.model ? " · " + session.model : ""}</small>
        <span className="context-session-stats"><span>~{formatTokenCount(usage.tokens)} {t("tokens")}</span>{pricePerMillion > 0 ? <span>{formatCost(costOf(usage.tokens, pricePerMillion))}</span> : null}</span>
      </button>)}</div> : <p className="panel-note">{t("No matching conversations.")}</p>}
    </section>;
  }

  function renderView() {
    if (active === "Chat") return renderChat();
    if (active === "Models") return renderModels();
    if (active === "Context") return renderContextOverview();
    if (active === "Plugins") return renderPlugins();
    if (active === "Terminal") return renderTerminal();
    if (active === "Jobs") return renderJobs();
    if (active === "Automation") return renderAutomation();
    if (active === "History") return renderHistory();
    if (active === "Gateway") return renderGateway();
    if (active === "Monitor") return renderMonitor();
    if (active === "Changelog") return renderChangelog();
    if (active === "Support") return renderSupport();
    if (active === "Settings") return renderSettings();
    // Removed pages (Files, Tools, Approvals, Logs, Support) fall back to chat
    // instead of showing a dead "capability" screen.
    return renderChat();
  }

  // A dot on Settings is the smallest honest notice that something waits to install.
  const updateReady = updateState.status === "available" || updateState.status === "downloading" || updateState.status === "ready";
  const terminalView = active === "Terminal";
  const chatView = active === "Chat";
  const activeProvider = providers.find((item) => item.id === activeProviderId);
  const effortIndex = Math.max(0, EFFORT_LEVELS.findIndex((level) => level.key === effort));
  const effortLevel = EFFORT_LEVELS[effortIndex];
  const sourceLabel = source === "cloud"
    ? (activeProvider?.label || t("Cloud API"))
    : mode === "remote" ? (guestName || t("Remote host")) : t("Local model");
  const modelTitle = (source === "cloud" ? cloudModel : model) || t("No model");
  const workspaceName = filesRoot ? filesRoot.split(/[\\/]/).filter(Boolean).pop() || t("Workspace") : t(workspace);
  const titleLabel = chatView ? sessionName : t(active === "Gateway" ? "Sharing" : active);
  // Ctrl+K also jumps between conversations: the same ranked search the History page
  // uses (every term, titles first, the matched sentence) limited to a short list.
  const paletteConversationHits = paletteOpen && paletteQuery.trim()
    ? rankSessions(savedSessions.map((item) => ({ id: item.id, name: item.name, updatedAt: item.updatedAt, messages: item.messages })), paletteQuery, 6)
    : [];
  // One ordered list for both pointer and keyboard: conversation hits first, then the
  // pages and fixed actions that match what was typed. Arrow keys move the highlight;
  // Enter or a click opens the highlighted entry.
  const paletteNeedle = paletteQuery.trim().toLowerCase();
  const paletteActions: Array<{ key: string; label: string; detail: string; danger?: boolean; run: () => void }> = [
    { key: "action-new", label: t("New chat"), detail: "Ctrl+N", run: () => createSession() },
    { key: "action-approvals", label: t("Approval inbox"), detail: approvals.length ? String(approvals.length) : "", run: () => { setApprovalsOpen(true); setApprovalsTab("pending"); void refreshApprovals(); } },
    { key: "action-shortcuts", label: t("Keyboard shortcuts"), detail: "Ctrl+/", run: () => setShortcutsOpen(true) },
    { key: "action-plan", label: t("Plan"), detail: planStatsNow.total ? planStatsNow.done + "/" + planStatsNow.total : "", run: () => { setActive("Chat"); setChatTab("plan"); } },
    { key: "action-gateway-refresh", label: t("Refresh gateway"), detail: t("Gateway"), run: () => { void loadHealth(); } },
    { key: "action-gateway-restart", label: t("Restart gateway"), detail: t("Gateway"), run: () => { void window.hymnix.restartGateway().then(() => loadHealth(true)).catch(() => loadHealth(true)); } },
    { key: "action-delete", label: t("Delete conversation"), detail: t("Removes the conversation"), danger: true, run: () => deleteSession(currentSessionId) },
    { key: "action-export-md", label: t("Export as Markdown"), detail: t("Exported"), run: () => { void exportChat(); } },
    { key: "action-export-html", label: t("Export as HTML"), detail: t("Exported"), run: () => { void exportChatHtml(); } },
    { key: "action-export-json", label: t("Export as JSON"), detail: t("Exported"), run: () => { void exportChatJson(); } },
    { key: "action-copy-md", label: t("Copy conversation as Markdown"), detail: t("Copied"), run: () => { void copyChat(); } },
    { key: "action-copy-last", label: t("Copy last reply"), detail: t("Copied"), run: () => { void copyLastReply(); } },
  ];
  const paletteEntries: Array<{ key: string; label: string; detail: string; conversation?: boolean; danger?: boolean; run: () => void }> = [
    ...paletteConversationHits.map((hit) => ({ key: "hit-" + hit.id, label: savedSessions.find((item) => item.id === hit.id)?.name || hit.id, detail: hit.snippet, conversation: true, run: () => openSession(hit.id) })),
    ...rankSearch(paletteNeedle, ["Chat", "Models", "Context", "Terminal", "Automation", "Jobs", "Gateway", "Plugins", "Monitor", "Changelog", "Support", "Settings"]
      .map((page) => ({ page, label: page === "Gateway" ? t("Sharing") : t(page), detail: page })))
      .map(({ item: { page, label } }) => ({ key: "page-" + page, label, detail: t("Page"), run: () => setActive(page) })),
    ...rankSearch(paletteNeedle, ["General", "Appearance", "Startup and runtime", "Models and storage", "Image and video", "Search", "Sub2API", "Advanced", "Sharing and security", "Shortcuts", "About"]
      .map((section) => ({ section, label: t("Settings") + " · " + t(section), detail: section })))
      .map(({ item: { section, label } }) => ({ key: "settings-" + section, label, detail: t("Settings"), run: () => { setActive("Settings"); setSettingsSection(section); } })),
    ...rankSearch(paletteNeedle, paletteActions).map(({ item }) => item),
  ];
  const paletteSelection = paletteEntries.length ? Math.min(Math.max(0, paletteCursor), paletteEntries.length - 1) : -1;
  function runPaletteEntry(index: number): void {
    const entry = paletteEntries[index];
    if (!entry) return;
    setPaletteOpen(false);
    entry.run();
  }
  const sessionRows = sessions
    .slice()
    .sort((left, right) => Number(!!right.pinned) - Number(!!left.pinned) || new Date(right.orderAt || right.at).getTime() - new Date(left.orderAt || left.at).getTime())
    .filter((item) => !historyQuery.trim() || item.name.toLowerCase().includes(historyQuery.trim().toLowerCase()));

  const titleMenus: Array<{ id: string; label: string; entries: Array<{ label: string; run: () => void }> }> = [
    { id: "app", label: "App", entries: [
      { label: "New chat", run: () => createSession() },
      { label: "Models", run: () => setActive("Models") },
      { label: "Terminal", run: () => setActive("Terminal") },
      { label: "Settings", run: () => setActive("Settings") },
    ] },
    { id: "edit", label: "Edit", entries: [
      { label: "Copy last reply", run: () => { void copyLastReply(); } },
      { label: "Clear conversation", run: () => clearCurrentConversation() },
    ] },
    { id: "view", label: "View", entries: [
      { label: sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar", run: () => setSidebarCollapsed((value) => !value) },
      { label: "Command palette", run: () => setPaletteOpen(true) },
      { label: "Keyboard shortcuts", run: () => setShortcutsOpen(true) },
    ] },
    { id: "help", label: "Help", entries: [
      { label: "Keyboard shortcuts", run: () => setShortcutsOpen(true) },
      { label: "Changelog", run: () => setActive("Changelog") },
      { label: "Support", run: () => setActive("Support") },
    ] },
  ];

  return <div className={"app" + (terminalView ? " terminal-mode" : "") + (chatView ? " chat-mode" : "") + (sidebarCollapsed ? " rail-collapsed" : "")} data-lang={lang} data-surface={surface}>
    {paletteOpen && <div className="palette-backdrop" onClick={() => setPaletteOpen(false)}>
      <div className="palette" role="dialog" aria-label={t("Command palette")} onClick={(event) => event.stopPropagation()}>
        <input autoFocus className="palette-input" value={paletteQuery} placeholder={t("Search pages, actions and conversations…")}
          onChange={(event) => { setPaletteQuery(event.target.value); setPaletteCursor(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); if (paletteEntries.length) setPaletteCursor((paletteSelection + 1) % paletteEntries.length); }
            else if (event.key === "ArrowUp") { event.preventDefault(); if (paletteEntries.length) setPaletteCursor((paletteSelection - 1 + paletteEntries.length) % paletteEntries.length); }
            else if (event.key === "Enter") { event.preventDefault(); runPaletteEntry(paletteSelection); }
          }} />
        <div className="palette-list">
          {paletteConversationHits.length > 0 && <div className="palette-hit-heading">{t("Matching conversations")}</div>}
          {paletteEntries.map((entry, index) => <button type="button" key={entry.key} data-palette-index={index}
            className={"palette-item" + (entry.conversation ? " palette-hit" : "") + (entry.danger ? " danger" : "") + (index === paletteSelection ? " selected" : "")}
            aria-selected={index === paletteSelection}
            onMouseEnter={() => setPaletteCursor(index)}
            onClick={() => runPaletteEntry(index)}>
            <span>{entry.label}</span><small>{entry.detail}</small>
          </button>)}
          {paletteEntries.length === 0 && <div className="palette-empty">{t("Nothing matches. Try fewer words.")}</div>}
        </div>
      </div>
    </div>}

    {approvalsOpen && <div className="drawer-backdrop" onClick={() => setApprovalsOpen(false)}>
      <aside className="approvals-drawer" role="dialog" aria-modal="true" aria-label={t("Approvals")} onClick={(event) => event.stopPropagation()}>
        <header className="drawer-head">
          <div><h2>{t("Approvals")}</h2><p>{tf("{count} waiting", { count: String(approvals.length) })}</p></div>
          <button type="button" className="btn ghost" onClick={() => setApprovalsOpen(false)} aria-label={t("Close")}>✕</button>
        </header>
        <div className="drawer-tabs" role="tablist" aria-label={t("Approval views")}>
          <button type="button" role="tab" aria-selected={approvalsTab === "pending"} className={approvalsTab === "pending" ? "active" : ""} onClick={() => setApprovalsTab("pending")}>{t("Pending")}{approvals.length ? " · " + approvals.length : ""}</button>
          <button type="button" role="tab" aria-selected={approvalsTab === "decided"} className={approvalsTab === "decided" ? "active" : ""} onClick={() => setApprovalsTab("decided")}>{t("Processed")}{approvalsArchive.length ? " · " + approvalsArchive.length : ""}</button>
        </div>
        {approvalsError && <p className="error" role="alert">{approvalsError}</p>}
        {approvalsTab === "pending" ? <>
          <div className="drawer-toolbar">
            <label className="drawer-check"><input type="checkbox" checked={approvals.length > 0 && approvalsSelected.length === approvals.length} onChange={() => setApprovalsSelected(approvalsSelected.length === approvals.length ? [] : pendingApprovals.map((row) => row.id))} />{t("Select all")}</label>
            <button type="button" className="btn ghost" onClick={() => setApprovalsRiskFirst((value) => !value)}>{t(approvalsRiskFirst ? "Risk first" : "Newest first")}</button>
            <button type="button" className="btn primary" onClick={() => void decideApprovals("approve")} disabled={approvalsBusy || !approvals.length || !approvalsSelected.length}>{t("Allow selected")}</button>
            <button type="button" className="btn danger" onClick={() => void decideApprovals("deny")} disabled={approvalsBusy || !approvals.length || !approvalsSelected.length}>{t("Deny selected")}</button>
          </div>
          {approvals.length === 0
            ? <p className="drawer-note">{t("Nothing is waiting for you.")}</p>
            : <ul className="approval-rows">
                {pendingApprovals.map((row) => <li className="approval-row" key={row.id} data-risk={row.risk}>
                  <div className="approval-row-head">
                    <input type="checkbox" checked={approvalsSelected.includes(row.id)} onChange={() => toggleApprovalSelection(row.id)} aria-label={tf("Select {tool}", { tool: row.tool })} />
                    <span className="risk-chip" data-risk={row.risk}>{t(row.risk === "danger" ? "Danger" : row.risk === "moderate" ? "Moderate" : row.risk === "safe" ? "Safe" : "Unknown")}</span>
                    <strong>{row.tool}</strong>
                    <small className="mono">{relativeTime(row.createdAt)}</small>
                  </div>
                  {row.reasons.length > 0 && <p className="approval-reasons">{row.reasons.join(" · ")}</p>}
                  <button type="button" className="link-button" onClick={() => setApprovalsExpanded(approvalsExpanded === row.id ? null : row.id)} aria-expanded={approvalsExpanded === row.id}>{t("Arguments")}</button>
                  {approvalsExpanded === row.id && <>
                    {row.argsMeta?.truncated && <p className="approval-truncated">{tf("Showing the first 512 characters of {total}", { total: String(row.argsMeta.totalChars) })}</p>}
                    <pre className="approval-args" data-no-translate>{(() => { const preview = approvalPreview(row.tool, row.argsRedacted); return preview ? previewText(preview) : JSON.stringify(row.argsRedacted || {}, null, 2); })()}</pre>
                  </>}
                  <div className="approval-row-actions">
                    <button type="button" className="btn primary" onClick={() => void decideApproval(row.id, "approve")} disabled={approvalsBusy || answering.includes(row.id)}>{t("Allow once")}</button>
                    <button type="button" className="btn danger" onClick={() => void decideApproval(row.id, "deny")} disabled={approvalsBusy || answering.includes(row.id)}>{t("Deny")}</button>
                    <button type="button" className={alwaysAllow.includes(row.tool) ? "btn ghost" : "btn ghost"} onClick={() => {
                      if (answering.includes(row.id)) return;
                      if (alwaysAllow.includes(row.tool)) { setAlwaysAllowFor(row.tool, false); return; }
                      setRiskAcknowledged(false);
                      setAlwaysAllowConfirm({ tool: row.tool, id: row.id });
                    }} disabled={answering.includes(row.id)}>{t(answering.includes(row.id) ? "Answering…" : alwaysAllow.includes(row.tool) ? "Revoke always-allow" : "Always allow")}</button>
                    <button type="button" className={sessionAllow.includes(row.tool) ? "btn primary" : "btn ghost"} onClick={() => toggleSessionAllow(row.tool, row.id)}>{t(sessionAllow.includes(row.tool) ? "Allowed this session" : "Allow this session")}</button>
                  </div>
                </li>)}
              </ul>}
        </> : (approvalsArchive.length === 0
          ? <p className="drawer-note">{t("No decisions yet.")}</p>
          : <ul className="approval-rows">
              {approvalsArchive.map((row) => <li className="approval-row" key={row.id} data-risk={row.risk}>
                <div className="approval-row-head">
                  <span className="risk-chip" data-risk={row.risk}>{t(row.risk === "danger" ? "Danger" : row.risk === "moderate" ? "Moderate" : row.risk === "safe" ? "Safe" : "Unknown")}</span>
                  <strong>{row.tool}</strong>
                  <span className={"verdict " + row.decided}>{t(row.decided === "approved" ? "Approved" : "Denied")}</span>
                  <small className="mono">{relativeTime(new Date(row.decidedAt).toISOString())}</small>
                </div>
                {row.reasons.length > 0 && <p className="approval-reasons">{row.reasons.join(" · ")}</p>}
                <pre className="approval-args" data-no-translate>{(() => { const preview = approvalPreview(row.tool, row.argsRedacted); return preview ? previewText(preview) : JSON.stringify(row.argsRedacted || {}, null, 2); })()}</pre>
              </li>)}
            </ul>)}
        <footer className="drawer-foot">{t("A request expires after 60 seconds; stale rows disappear on the next refresh.")}</footer>
      </aside>
    </div>}
    {shortcutsOpen && <div className="sheet-backdrop" onClick={() => setShortcutsOpen(false)}>
      <div className="shortcuts-sheet" role="dialog" aria-modal="true" aria-label={t("Keyboard shortcuts")} onClick={(event) => event.stopPropagation()}>
        <header className="shortcuts-sheet-head"><div><h2>{t("Keyboard shortcuts")}</h2><p>{t("Every global command, and what it is bound to now.")}</p></div><button type="button" className="btn ghost" onClick={() => setShortcutsOpen(false)} aria-label={t("Close")}>✕</button></header>
        <div className="shortcuts-sheet-body">
          {shortcutGroups(shortcuts).map((group) => <div className="shortcut-group" key={group.name}>
            <h3>{t(group.name)}</h3>
            {group.items.map((command) => <div className="shortcut-row" key={command.id}>
              <span className="shortcut-label">{t(command.label)}</span>
              <span className="shortcut-keys">{command.fixed ? <kbd>{t("Fixed")}</kbd> : bindingKeycaps(command.binding, PLATFORM).map((cap) => <kbd key={cap}>{cap}</kbd>)}</span>
            </div>)}
          </div>)}
        </div>
        <footer className="shortcuts-sheet-foot">
          <button type="button" className="btn primary" onClick={() => { setShortcutsOpen(false); setActive("Settings"); setSettingsSection("Shortcuts"); }}>{t("Change shortcuts")}</button>
          <span className="panel-note">{t("Ctrl+/ opens this sheet from anywhere.")}</span>
        </footer>
      </div>
    </div>}
    <div className="titlebar">
      <div className="tb-left">
        <button type="button" className="tb-icon panel-toggle" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={t(sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar")} title={t(sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar")}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="3" /><path d="M8 3.5v13" /></svg>
        </button>
        <nav className="tb-menu" aria-label={t("Menu")}>
          {titleMenus.map((menu) => <div key={menu.id} className="tb-menu-item" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTopMenuOpen((current) => current === menu.id ? null : current); }}>
            <button type="button" className="tb-menu-btn" aria-haspopup="menu" aria-expanded={topMenuOpen === menu.id} onClick={() => setTopMenuOpen((current) => current === menu.id ? null : menu.id)}>{t(menu.label)}</button>
            {topMenuOpen === menu.id && <div className="titlebar-menu" role="menu">
              {menu.entries.map((entry) => <button key={entry.label} type="button" role="menuitem" onClick={() => { setTopMenuOpen(null); entry.run(); }}>{t(entry.label)}</button>)}
            </div>}
          </div>)}
        </nav>
      </div>
      <div className="titlebar-drag" />
      {(approvals.length > 0 || runningJobs > 0) && <div className="tb-badges">
        {approvals.length > 0 && <button type="button" className="head-badge alert" onClick={() => { setApprovalsOpen(true); setApprovalsTab("pending"); void refreshApprovals(); }} aria-label={tf("{count} pending approvals", { count: String(approvals.length) })} title={t("Approvals")}>
          <Icon name="Pending" /><span>{approvals.length}</span>
        </button>}
        {runningJobs > 0 && <button type="button" className="head-badge live" onClick={() => setActive("Jobs")} aria-label={tf("{count} running jobs", { count: String(runningJobs) })} title={t("Background jobs")}>
          <span className="badge-dot" aria-hidden="true" /><span>{runningJobs}</span>
        </button>}
      </div>}
      <div className="tb-window">
        {previewOpen && <button type="button" className="preview-close" onClick={() => void closePreview()}>{t("Close preview")}</button>}
        <button type="button" onClick={() => void window.hymnix.window.control("minimize")} aria-label={t("Minimize")}>–</button>
        <button type="button" onClick={() => void window.hymnix.window.control("maximize")} aria-label={t("Maximize")}>▢</button>
        <button type="button" className="close" onClick={requestClose} aria-label={t("Close")}>✕</button>
      </div>
    </div>

    <aside className="side" aria-label={t("NAVIGATION")}>
      <div className="side-brand-wrap">
        <div className="side-brand">
          <img src={brandIcon} alt="" />
          <span className="side-brand-name">Hymnix</span>
          <span className="side-brand-version">{__APP_VERSION__}</span>
        </div>
      </div>
      <div className="surface-switch" role="tablist" aria-label={t("Conversation mode")}>
        {SURFACES.map((item) => {
          const locked = item.id === "ai" && remoteActive();
          return <button key={item.id} type="button" role="tab" aria-selected={surface === item.id} aria-disabled={locked}
            className={"surface-switch-btn" + (surface === item.id ? " active" : "") + (locked ? " locked" : "")} data-surface={item.id}
            title={locked ? t("Shared sessions only run Orbit") : t(item.hint)}
            onClick={() => { if (locked) { setToast({ message: t("Shared sessions only run Orbit") }); window.setTimeout(() => setToast(null), 3200); return; } chooseSurface(item.id); if (active !== "Chat") setActive("Chat"); window.setTimeout(() => composerRef.current?.focus(), 0); }}>
            <span className="surface-switch-icon" aria-hidden="true">{item.id === "orbit" ? <Icon name="Terminal" /> : <Icon name="Sparkle" />}</span>
            <span className="surface-switch-label">{t(item.id === "orbit" ? "Orbit" : "Hymnix AI")}</span>
          </button>; })}
      </div>
      <button type="button" className="side-new" onClick={createSession}>
        <Icon name="Plus" /><span className="side-new-label">{t(surface === "orbit" ? "New Orbit task" : "New chat")}</span>
      </button>

      <nav className="side-nav" aria-label={t("Navigation")}>
        {(["Models", "Context", "Terminal", "Automation", "Jobs", "Gateway", "Plugins", "Monitor", "Changelog", "Support"] as const).map((item) => <button key={item} type="button" className={active === item ? "side-row active" : "side-row"} onClick={() => setActive(item)} aria-current={active === item ? "page" : undefined} title={t(item === "Gateway" ? "Sharing" : item)}>
          <Icon name={item === "Gateway" ? "Gateway" : item} /><span className="side-row-label">{t(item === "Gateway" ? "Sharing" : item)}</span>
        </button>)}
      </nav>

      <div className="side-workspace">
        <div className="ws-head">
          <span className="ws-label">{t("Workspace")}</span>
          <button type="button" className="ws-icon" onClick={() => sessionSearchRef.current?.focus()} aria-label={t("Search conversations")} title={t("Search conversations")}><Icon name="Search" /></button>
          <button type="button" className="ws-icon" onClick={() => void chooseWorkspace()} aria-label={t("Choose a workspace to browse files.")} title={t("Choose a workspace to browse files.")}><Icon name="Projects" /></button>
        </div>
        <input ref={sessionSearchRef} className="ws-search" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setHistoryQuery(""); }} placeholder={t("Search conversations...")} aria-label={t("Search conversations")} />
        <button type="button" className="ws-item" onClick={() => void chooseWorkspace()} title={filesRoot || t("Choose a workspace to browse files.")}>
          <Icon name="Projects" /><span className="ws-name">{workspaceName}</span>
        </button>
      </div>

      <div className="side-sessions">
        {sessionRows.length === 0
          ? <div className="side-empty">{sessions.length === 0 ? t("No sessions yet") : t("No conversations match your search")}</div>
          : (() => {
            const pinnedRows = sessionRows.filter((item) => item.pinned);
            const recentRows = sessionRows.filter((item) => !item.pinned);
            const renderRow = (item: typeof sessionRows[number]) => <div className="side-session-row" key={item.id}>
              <button type="button" className={"side-session" + (item.id === currentSessionId && chatView ? " active" : "")} onClick={() => openSession(item.id)} title={(item.name || t("New chat")) + " · " + item.count + " " + t("messages")}>
                <span className="side-session-title">{item.name || t("New chat")}</span>
                <span className="side-session-time">{relativeTime(item.at)}</span>
                {item.pinned && <span className="side-session-pin" aria-hidden="true">✦</span>}
              </button>
              <button type="button" className="side-session-delete" title={t("Delete conversation")} aria-label={t("Delete conversation")} onClick={(event) => { event.stopPropagation(); deleteSession(item.id); }}>
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6.5 4V2.8h3V4M5 4l.6 9.2h4.8L11 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
              </button>
            </div>;
            return <>
              {pinnedRows.length > 0 && <><div className="side-group-label">{t("Pinned")}</div>{pinnedRows.slice(0, 10).map(renderRow)}</>}
              {recentRows.length > 0 && <>{pinnedRows.length > 0 && <div className="side-group-label">{t("Recent")}</div>}{recentRows.slice(0, 40).map(renderRow)}</>}
              {recentRows.length > 40 && <button type="button" className="side-all" onClick={() => setActive("History")}>{tf("Show the other {count}", { count: String(recentRows.length - 40) })}</button>}
            </>;
          })()}
      </div>

      <div className="side-foot">
        <div className="side-usage" title={t("Today")}>
          <span className="side-usage-head"><span>{t("Today")}</span><span>{todayUsage.messages} {t("messages")}</span></span>
          <span className="side-usage-bar" aria-hidden="true"><i style={{ width: Math.min(100, Math.max(2, todayUsage.tokens / 40)) + "%" }} /></span>
          <span className="side-usage-head"><span /> <span>~{(Math.round(todayUsage.tokens / 100) / 10).toFixed(1)}k {t("tokens")}</span></span>
        </div>
        <button type="button" className={active === "Settings" ? "side-row active" : "side-row"} onClick={() => setActive("Settings")} aria-current={active === "Settings" ? "page" : undefined} title={t("Settings")}>
          <Icon name="Settings" /><span className="side-row-label">{t("Settings")}</span>
          {updateReady && <span className="update-dot" aria-label={t("An update is ready")} />}
        </button>
        <button type="button" className="side-account" onClick={() => setActive("Settings")} title={t("Connection") + " · " + t(state)}>
          <span className="avatar">{mode === "remote" ? "R" : "L"}</span>
          <span className="side-row-label"><strong>{mode === "local" ? t("Local mode") : t("Remote host")}</strong></span>
          <span className="dot account-dot" data-state={state} aria-hidden="true" />
        </button>
      </div>
    </aside>

    <main className={terminalView ? "main terminal-main" : "main"}>
      {/* Keyed by page: switching pages remounts instead of letting React reuse the
          previous page's DOM, which is how changelog rows once leaked into other
          pages' cards. */}
      <div className="main-host" key={active}>{renderView()}</div>
      {startupNote && !terminalView && <div className="notice" role="status">{startupNote}</div>}
      {(error || connectionError) && !terminalView && <div className="error" role="alert">{error || connectionError}</div>}
    </main>

    <footer className="statusbar">
      <span className="sb-item"><span className="dot" data-state={state} aria-hidden="true" />{t(state === "ready" ? "Ready" : state === "starting" ? "Starting" : state === "error" ? "Error" : "Limited")}</span>
      <span className="sb-item sb-model" title={modelTitle + " · " + sourceLabel}>{modelTitle}</span>
      <span className="sb-item sb-source">{sourceLabel}</span>
      <span className="sb-spacer" />
        <span className="sb-item sb-effort" data-level={effortLevel.key} title={modelTitle === t("No model") ? t("No model is answering right now, so this setting has no effect yet.") : undefined}>{modelTitle === t("No model") ? t("Reasoning") + " —" : t("Reasoning") + " " + t(effortLevel.label)}</span>
    </footer>
    {policyConfirm && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPolicyConfirm(null); }}>
      <section className="confirm-dialog risk-dialog" role="dialog" aria-modal="true" aria-labelledby="policy-risk-title">
        <h3 id="policy-risk-title">{t("Turn on full access?")}</h3>
        <p className="risk-lead">{t("Full access stops asking before each tool call. The model can then change files and run commands on this machine without a prompt between steps.")}</p>
        <ul className="risk-list">
          <li>{t("Fewer stops: fewer chances to catch a wrong path or a destructive command.")}</li>
          <li>{t("Only for work you already trust; switch back the moment it is done.")}</li>
        </ul>
        <label className="risk-ack"><input type="checkbox" checked={riskAcknowledged} onChange={(event) => setRiskAcknowledged(event.target.checked)} />{t("I understand, and I want to continue")}</label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => setPolicyConfirm(null)}>{t("Cancel")}</button>
          <button type="button" className="btn danger" disabled={!riskAcknowledged} onClick={() => { const next = policyConfirm.next; setPolicyConfirm(null); void applyToolPolicy(next); }}>{t("Turn on full access")}</button>
        </div>
      </section>
    </div>}
    {alwaysAllowConfirm && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAlwaysAllowConfirm(null); }}>
      <section className="confirm-dialog risk-dialog" role="dialog" aria-modal="true" aria-labelledby="always-risk-title">
        <h3 id="always-risk-title">{t("Always allow this tool?")}</h3>
        <p className="risk-lead">{tf("Every future call to {tool} is approved automatically, whatever arguments it carries. This request is approved now as well.", { tool: alwaysAllowConfirm.tool })}</p>
        <ul className="risk-list">
          <li>{t("It keeps working after a restart until you turn it off in the approval drawer.")}</li>
          <li>{t("A narrower option is to allow it once per call, or for this session only.")}</li>
        </ul>
        <label className="risk-ack"><input type="checkbox" checked={riskAcknowledged} onChange={(event) => setRiskAcknowledged(event.target.checked)} />{t("I understand, and I want to continue")}</label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => setAlwaysAllowConfirm(null)}>{t("Cancel")}</button>
          <button type="button" className="btn danger" disabled={!riskAcknowledged} onClick={() => { const pending = alwaysAllowConfirm; setAlwaysAllowConfirm(null); if (pending) { setAlwaysAllowFor(pending.tool, true); void decideApproval(pending.id, "approve"); } }}>{t("Always allow")}</button>
        </div>
      </section>
    </div>}
    {clearAllConfirm && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setClearAllConfirm(false); }}><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="clear-history-title"><div className="dialog-icon">!</div><h2 id="clear-history-title">{tf("Delete {count} conversations?", { count: String(sessions.length) })}</h2><p>{t("All saved conversations will be removed. You can undo this for 10 seconds.")}</p><div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => setClearAllConfirm(false)}>{t("Cancel")}</button><button type="button" className="btn danger" onClick={clearAllSessions}>{tf("Delete {count} conversations", { count: String(sessions.length) })}</button></div></section></div>}
    {dropActive && <div className="drop-overlay" aria-hidden="true"><div className="drop-card"><strong>{t("Drop to attach")}</strong><span>{t("Up to 6 files, 5 MB each")}</span></div></div>}
    {webOpen && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setWebOpen(false); }}>
      <section className="confirm-dialog web-dialog" role="dialog" aria-modal="true" aria-labelledby="web-dialog-title">
        <h3 id="web-dialog-title">{t("Read a web page")}</h3>
        <p className="panel-note">{t("The page is fetched through the same guarded path the agent uses; private and loopback addresses are refused.")}</p>
        <label className="automation-field"><span>{t("Page address")}</span>
          <input value={webUrl} onChange={(event) => setWebUrl(event.target.value)} placeholder="https://example.com/article" spellCheck={false} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void readWebPage(); } }} />
        </label>
        {webError && <p className="error" role="alert">{webError}</p>}
        {webPreview && <label className="automation-field"><span>{(webPreview.title || t("Preview")) + (webPreview.truncated ? " · " + t("truncated") : "")}</span>
          <textarea readOnly rows={8} value={webPreview.body} className="web-preview" />
        </label>}
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={() => setWebOpen(false)}>{t("Close")}</button>
          <button type="button" className="btn" disabled={webBusy} onClick={() => void readWebPage()}>{t(webBusy ? "Reading…" : "Read page")}</button>
          <button type="button" className="btn primary" disabled={!webPreview} onClick={insertWebContext}>{t("Insert into message")}</button>
        </div>
      </section>
    </div>}
    {modelDeleteTarget && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModelDeleteTarget(null); }}><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-model-title"><div className="dialog-icon danger">!</div><h2 id="delete-model-title">{t("Delete model")}</h2><p>{tf("Delete model {model} from this device? This cannot be undone.", { model: modelDeleteTarget })}</p><div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => setModelDeleteTarget(null)}>{t("Cancel")}</button><button type="button" className="btn danger" onClick={() => { void modelAction("delete", modelDeleteTarget); setModelDeleteTarget(null); }}>{t("Delete model")}</button></div></section></div>}
    {pluginDeleteTarget && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPluginDeleteTarget(null); }}><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="uninstall-plugin-title"><div className="dialog-icon danger">!</div><h2 id="uninstall-plugin-title">{tf("Uninstall {name}?", { name: pluginDeleteTarget.name })}</h2><p>{t("Uninstall moves the plugin to its local recovery folder.")}</p><div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => setPluginDeleteTarget(null)}>{t("Cancel")}</button><button type="button" className="btn danger" disabled={!!pluginActionBusy} onClick={() => void uninstallPlugin()}>{t("Uninstall")}</button></div></section></div>}
    {rewindPrompt && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !rewindPrompt.busy) setRewindPrompt(null); }}><section className="confirm-dialog rewind-dialog" role="dialog" aria-modal="true" aria-labelledby="rewind-title"><h2 id="rewind-title">{t("Rewind to before this message")}</h2><div className="rewind-quote">{rewindPrompt.text.length > 320 ? rewindPrompt.text.slice(0, 320) + "…" : rewindPrompt.text}</div>{rewindPrompt.preview?.changes?.length ? <div className="rewind-files">{rewindPrompt.preview.changes.slice(0, 12).map((row) => <div className="rewind-file" key={row.path}><span>{row.path}</span><em>{row.will === "delete" ? t("Delete") : t("Restore")}</em></div>)}{rewindPrompt.preview.changes.length > 12 ? <div className="rewind-file"><span>…</span><em>+{rewindPrompt.preview.changes.length - 12}</em></div> : null}</div> : null}<div className="dialog-actions"><button type="button" className="btn ghost" onClick={() => setRewindPrompt(null)} disabled={rewindPrompt.busy}>{t("Cancel")}</button><button type="button" className="btn" onClick={() => void confirmRewind(false)} disabled={rewindPrompt.busy}>{t("Rewind conversation")}</button>{rewindPrompt.preview?.changes?.length ? <button type="button" className="btn primary" onClick={() => void confirmRewind(true)} disabled={rewindPrompt.busy}>{tf("Rewind and restore {count} files", { count: String(rewindPrompt.preview.changes.length) })}</button> : null}</div></section></div>}
{rewindPickerOpen && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRewindPickerOpen(false); }}><section className="confirm-dialog rewind-dialog rewind-picker" role="dialog" aria-modal="true" aria-labelledby="rewind-picker-title"><h2 id="rewind-picker-title">{t("Choose a message to rewind to")}</h2><div className="rewind-picker-list">{messages.map((message, index) => message.role === "user" ? <button type="button" key={message.id || index} className="rewind-pick" onClick={() => { setRewindPickerOpen(false); void openRewind(index); }}><span>{message.content.slice(0, 180) || t("Empty message")}</span></button> : null).reverse()}</div><div className="dialog-actions"><button type="button" className="btn ghost" onClick={() => setRewindPickerOpen(false)}>{t("Cancel")}</button></div></section></div>}
{officePreviewOpen && <div className="dialog-backdrop office-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeOfficePreview(); }}>
  <section className="office-preview-dialog" role="dialog" aria-modal="true" aria-label={t("Office preview")}>
    <header className="office-preview-head">
      <strong title={officePreviewPath}>{officePreviewPath.split(/[\\/]/).pop() || officePreviewPath}</strong>
      <button type="button" className="btn ghost" onClick={closeOfficePreview}>{t("Close")}</button>
    </header>
    <div className="office-preview-body">
      {officePreviewBusy ? <p className="panel-note">{t("Reading…")}</p>
        : officePreviewError ? <p className="panel-note" role="alert">{officePreviewError}</p>
        : officePreviewData?.ok ? (
          officePreviewData.kind === "docx" ? <div className="office-doc">{officePreviewData.paragraphs.length ? officePreviewData.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <p className="panel-note">{t("No preview available.")}</p>}</div>
          : officePreviewData.kind === "pptx" ? <div className="office-slides">{officePreviewData.slides.length ? officePreviewData.slides.map((slide) => <section key={slide.index} className="office-slide"><h4>{tf("Slide {n}", { n: String(slide.index) })}</h4>{slide.texts.map((text, index) => <p key={index}>{text}</p>)}</section>) : <p className="panel-note">{t("No preview available.")}</p>}</div>
          : <div className="office-sheets">{officePreviewData.sheets.length ? officePreviewData.sheets.map((sheet) => <section key={sheet.name} className="office-sheet"><h4>{sheet.name}</h4><div className="office-table-wrap"><table><tbody>{sheet.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div></section>) : <p className="panel-note">{t("No preview available.")}</p>}</div>
        ) : <p className="panel-note">{t("No preview available.")}</p>}
    </div>
  </section>
</div>}
{toast && <div className="toast" role="status"><span>{toast.message}</span>{toast.action && toast.undo && <button type="button" onClick={toast.undo}>{toast.action}</button>}<button type="button" className="toast-close" onClick={() => setToast(null)} aria-label={t("Dismiss")}>×</button></div>}
    {download && <ModelDownloadFooter download={download} lang={lang} remote={remoteActive()}
      onPause={() => stopModelDownload("pause")} onResume={resumeModelDownload}
      onCancel={() => stopModelDownload("cancel")} onDismiss={() => setDownload(null)} />}
    {askOpen && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) finishAsk(true); }}>
      <section className="confirm-dialog ask-dialog" role="dialog" aria-modal="true" aria-labelledby="ask-title">
        <h2 id="ask-title">{t("The model has a question")}</h2>
        {askOpen.map((item) => <div className="ask-item" key={item.id}>
          <div className="ask-prompt">{item.header && <span className="ask-tag">{item.header}</span>}<p>{item.question}</p></div>
          {item.options.length > 0 && <div className="ask-options">
            {item.options.map((option) => {
              const picked = (askPicked[item.id] || []).includes(option.label);
              return <button type="button" key={option.label} className={"ask-option" + (picked ? " on" : "")} aria-pressed={picked}
                onClick={() => setAskPicked((current) => {
                  const list = current[item.id] || [];
                  const next = picked ? list.filter((label) => label !== option.label) : item.multiSelect ? list.concat([option.label]) : [option.label];
                  return { ...current, [item.id]: next };
                })}>
                <strong>{option.label}</strong>{option.description && <small>{option.description}</small>}
              </button>;
            })}
          </div>}
          <input className="ask-custom" value={askCustom[item.id] || ""} onChange={(event) => setAskCustom((current) => ({ ...current, [item.id]: event.target.value }))} placeholder={t("Or answer in your own words")} aria-label={t("Or answer in your own words")} />
        </div>)}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => finishAsk(true)}>{t("Skip")}</button>
          <button type="button" className="btn primary" disabled={allSkipped(buildAnswers(askOpen, askPicked, askCustom))} onClick={() => finishAsk(false)}>{t("Send answer")}</button>
        </div>
      </section>
    </div>}
    {qrOpen && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setQrOpen(false); }}>
      <section className="confirm-dialog qr-dialog" role="dialog" aria-modal="true" aria-labelledby="qr-title">
        <h2 id="qr-title">{t("Scan to connect")}</h2>
        <p>{t("Friends scan this code, then enter the share password.")}</p>
        {tunnelUrl ? <QrCode text={tunnelUrl} /> : <div className="empty-inline">{t("Start sharing to get a public link.")}</div>}
        {tunnelUrl && <p className="mono qr-link">{tunnelUrl}</p>}
        <div className="dialog-actions"><button type="button" className="btn" onClick={() => void copyText(tunnelUrl)} disabled={!tunnelUrl}>{t("Copy link")}</button><button type="button" className="btn primary" autoFocus onClick={() => setQrOpen(false)}>{t("Close")}</button></div>
      </section>
    </div>}
    {closePromptOpen && <div className="dialog-backdrop" role="presentation">
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="close-title">
        <div className="dialog-icon">!</div>
        <h2 id="close-title">{t("Keep sharing in the tray?")}</h2>
        <p>{t("People are connected to this computer. Hymnix Orbit can keep sharing in the notification area.")}</p>
        <label className="inline-check"><input type="checkbox" checked={rememberClose} onChange={(event) => setRememberClose(event.target.checked)} />{t("Remember my answer")}</label>
        <div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => void stopSharingAndClose()}>{t("Stop sharing and quit")}</button><button type="button" className="btn primary" onClick={() => keepSharing(rememberClose)}>{t("Keep sharing")}</button></div>
      </section>
    </div>}
    {stopShareConfirm && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setStopShareConfirm(false); }}>
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="stop-share-title">
        <div className="dialog-icon danger">!</div>
        <h2 id="stop-share-title">{tf("{count} people are connected. Stop sharing?", { count: String(health?.clients_online ?? 0) })}</h2>
        <p>{t("Their chats will stop immediately. They can reconnect when you start sharing again.")}</p>
        <div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => setStopShareConfirm(false)}>{t("Cancel")}</button><button type="button" className="btn danger" onClick={() => { setStopShareConfirm(false); void toggleTunnel("stop"); }}>{t("Stop sharing")}</button></div>
      </section>
    </div>}
    {unloadTarget && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setUnloadTarget(null); }}>
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="unload-title">
        <div className="dialog-icon">!</div>
        <h2 id="unload-title">{tf("{model} is still replying", { model: unloadTarget })}</h2>
        <p>{t("Unloading now stops the current reply. The text received so far is kept.")}</p>
        <div className="dialog-actions"><button type="button" className="btn" autoFocus onClick={() => setUnloadTarget(null)}>{t("Keep generating")}</button><button type="button" className="btn danger" onClick={() => void confirmStopAndUnload()}>{t("Stop and unload")}</button></div>
      </section>
    </div>}
    <TooltipLayer />
  </div>;
}

createRoot(document.getElementById("root")!).render(<App />);
