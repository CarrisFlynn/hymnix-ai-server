/**
 * The agent's file-side tools, in the main process.
 *
 * They used to live in the Python gateway, which meant the agent lost fs.read,
 * fs.write, fs.edit, patch.apply and repo.* the moment the gateway was stopped —
 * and in a packaged build those same tools were rooted at resources/ anyway.
 * Here they work with no gateway, no network and no Python, and they are rooted
 * at the folder the user picked.
 *
 * Safety carried over from the Python versions on purpose: paths are resolved
 * inside the sandbox root, writes go through an atomic rename, and edits read
 * the whole file with exact bytes so a large file cannot be truncated and its
 * line endings cannot be rewritten.
 */
import { appendFileSync, createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { cpus, freemem, totalmem, uptime } from "node:os";
import { cutAtCharBoundary } from "./text-boundary.ts";
import { StringDecoder } from "node:string_decoder";
import { retainItems, retentionNotice } from "./retention.ts";
import { matchesGlob, parseInclude } from "./glob-match.ts";
import { checkEdit, checkWrite, clearObservations, observeAbsent, observeVersion } from "./fs-observation.ts";
import { compileLinearRegex, LinearRegexError } from "./regex-linear.ts";
import { replaceLineBlock } from "./line-match.ts";
import { clearGrants, grantAccess, grantFor, listGrants } from "./access-grants.ts";
import { previewOfficeFile, type OfficeErrorCode, type OfficePreview, type OfficePreviewFailure } from "./office-preview.ts";
import { createDocx, createPptx, createXlsx, OFFICE_WRITE_LIMITS, type OfficeWriteFailure } from "./office-write.ts";
import { addNote, forget, listNotes } from "./memory-store.ts";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import {
  MediaLensError, MEDIA_LIMITS, formatEvidenceForModel,
  readAudioEvidence, readImageEvidence, readVideoEvidence, routeMediaProvider,
  type AudioEvidenceOptions, type ImageDescribeInput, type MediaProviderConfig,
  type MediaProviderExecuteContext, type MediaTask, type ProcessRunner,
  type ProviderRouteFailure, type TranscribeInput, type TranscribeResult,
  type DescribeFramesInput,
} from "./media-lens.ts";
import {
  ASYNC_VIDEO_PROVIDER_KIND, DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND, DASHSCOPE_IMAGE_PROVIDER_KIND, MAX_IMAGES_PER_CALL, MAX_REFERENCE_IMAGE_BYTES, MAX_REFERENCE_IMAGES, MINIMAX_IMAGE_PROVIDER_KIND, OPENAI_IMAGE_PROVIDER_KIND,
  generateImage, generateVideo,
  type FetchLike, type ImageRequest, type ProviderAttempt, type ProviderConfig, type VideoRequest,
} from "./media-generation.ts";
import { assertSafeSecretUrl, isLoopbackUrl, normalizeKind, streamProvider } from "./providers.ts";
import {
  defaultPowerShellRunner, listWindows, getUiOutline, invokeElement, getElement, screenshot, click, scroll, drag, hover, toggleMouse, typeText, keypress,
  MAX_COORD, MAX_OUTLINE_NODES, MAX_TEXT_LENGTH,
  type PowerShellRunner, type UiOutlineOptions, type InvokeElementOptions, type GetElementOptions, type ScreenshotOptions,
  type ClickOptions, type ScrollOptions, type DragOptions, type HoverOptions, type ToggleMouseOptions, type TypeTextOptions, type KeypressOptions,
} from "./computer-use-win.ts";

export type ToolDef = {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  /** Mutates this machine, so the caller must ask the user first. */
  danger: boolean;
  /** Longer than the default, for a tool that legitimately runs for minutes. */
  timeoutMs?: number;
  handler: (args: Record<string, unknown>, context?: ToolContext) => unknown | Promise<unknown>;
};

export type ToolContext = { signal?: AbortSignal };

const REGISTRY = new Map<string, ToolDef>();
let sandboxRoot = "";

/** Point every file tool at one folder. Called when the app starts and when the user picks another. */
export function configureTools(root: string): void {
  sandboxRoot = root && existsSync(root) ? root : "";
  // A different workspace is a different set of files; nothing here has been read,
  // and an approval the user gave for the old workspace does not travel with it.
  clearObservations();
  clearGrants();
}

export function toolRoot(): string {
  return sandboxRoot || process.cwd();
}

export function listToolDefs(): Array<{ name: string; description: string; schema: Record<string, unknown> }> {
  return [...REGISTRY.values()].map(({ name, description, schema }) => ({ name, description, schema }));
}

export function isDangerousTool(name: string): boolean {
  return Boolean(REGISTRY.get(name)?.danger);
}

export function hasLocalTool(name: string): boolean {
  return REGISTRY.has(name);
}

export class ToolFailure extends Error {
  code: string;
  /** A recovery note that depends on this call, not on the code alone. */
  hint?: string;
  constructor(code: string, hint?: string) {
    super(code);
    this.code = code;
    if (hint) this.hint = hint;
  }
}

export function fail(code: string, hint?: string): never { throw new ToolFailure(code, hint); }

/**
 * Resolve the real location of a path, following links even when the last part
 * does not exist yet: walk up to the nearest existing ancestor, resolve that,
 * then append what is missing.
 */
function realLocation(target: string): string {
  const missing: string[] = [];
  let current = target;
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      const real = realpathSync(current);
      return missing.length ? join(real, ...missing.reverse()) : real;
    } catch {
      const parent = dirname(current);
      if (parent === current) return target;
      missing.push(basename(current));
      current = parent;
    }
  }
  return target;
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Resolve a path inside the sandbox.
 *
 * A string check alone is not enough: a junction inside the workspace can point
 * anywhere while the path still reads "work/escape/secret.txt". Both sides are
 * therefore resolved to their real location first, and the containment test runs
 * on those — the same rule the gateway has enforced since its eighth audit.
 */
export function safePath(raw: unknown, need: "read" | "write" = "write"): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) fail("path_required");
  const root = realLocation(resolve(toolRoot()));
  const target = isAbsolute(value) ? resolve(value) : resolve(root, value);
  const real = realLocation(target);
  if (inside(root, real)) return real;
  // Outside the workspace, but the user may have approved that folder for this
  // session (access.request). A read grant never satisfies a write.
  if (grantFor(real, need)) return real;
  fail("out_of_scope");
}

/**
 * The entry a caller named, without following the last segment.
 *
 * safePath answers with the resolved path, which is right for reading and writing the
 * thing a link points at — and wrong for deleting the link, where the entry itself is
 * the object. The parent is resolved (so a path given through a link stays inside the
 * workspace it reaches), the final name is kept as written.
 */
export function entryPath(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) fail("path_required");
  const root = realLocation(resolve(toolRoot()));
  const asked = isAbsolute(value) ? resolve(value) : resolve(root, value);
  // The root itself has no parent inside the workspace, and naming it is not an escape:
  // the caller gets the entry back and decides whether it may be touched.
  if (asked === root) return root;
  const parent = realLocation(resolve(asked, ".."));
  if (inside(root, parent) || parent === root) return join(parent, basename(asked));
  fail("out_of_scope");
}

export function relPath(absolute: string): string {
  return relative(resolve(toolRoot()), absolute).replaceAll(sep, "/") || ".";
}

/* ------------------------------------------------------------ tool output logs */

/**
 * Where the whole text of a tool answer is kept when the answer had to be trimmed.
 *
 * Deliberately outside the workspace: a 4 MB build log must not turn up in the
 * user's git status. The app points this at its own profile folder; a test or a
 * plain-node run falls back to the temp folder, so nothing here needs Electron.
 */
let toolOutputDir = "";

export function configureToolOutputDir(dir: string): void {
  toolOutputDir = typeof dir === "string" ? dir.trim() : "";
}

export function toolOutputRoot(): string {
  return toolOutputDir || join(tmpdir(), "hymnix-tool-output");
}

/** Keep the newest few logs; a long session must not turn the profile into a landfill. */
function pruneToolLogs(dir: string, keep: number): void {
  try {
    const rows = readdirSync(dir)
      .filter((name) => name.endsWith(".log"))
      .map((name) => {
        const file = join(dir, name);
        try { return { file, at: statSync(file).mtimeMs }; } catch { return { file, at: 0 }; }
      })
      .sort((left, right) => right.at - left.at);
    for (const row of rows.slice(Math.max(1, keep))) { try { unlinkSync(row.file); } catch { /* in use */ } }
  } catch { /* a log that cannot be pruned is not worth failing a finished command over */ }
}

/**
 * Write one tool log and return its absolute path, or "" when the disk refused.
 *
 * Best effort on purpose: the command already ran, so its exit code must still be
 * reported when the profile is full or read-only.
 */
export function writeToolLog(stem: string, text: string, keep = 40): string {
  try {
    const dir = toolOutputRoot();
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = join(dir, stem + "-" + stamp + "-" + Math.random().toString(36).slice(2, 6) + ".log");
    writeFileSync(file, text, "utf8");
    pruneToolLogs(dir, keep);
    return file;
  } catch { return ""; }
}

/**
 * Paths fs.read may open: the workspace, plus the one folder this app writes tool
 * logs to. A trimmed answer is recovered by reading its log, so those files have to
 * be readable — while every other path outside the workspace still fails as
 * out_of_scope, which is the rule the sandbox tests hold.
 */
export function safeReadPath(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) fail("path_required");
  if (isAbsolute(value)) {
    const real = realLocation(resolve(value));
    if (inside(realLocation(toolOutputRoot()), real)) return real;
  }
  return safePath(raw, "read");
}

/** How a path is named in an answer: workspace-relative inside, absolute outside. */
function displayPath(target: string): string {
  return inside(realLocation(toolRoot()), target) ? relPath(target) : target;
}

const MAX_EDIT_BYTES = 4 * 1024 * 1024;
const READ_LIMIT = 200 * 1024;
/** Bytes of a file inspected for NUL before it is treated as binary. */
const BINARY_SNIFF_BYTES = 8192;

/**
 * Decode a file as UTF-8 text, or refuse it.
 *
 * A lenient decode turns every invalid byte into U+FFFD, so a PNG or a GBK document
 * comes back as prose with holes in it, and the model reasons about text that does not
 * exist. DSH's local filesystem provider samples the first 8192 bytes for NUL and
 * rejects anything that is not valid UTF-8 with FS_NOT_TEXT; this is the same rule for
 * every read path here, so a read either returns the file's real text or says it is not
 * text at all.
 */
function decodeTextOrFail(bytes: Buffer): string {
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) fail("not_text");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail("not_text");
  }
}
/** How many paths one tree answer shows, and how many it may be asked for. */
const TREE_LIMIT = 2000;
const TREE_MAX = 20000;
/** How far past the window the tree walk counts before it settles for "at least". */
const TREE_COUNT_CAP = 50000;
/** One folder listing: enough for any real directory, and what happens after is reported. */
const LIST_LIMIT = 1000;
/** How many files one search will gather before it starts without the rest, and how many it may be asked for. */
/** glob: how many matches are shown, and how many paths the walk may collect. */
const GLOB_LIMIT = 100;
const GLOB_MAX = 1000;
const GLOB_SCAN_CAP = 20000;

const SEARCH_FILE_CAP = 4000;
const SEARCH_FILE_MAX = 20000;
/** Biggest file one search reads. Larger files are counted and reported, never skipped in silence. */
const SEARCH_MAX_BYTES = 1_000_000;
/** Bytes inspected for a NUL before a file is treated as binary (ripgrep's rule too). */
const SEARCH_BINARY_SNIFF = 8192;

/**
 * Lines [start, start + count) of a file, found by streaming it instead of loading it.
 *
 * A range read used to be cut out of the first READ_LIMIT bytes, so every line past
 * that point was unreachable: a 3 MB build log could only ever be read from the top,
 * and an answer that said "ask for a range" could not deliver one. Counting newlines
 * while streaming keeps memory flat and keeps the line numbers honest, because they
 * are the real lines of the file, not the lines of a truncated copy.
 *
 * The window also stops at a character budget, so a slice with no count cannot pull a
 * whole 3 MB file into one answer; a single line longer than the budget is returned
 * clipped and reported as such.
 */
async function readLineWindow(path: string, start: number, count: number, budget: number): Promise<{ lines: string[]; totalLines: number | null; clipped: boolean }> {
  const lines: string[] = [];
  let lineNo = 0;
  let chars = 0;
  let clipped = false;
  let stopped = false;
  let pending = "";
  const decoder = new StringDecoder("utf8");
  /** Returns false once nothing more can be taken. */
  const take = (raw: string): boolean => {
    lineNo += 1;
    if (lineNo < start) return true;
    if (lines.length >= count) { stopped = true; return false; }
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const room = budget - chars;
    if (room <= 0) { stopped = true; return false; }
    if (line.length > room) {
      // A single line longer than the whole budget: return its head and stop, so one
      // minified file cannot become the answer. The head ends on a character boundary,
      // not inside an emoji or between a letter and its combining mark.
      lines.push(line.slice(0, cutAtCharBoundary(line, room)));
      clipped = true;
      stopped = true;
      return true;
    }
    lines.push(line);
    chars += line.length + 1;
    return true;
  };
  const stream = createReadStream(path, { highWaterMark: 64 * 1024 });
  let first = true;
  try {
    for await (const chunk of stream) {
      // A range read of a binary file is still a binary file: the same head rule as
      // a plain read, so numbered lines never come from a picture.
      if (first) {
        first = false;
        if ((chunk as Buffer).subarray(0, BINARY_SNIFF_BYTES).includes(0)) fail("not_text");
      }
      pending += decoder.write(chunk as Buffer);
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const raw = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        const more = take(raw);
        if (!more) break;
        newline = pending.indexOf("\n");
      }
      if (stopped) break;
    }
  } finally {
    stream.destroy();
  }
  // Reaching the end of the file is the only way to know how many lines it has; a
  // window that filled up first says "unknown" rather than paying for a second pass.
  let totalLines: number | null = null;
  if (!stopped) {
    if (pending.length) take(pending);
    totalLines = lineNo;
  }
  return { lines, totalLines, clipped };
}

function readExact(path: string): string {
  if (statSync(path).size > MAX_EDIT_BYTES) fail("file_too_large");
  return decodeTextOrFail(readFileSync(path));
}

/** Atomic, byte-exact write: no newline translation, temp name per call. */
function writeExact(path: string, text: string): void {
  const data = Buffer.from(text, "utf8");
  const tmp = path + ".hx-" + process.pid + "-" + Math.random().toString(36).slice(2, 8);
  writeFileSync(tmp, data);
  try {
    renameSync(tmp, path);
  } catch (error) {
    // Never leave a temp copy of the file behind: it holds the whole content.
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw error;
  }
}

/**
 * Line numbers for a reader that cites them: right-aligned so the colon lines up,
 * one row per source line, and the file's own ending is not turned into a row.
 */
/** Rows in a text, ignoring the empty row a trailing newline leaves. */
export function countLines(text: string): number {
  const rows = String(text || "").split(/\r?\n/);
  if (rows.length && rows[rows.length - 1] === "") rows.pop();
  return rows.length;
}

export function numberLines(text: string): string {
  const rows = String(text || "").split(/\r?\n/);
  if (rows.length && rows[rows.length - 1] === "") rows.pop();
  const width = String(rows.length).length;
  return rows.map((row, index) => String(index + 1).padStart(width, " ") + "\t" + row).join("\n");
}

export function registerTool(def: ToolDef): void { REGISTRY.set(def.name, def); }

/** Observe mutating tool calls just before they run, so rewind can capture the pre-edit file. */
type MutationObserver = (tool: string, args: Record<string, unknown>) => void;
let mutationObserver: MutationObserver | null = null;
export function setMutationObserver(observer: MutationObserver | null): void { mutationObserver = observer; }

/** Remove every tool whose name starts with the prefix; returns how many went away. */
export function unregisterTools(prefix: string): number {
  let removed = 0;
  for (const name of [...REGISTRY.keys()]) {
    if (name.startsWith(prefix)) { REGISTRY.delete(name); removed += 1; }
  }
  return removed;
}

/**
 * The schedule service, injected by main once the automation center exists.
 *
 * Scheduled tasks belong to the Host and are created by the agent, not by a form:
 * the user asks for "every weekday at 09:00", the model calls schedule.create, and
 * the Automation page shows and manages what exists. Mirrors the DSH schedule
 * service's four operations.
 */
export type ScheduleBridge = {
  create: (input: { title: unknown; prompt: unknown; rule: unknown; target: unknown }) => { ok: boolean; task?: unknown; error?: string };
  list: () => unknown[];
  view: (id: string) => unknown;
  update: (id: string, patch: { title?: unknown; prompt?: unknown; rule?: unknown; enabled?: unknown; target?: unknown }) => { ok: boolean; task?: unknown; error?: string };
  remove: (id: string) => { ok: boolean };
};
let scheduleBridge: ScheduleBridge | null = null;
/** Where memory notes live and which workspace they belong to; set by main. */
let memoryFile = "";
let memoryWorkspace = "";
export function setMemoryLocation(file: string, workspace: string): void { memoryFile = file; memoryWorkspace = workspace; }
function needMemory(): { file: string; workspace: string } {
  if (!memoryFile) throw new Error("memory_unavailable");
  return { file: memoryFile, workspace: memoryWorkspace || "default" };
}
export function setScheduleBridge(bridge: ScheduleBridge | null): void { scheduleBridge = bridge; }
function needSchedule(): ScheduleBridge {
  if (!scheduleBridge) fail("schedule_unavailable");
  return scheduleBridge;
}

registerTool({
  name: "schedule.create",
  description: "Create a scheduled instruction. rule is one of {kind:'cron',expression:'0 9 * * 1-5'} (five-field cron, local time), {kind:'daily',time:'09:00'}, {kind:'weekly',time:'09:00',weekdays:[1,2,3,4,5]}, {kind:'every',seconds:3600}, {kind:'after',seconds:600}, {kind:'at',at:<epoch ms>}, or {kind:'rrule',rrule:'DTSTART:20261201T090000\\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'} for the recurrence family (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYHOUR, BYMINUTE). target is {kind:'session'} to deliver to the open conversation, {kind:'new_once'} for one conversation created on the first run and reused, or {kind:'new'} for a new conversation each run (not faster than 60 seconds).",
  schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Short name in the user's language, at most 120 characters." },
      prompt: { type: "string", description: "The instruction delivered at each occurrence." },
      rule: { type: "object", description: "Timing rule, see the description for the accepted shapes." },
      target: { type: "object", description: "Delivery destination; defaults to the open conversation." },
    },
    required: ["title", "prompt", "rule"],
  },
  danger: false,
  handler: (args) => {
    const result = needSchedule().create({ title: args.title, prompt: args.prompt, rule: args.rule, target: args.target });
    if (!result.ok) fail(result.error || "schedule_failed");
    return result.task;
  },
});

registerTool({
  name: "schedule.list",
  description: "List the Host's scheduled tasks, newest first: id, title, rule, target, enabled state, next occurrence and the latest delivery.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => needSchedule().list(),
});

registerTool({
  name: "schedule.view",
  description: "Read one scheduled task by id, including its rule, destination and delivery history.",
  schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  danger: false,
  handler: (args) => {
    const task = needSchedule().view(String(args.id || ""));
    if (!task) fail("not_found");
    return task;
  },
});

registerTool({
  name: "schedule.edit",
  description: "Change an existing task's title, prompt, rule or target, or pause/resume/delete: pass enabled:false to pause, enabled:true to resume, or action:'delete'. Requires the user's explicit request.",
  schema: {
    type: "object",
    properties: {
      id: { type: "string" },
      title: { type: "string" },
      prompt: { type: "string" },
      rule: { type: "object" },
      target: { type: "object" },
      enabled: { type: "boolean" },
      action: { type: "string", description: "'delete' removes the task." },
    },
    required: ["id"],
  },
  danger: true,
  handler: (args) => {
    const bridge = needSchedule();
    const id = String(args.id || "");
    if (args.action === "delete") {
      const removed = bridge.remove(id);
      if (!removed.ok) fail("not_found");
      return { ok: true, deleted: id };
    }
    const result = bridge.update(id, { title: args.title, prompt: args.prompt, rule: args.rule, target: args.target, enabled: args.enabled });
    if (!result.ok) fail(result.error || "schedule_failed");
    return result.task;
  },
});

registerTool({
  name: "time.now",
  description: "Current local time as an ISO 8601 string.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => new Date().toISOString(),
});

registerTool({
  name: "calc",
  description: "Evaluate a plain arithmetic expression (+ - * / % ** and parentheses).",
  schema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
  danger: false,
  handler: (args) => {
    const expression = String(args.expression || "");
    if (!/^[-+*/%(). 0-9eE]+$/.test(expression) || !expression.trim()) fail("invalid_expression");
    // eslint-disable-next-line no-new-func
    const value = Function('"use strict";return (' + expression + ")")();
    if (typeof value !== "number" || !Number.isFinite(value)) fail("invalid_expression");
    return value;
  },
});

registerTool({
  name: "sysinfo",
  description: "Platform, CPU count, memory and uptime for this machine.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => ({
    platform: process.platform,
    arch: process.arch,
    // Static imports, not require(): a tool that reaches for require() cannot run under
    // the ESM test runner, which is where its answer is checked.
    cpus: cpus().length,
    totalMemGb: Math.round((totalmem() / 1073741824) * 10) / 10,
    freeMemGb: Math.round((freemem() / 1073741824) * 10) / 10,
    uptimeHours: Math.round(uptime() / 3600),
    node: process.versions.node,
    ...(process.versions.electron ? { electron: process.versions.electron } : {}),
  }),
});

registerTool({
  name: "fs.list",
  description: "List one folder inside the workspace. entries are sorted names; with details: true each entry becomes { name, type: \"file\" | \"directory\" | \"other\", bytes, symlink } so a folder can be read without an fs.stat per child; a symlink reports the type it reaches and carries symlink: true. Says how many entries were left out when the folder has more than 1,000.",
  schema: { type: "object", properties: { path: { type: "string" }, details: { type: "boolean", description: "Return one object per entry with its type and, for a file, its size" } } },
  danger: false,
  handler: (args) => {
    const target = safePath(args.path ?? ".", "read");
    if (!statSync(target).isDirectory()) fail("not_a_directory");
    // readdir already read the whole folder, so the count is exact: a listing that
    // silently stopped at 1,000 entries looked complete and cost a "file not found".
    if (args.details) {
      // The type is what decides whether the next call can be fs.read: DSH's directory
      // entries carry name, type and size for the same reason, instead of making a
      // model stat every child before it knows what it is looking at.
      const rows = readdirSync(target, { withFileTypes: true })
        .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
        .map((entry) => {
          const full = join(target, entry.name);
          // A link is not "other": its type is the type of what it points at, and the
          // entry says it is a link. "other" told a caller nothing it could act on.
          const link = entry.isSymbolicLink();
          const reached = link ? statSync(full, { throwIfNoEntry: false }) : null;
          const folder = entry.isDirectory() || Boolean(reached?.isDirectory());
          const file = entry.isFile() || Boolean(reached?.isFile());
          const type = folder ? "directory" : file ? "file" : "other";
          let bytes: number | undefined;
          if (type === "file") { try { bytes = statSync(full).size; } catch { bytes = undefined; } }
          return { name: entry.name, type, ...(link ? { symlink: true } : {}), ...(bytes === undefined ? {} : { bytes }) };
        });
      const { kept, retention } = retainItems(rows, LIST_LIMIT);
      const notice = retentionNotice({ what: "entries", retention, hint: "List a sub-folder to see the rest." });
      return { path: relPath(target), entries: kept, details: true, truncated: retention.omitted > 0, omitted: retention.omitted, exact: retention.exact, ...(notice ? { notice } : {}) };
    }
    const all = readdirSync(target).sort();
    const { kept, retention } = retainItems(all, LIST_LIMIT);
    const notice = retentionNotice({ what: "entries", retention, hint: "List a sub-folder to see the rest." });
    return { path: relPath(target), entries: kept, truncated: retention.omitted > 0, omitted: retention.omitted, exact: retention.exact, ...(notice ? { notice } : {}) };
  },
});

registerTool({
  name: "memory.list",
  description: "Read the notes kept about this workspace: preferences, conventions and decisions the user asked you to remember between conversations. Read it before assuming a convention.",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => {
    const { file, workspace } = needMemory();
    const notes = listNotes(file, workspace);
    return { workspace, count: notes.length, notes };
  },
});

registerTool({
  name: "memory.remember",
  description: "Keep one durable note about this workspace — a stated preference, a convention, a decision — so a later conversation does not have to ask again. One fact per note; do not store secrets.",
  schema: { type: "object", properties: { text: { type: "string", description: "One sentence, at most 500 characters." } }, required: ["text"] },
  danger: false,
  handler: (args) => {
    const { file, workspace } = needMemory();
    const result = addNote(file, workspace, args.text);
    if (!result.ok) return { ok: false, error: "empty_note", message: "Memory is for facts; an empty note is not kept." };
    return { ok: true, workspace, note: result.note };
  },
});

registerTool({
  name: "memory.forget",
  description: "Remove one memory note by id, or every note for this workspace when no id is given. Use when the user says a remembered preference no longer applies.",
  schema: { type: "object", properties: { id: { type: "string", description: "Note id from memory.list; omit to clear this workspace." } } },
  danger: false,
  handler: (args) => {
    const { file, workspace } = needMemory();
    return { ...forget(file, workspace, args.id), workspace };
  },
});

registerTool({
  name: "fs.stat",
  description: "Size, type and modification time of one path. A symbolic link or junction is reported as one, with the path it points at, instead of being silently followed.",
  schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  danger: false,
  handler: (args) => {
    const target = safePath(args.path, "read");
    const info = statSync(target);
    // safePath answers with the resolved path, so the link itself has to be checked at
    // the location the caller named: "is this a link?" deserves an answer, not a path
    // that quietly became a different one.
    const asked = isAbsolute(String(args.path ?? "").trim())
      ? resolve(String(args.path).trim())
      : resolve(realLocation(resolve(toolRoot())), String(args.path ?? "").trim());
    const entry = lstatSync(asked, { throwIfNoEntry: false });
    const link = Boolean(entry && entry.isSymbolicLink());
    return {
      path: relPath(target),
      isDir: info.isDirectory(),
      bytes: info.size,
      mtime: Math.round(info.mtimeMs),
      ...(link ? { symlink: true, target: relPath(target) } : {}),
    };
  },
});

registerTool({
  name: "fs.read",
  description: "Read a UTF-8 text file. Reports truncated and the real byte size instead of trimming silently. Ask for numbers when you need to cite or edit exact lines. start/lines read a range of a file of any size, so a line deep inside a big log is reachable instead of only the first 200 KB.",
  schema: { type: "object", properties: { path: { type: "string" }, numbered: { type: "boolean", description: "Prefix every line with its 1-based number" }, start: { type: "number", description: "First line to return, 1-based; omit for the whole file" }, lines: { type: "number", description: "How many lines to return from start" } }, required: ["path"] },
  danger: false,
  handler: async (args) => {
    const target = safeReadPath(args.path);
    // Async on purpose: a synchronous read blocks the event loop on a slow disk or a
    // hung network share, and the tool timeout cannot fire while the loop is stuck.
    // This is also where a file becomes writable: the version being returned is
    // recorded, and a read that finds nothing records the absence, so a later create
    // is allowed while a file that appeared in between is not silently replaced.
    const info = await stat(target).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === "ENOENT") observeAbsent(target);
      throw error;
    });
    if (!info.isFile()) fail("not_a_file");
    observeVersion(target, info);
    const size = info.size;
    // Numbers are opt-in: callers that paste the body into a prompt keep the exact
    // bytes they always got, and callers that cite lines get the numbers they need.
    const numbered = args.numbered === true;
    const wantsSlice = args.start !== undefined || args.lines !== undefined;
    // A range over a big file is streamed. Slicing the first READ_LIMIT bytes works
    // only for files that fit in that window; for anything larger the caller asked for
    // a line it can never reach, so the range comes from the file itself.
    if (wantsSlice && size > READ_LIMIT) {
      const windowStart = Math.max(1, Math.floor(Number(args.start) || 1));
      const windowCount = args.lines === undefined ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(Number(args.lines) || 0));
      const window = await readLineWindow(target, windowStart, windowCount, READ_LIMIT);
      const width = String(Math.max(windowStart + window.lines.length - 1, 1)).length;
      const windowBody = numbered
        ? window.lines.map((row, index) => String(windowStart + index).padStart(width, " ") + "\t" + row).join("\n")
        : window.lines.join("\n");
      const more = window.clipped || window.totalLines === null || windowStart - 1 + window.lines.length < window.totalLines;
      return {
        path: displayPath(target),
        text: windowBody,
        truncated: more,
        bytes: size,
        start: windowStart,
        returned: window.lines.length,
        totalLines: window.totalLines,
        sliced: true,
        windowed: true,
        ...(window.clipped ? { clipped: true } : {}),
        ...(numbered ? { numbered: true } : {}),
      };
    }
    const raw = await readFile(target);
    const whole = size <= READ_LIMIT;
    // A truncated window can end in the middle of a character, so a large file is
    // decoded leniently — but the head still decides whether this is text at all.
    const text = whole ? decodeTextOrFail(raw) : (raw.subarray(0, BINARY_SNIFF_BYTES).includes(0) ? fail("not_text") : raw.subarray(0, READ_LIMIT).toString("utf8"));
    if (!wantsSlice) {
      const body = numbered ? numberLines(text) : text;
      const totalLines = countLines(text);
      // A byte cut that lands inside a line leaves a half line at the end that reads
      // like the whole one. truncated already says the file continues; this says the
      // last thing in the answer is not a complete line.
      const partial = !whole && !text.endsWith("\n");
      return {
        path: displayPath(target),
        text: body,
        truncated: !whole,
        bytes: size,
        start: 1,
        returned: totalLines,
        totalLines,
        ...(numbered ? { numbered: true } : {}),
        ...(partial ? { last_line_partial: true, notice: "The file was cut at " + Math.round(READ_LIMIT / 1024) + " KB and the last line is only its beginning; read that line with start/lines to see it whole." } : {}),
      };
    }
    // A slice is normalised to \n and numbered by its place in the file, not by its
    // place in the answer, so a cited line number still means the same line.
    const rows = text.split(/\r?\n/);
    if (rows.length && rows[rows.length - 1] === "") rows.pop();
    const start = Math.max(1, Math.floor(Number(args.start) || 1));
    const wanted = args.lines === undefined ? rows.length : Math.max(0, Math.floor(Number(args.lines) || 0));
    const slice = rows.slice(start - 1, start - 1 + wanted);
    const body = numbered
      ? slice.map((row, index) => String(start + index).padStart(String(rows.length).length, " ") + "\t" + row).join("\n")
      : slice.join("\n");
    return { path: displayPath(target), text: body, truncated: size > READ_LIMIT, bytes: size, start, returned: slice.length, totalLines: rows.length, sliced: true, ...(numbered ? { numbered: true } : {}) };
  },
});

registerTool({
  name: "fs.write",
  description: "Write one UTF-8 file inside the workspace, atomically. Replaces the whole file. One call carries at most 256 KB; for a bigger file, write the first chunk and send the rest with append: true, which adds to the end instead of replacing it and reports total_bytes.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string" },
      append: { type: "boolean", description: "Add this chunk to the end of the file instead of replacing it; the file may grow past 256 KB this way" },
      create_only: { type: "boolean", description: "Refuse when the path already exists, so scaffolding a new file cannot overwrite one" },
    },
    required: ["path", "content"],
  },
  danger: true,
  handler: (args) => {
    const target = safePath(args.path);
    const content = args.content ?? args.data ?? args.text;
    if (typeof content !== "string") fail("content_required");
    const append = args.append === true;
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > 256 * 1024) fail("content_too_large");
    // Creating a file is fine; replacing one requires that its current bytes were read
    // and have not changed since. Without this a model can erase a file it never saw.
    // An append is a mutation of the same file and follows the same rule: a model that
    // never opened it cannot know what it is adding to.
    const existing = (() => { try { return statSync(target); } catch { return null; } })();
    if (existing && !existing.isFile()) fail("not_a_file");
    // "Create this file" and "replace this file" are different intentions; the second
    // one is guarded by the read-before-write rule, the first one needs its own guard.
    if (existing && args.create_only === true) fail("file_exists", "The path already exists; read it first, or drop create_only to replace it.");
    const verdict = checkWrite(target, existing);
    if (!verdict.ok) fail(verdict.code, verdict.hint);
    mkdirSync(resolve(target, ".."), { recursive: true });
    if (append && existing) appendFileSync(target, content, "utf8");
    else writeExact(target, content);
    observeVersion(target);
    const total = existing ? existing.size + bytes : bytes;
    return { path: relPath(target), bytes, ...(append ? { appended: true, total_bytes: total } : {}) };
  },
});

registerTool({
  name: "fs.edit",
  description: "Replace one exact occurrence in a file, or every occurrence with all=true. Reads and writes exact bytes, so nothing else in the file changes. When the exact text is not there, whole lines are matched after ignoring trailing spaces, indentation and typographic punctuation — the answer names the pass — and those whole lines are replaced.",
  schema: {
    type: "object",
    properties: { path: { type: "string" }, find: { type: "string" }, replace: { type: "string" }, all: { type: "boolean" } },
    required: ["path", "find", "replace"],
  },
  danger: true,
  handler: (args) => {
    const target = safePath(args.path);
    const info = statSync(target);
    if (!info.isFile()) fail("not_a_file");
    // The anchor matching is not enough on its own: a file that changed since the read
    // may still contain the anchor while the rest of the replacement is wrong.
    const verdict = checkEdit(target, info);
    if (!verdict.ok) fail(verdict.code, verdict.hint);
    const find = String(args.find ?? "");
    const replace = String(args.replace ?? "");
    if (!find) fail("find_required");
    const original = readExact(target);
    // A model that saw the file on screen cannot see its line endings, so a body that
    // is otherwise identical can miss because the file is CRLF and the model wrote LF.
    // The match is retried with the file's own endings (and without a trailing newline
    // the file does not have), and the answer says which form matched.
    const attempts: Array<{ text: string; matched: string }> = [{ text: find, matched: "exact" }];
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    const withEol = find.replace(/\r?\n/g, eol);
    if (withEol !== find) attempts.push({ text: withEol, matched: "line_endings" });
    // Strip the ending the file actually uses: a CRLF file that ends without a
    // newline used to keep a stray \r here, so the trimmed attempt never matched.
    const trimmed = withEol.replace(/(?:\r?\n)+$/, "").replace(/\r$/, "");
    if (trimmed && trimmed !== withEol) attempts.push({ text: trimmed, matched: "trailing_newline" });
    let needle = find;
    let matched = "";
    let count = 0;
    for (const attempt of attempts) {
      const hits = original.split(attempt.text).length - 1;
      if (!hits) continue;
      needle = attempt.text;
      matched = attempt.matched;
      count = hits;
      break;
    }
    if (count === 0) {
      // The bytes are not there. Before saying so, try the block of lines the model
      // meant, ignoring what a display hides (trailing spaces, indentation, the
      // quotes a document really uses). The match replaces whole lines, so the
      // replacement can never land inside someone else's indentation.
      const block = replaceLineBlock(original, find, replace, Boolean(args.all));
      if (!block.ok) fail(block.code);
      writeExact(target, block.text);
      observeVersion(target);
      return {
        path: relPath(target),
        replaced: block.replaced,
        before: Buffer.byteLength(original),
        after: Buffer.byteLength(block.text),
        matched: "line_block",
        pass: block.pass,
      };
    }
    if (count > 1 && !args.all) fail("find_not_unique");
    // Whenever the model's line endings did not match the file's, its replacement
    // must adopt the file's endings too: otherwise a CRLF file comes back mixed.
    const body = matched === "exact" ? replace : replace.replace(/\r?\n/g, eol);
    const updated = args.all ? original.split(needle).join(body) : original.replace(needle, body);
    writeExact(target, updated);
    observeVersion(target);
    return { path: relPath(target), replaced: args.all ? count : 1, before: Buffer.byteLength(original), after: Buffer.byteLength(updated), ...(matched === "exact" ? {} : { matched }) };
  },
});

registerTool({
  name: "patch.apply",
  description: "Apply several edits as one transaction. Each edit replaces an exact string, or — when the exact text is not there — the whole lines it names after ignoring trailing spaces, indentation and typographic punctuation (the answer names the pass). Every edit is checked first; one mismatch and no file is written.",
  schema: {
    type: "object",
    properties: {
      edits: {
        type: "array",
        items: { type: "object", properties: { path: { type: "string" }, find: { type: "string" }, replace: { type: "string" }, all: { type: "boolean" } }, required: ["path", "find", "replace"] },
      },
    },
    required: ["edits"],
  },
  danger: true,
  handler: (args) => {
    const edits = Array.isArray(args.edits) ? args.edits : [];
    if (!edits.length) fail("edits_required");
    if (edits.length > 20) fail("too_many_edits");
    const seen = new Set<string>();
    const prepared: Array<{ target: string; original: string; updated: string; before: number; after: number; matched?: string; pass?: string }> = [];
    for (const raw of edits) {
      if (!raw || typeof raw !== "object") fail("invalid_edit");
      const edit = raw as Record<string, unknown>;
      const target = safePath(edit.path);
      if (seen.has(target)) fail("duplicate_path");
      seen.add(target);
      const info = statSync(target);
      if (!info.isFile()) fail("not_a_file");
      // Every target is checked before anything is written: a patch either applies to
      // files that were read and are unchanged, or it does not apply at all.
      const verdict = checkEdit(target, info);
      if (!verdict.ok) fail(verdict.code, verdict.hint);
      const find = String(edit.find ?? "");
      if (!find) fail("find_required");
      const original = readExact(target);
      const count = original.split(find).length - 1;
      const replacementRaw = String(edit.replace ?? "");
      if (count === 0) {
        // The bytes are not there. Use the same line-block passes fs.edit uses (the
        // four passes DSH's patch applier takes from Codex): a difference in trailing
        // spaces, indentation or typographic punctuation should not fail a whole
        // multi-file patch. The block replaces whole lines, and one ambiguous or
        // missing block still fails the patch before anything is written.
        const block = replaceLineBlock(original, find, replacementRaw, Boolean(edit.all));
        if (!block.ok) fail(block.code);
        prepared.push({ target, original, updated: block.text, before: Buffer.byteLength(original), after: Buffer.byteLength(block.text), matched: "line_block", pass: block.pass });
        continue;
      }
      if (count > 1 && !edit.all) fail("find_not_unique");
      // The file decides the endings, not the find string: rewriting a CRLF file
      // with a bare-LF replacement leaves it mixed, which is worse than a mismatch.
      const replacement = original.includes("\r\n") ? replacementRaw.replace(/\r?\n/g, "\r\n") : replacementRaw;
      const updated = edit.all ? original.split(find).join(replacement) : original.replace(find, replacement);
      prepared.push({ target, original, updated, before: Buffer.byteLength(original), after: Buffer.byteLength(updated) });
    }
    // A patch is one change. If a write fails after another already landed, put the
    // written ones back rather than leaving half a patch on disk.
    const written: Array<{ target: string; original: string }> = [];
    try {
      for (const row of prepared) {
        writeExact(row.target, row.updated);
        written.push({ target: row.target, original: row.original });
        observeVersion(row.target);
      }
    } catch {
      for (const row of written.reverse()) {
        try {
          writeExact(row.target, row.original);
          // The original bytes are back, so a retry starts from what the model read.
          observeVersion(row.target);
        } catch { /* best effort on the way back */ }
      }
      fail("write_failed");
    }
    return { applied: prepared.map((row) => ({ path: relPath(row.target), before: row.before, after: row.after, ...(row.matched ? { matched: row.matched, pass: row.pass } : {}) })) };
  },
});

registerTool({
  name: "fs.mkdir",
  description: "Create a folder inside the workspace, including parents.",
  schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  danger: true,
  handler: (args) => { const target = safePath(args.path); mkdirSync(target, { recursive: true }); return { path: relPath(target) }; },
});

registerTool({
  name: "fs.remove",
  description: "Delete one file or folder inside the workspace. A file must have been read and unchanged since — deleting by path alone can destroy work nobody looked at, which is the same rule fs.write follows. A folder that is not empty needs recursive: true. The workspace root is never removed.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string" },
      recursive: { type: "boolean", description: "Delete a folder with its contents; without it a non-empty folder is refused" },
    },
    required: ["path"],
  },
  danger: true,
  handler: (args) => {
    // The entry is looked at first: safePath resolves the path, and a link whose target
    // is gone would fail there as "not found" — the link itself is still there to remove.
    const entry = entryPath(args.path);
    if (lstatSync(entry).isSymbolicLink()) {
      // Delete the entry that was named, not what it points at: "remove this link" must
      // not remove the folder on the other side of it.
      // realLocation falls back to the unresolved path when the target is gone, so a
      // reachable target is the one that exists and is not the link itself.
      const reaches = (() => {
        try {
          const real = realLocation(entry);
          return real !== entry && existsSync(real) ? relPath(real) : "";
        } catch { return ""; }
      })();
      rmSync(entry, { force: true });
      observeAbsent(entry);
      return { path: relPath(entry), kind: "link", ...(reaches ? { target: reaches } : { dangling: true }) };
    }
    const target = safePath(args.path);
    // The root is not a file to delete: one wrong "." would take the workspace with it.
    if (target === realLocation(resolve(toolRoot()))) fail("refuses_workspace_root", "That is the workspace root.");
    const info = statSync(target);
    if (info.isDirectory()) {
      const entries = readdirSync(target);
      if (entries.length && args.recursive !== true) fail("directory_not_empty", entries.length + " entr" + (entries.length === 1 ? "y" : "ies") + " inside; pass recursive: true to delete the folder and them.");
      rmSync(target, { recursive: true, force: true });
      observeAbsent(target);
      return { path: relPath(target), kind: "directory", entries: entries.length };
    }
    // The same read-before-write rule as fs.write: a delete replaces a file with
    // nothing, and a path guessed from a listing is not knowledge of its contents.
    const verdict = checkWrite(target, info);
    if (!verdict.ok) fail(verdict.code, verdict.hint);
    const bytes = info.size;
    rmSync(target, { force: true });
    observeAbsent(target);
    return { path: relPath(target), kind: "file", bytes };
  },
});

registerTool({
  name: "fs.move",
  description: "Move or rename a file or folder inside the workspace. Moving onto an existing file is refused unless overwrite is true, and an overwrite still requires that file to have been read and unchanged since — the same rule as fs.write, because a rename replaces the destination's bytes just as completely.",
  schema: {
    type: "object",
    properties: {
      from: { type: "string" },
      to: { type: "string" },
      overwrite: { type: "boolean", description: "Replace an existing destination file; requires having read it first" },
    },
    required: ["from", "to"],
  },
  danger: true,
  handler: (args) => {
    // A move renames the entry that was named, not what a link points at: moving a link
    // must leave the folder behind it where it is.
    const from = entryPath(args.from);
    const to = entryPath(args.to);
    if (from === to) fail("same_path");
    const link = lstatSync(from).isSymbolicLink();
    // A real move still obeys the workspace scope rules; a link to somewhere else is
    // just an entry here, and moving it touches nothing outside.
    if (!link) safePath(args.from);
    const existing = lstatSync(to, { throwIfNoEntry: false });
    if (existing) {
      // A rename replaces the destination wholesale, which is exactly what the read
      // before write rule exists to prevent: the model may never have opened the file
      // it is about to erase. Replacing a link destroys the link, not any content.
      if (!args.overwrite) fail("destination_exists", displayPath(to));
      if (existing.isDirectory()) fail("not_a_file", displayPath(to) + " is a folder; a folder is never replaced by a move.");
      if (existing.isFile()) {
        const verdict = checkWrite(to, existing);
        if (!verdict.ok) fail(verdict.code, verdict.hint);
      }
    }
    mkdirSync(resolve(to, ".."), { recursive: true });
    renameSync(from, to);
    // The old path is known to be gone, so re-creating it is deliberate; the new path
    // is what a later write or edit will see.
    observeAbsent(from);
    observeVersion(to);
    return { from: relPath(from), to: relPath(to), ...(link ? { kind: "link" } : {}), ...(existing ? { overwritten: true } : {}) };
  },
});

/**
 * The one tool that can widen the session: it records nothing by itself. The
 * renderer asks the user first (it is a danger tool), and only an approved call
 * reaches this handler, which is why a denial leaves the workspace untouched.
 */
registerTool({
  name: "access.request",
  description: "Ask the user to open one folder outside the workspace to this session, for reading or for reading and writing. Pass absolute folders, the mode you need and a one-sentence reason; the request goes through the normal approval card, and a denial leaves everything as it was. Ask for the narrowest folder the task needs, and only after a path tool has said out_of_scope.",
  schema: {
    type: "object",
    properties: {
      paths: { type: "array", items: { type: "string" }, description: "Absolute folders, 1-5 per call" },
      mode: { type: "string", enum: ["read", "write"], description: "Default read; write also allows reading" },
      reason: { type: "string", description: "One sentence the user will read: what needs this folder and why" },
    },
    required: ["paths", "reason"],
  },
  danger: true,
  handler: (args) => {
    const mode = args.mode === "write" ? "write" : "read";
    const reason = String(args.reason || "").trim();
    if (!reason) fail("access_reason_required");
    const wanted = Array.isArray(args.paths) ? args.paths : [];
    if (!wanted.length) fail("access_paths_required");
    if (wanted.length > 5) fail("access_paths_limit");
    const root = realLocation(resolve(toolRoot()));
    // Validate every path before recording any: the user approved one request, and
    // half of it landing because the second path was a file would be a surprise.
    const targets: string[] = [];
    const insideWorkspace: string[] = [];
    for (const raw of wanted) {
      const value = typeof raw === "string" ? raw.trim() : "";
      if (!value) fail("access_path_required");
      if (!isAbsolute(value)) fail("access_path_absolute", value + " is relative; access.request needs absolute folders.");
      const real = realLocation(resolve(value));
      const info = statSync(real, { throwIfNoEntry: false });
      if (!info) fail("not_found", value);
      if (!info.isDirectory()) fail("not_a_directory", value);
      if (inside(root, real)) { insideWorkspace.push(real); continue; }
      targets.push(real);
    }
    const granted: Array<{ path: string; mode: string; reason: string }> = [];
    const already: Array<{ path: string; mode: string }> = [];
    for (const target of targets) {
      const existing = grantFor(target, mode);
      if (existing) { already.push({ path: target, mode: existing.mode }); continue; }
      granted.push({ ...grantAccess(target, mode), reason });
    }
    return {
      granted,
      already,
      inside: insideWorkspace,
      grants: listGrants(),
      ...(granted.length || already.length || insideWorkspace.length
        ? {}
        : { note: "No path was recorded; add at least one absolute folder." }),
    };
  },
});

/**
 * One search preview line: trimmed, capped, and visibly cut when it was longer.
 *
 * A hit is a preview, not the file. The ellipsis and the flag are the difference
 * between "this is the line" and "this is the start of the line".
 */
function previewLine(raw: string, cap: number): { text: string; clipped: boolean } {
  const trimmed = String(raw ?? "").trim();
  if (trimmed.length <= cap) return { text: trimmed, clipped: false };
  // A cut lands on a character boundary, not inside one: half a surrogate pair is
  // not text, and a lone emoji half survives into logs and JSON as a replacement box.
  // DSH caps its matched-line preview by bytes while preserving UTF-8 boundaries.
  return { text: trimmed.slice(0, cutAtCharBoundary(trimmed, cap)) + "…", clipped: true };
}


/** A word character, as \b means it: letters, digits and the underscore. */
const WORD_CHAR = /[A-Za-z0-9_]/;

/** True when the needle appears at least once with no word character on either side. */
function hasWholeWord(line: string, needle: string): boolean {
  if (!needle) return false;
  let from = 0;
  for (;;) {
    const at = line.indexOf(needle, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : line[at - 1];
    const after = at + needle.length >= line.length ? "" : line[at + needle.length];
    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true;
    from = at + 1;
  }
}

/** Walk the workspace once, skipping heavy folders. */
const WALK_SKIP = new Set(["node_modules", ".git", "dist", "release"]);
/** The one folder no search reads, even when the caller asks for everything. */
const VCS_SKIP = new Set([".git"]);
/** How deep a search descends. A fixed 8 used to hide anything deeper without a word. */
const SEARCH_MAX_DEPTH = 24;

/**
 * The heavy folders this walk left out because they exist under the search root.
 * A search that silently drops node_modules answers "not found" about a dependency
 * the user can see in the tree; naming the folders is the difference between an
 * answer and a wrong answer.
 */
function skippedFolders(root: string, skip: Set<string>): string[] {
  const found: string[] = [];
  for (const name of skip) {
    if (name === ".git") continue;
    try { if (statSync(join(root, name)).isDirectory()) found.push(name); } catch { /* absent */ }
  }
  return found.sort();
}

/**
 * Collect paths breadth-first-ish up to `limit`.
 *
 * With a `tally`, the walk keeps counting past the limit (up to `tally.cap`) without
 * storing anything: a capped answer then knows how many entries it left out instead
 * of guessing. Without one it stops the moment the list is full, which is what a
 * search wants — it pays per entry it keeps, not per entry that exists.
 */
function walk(root: string, depth: number, out: string[], limit = 2000, tally?: { seen: number; cap: number }, skip: Set<string> = WALK_SKIP, depthStop?: { count: number }): void {
  if (depth < 0) return;
  if (out.length >= limit && (!tally || tally.seen >= tally.cap)) return;
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (out.length >= limit && (!tally || tally.seen >= tally.cap)) return;
    if (skip.has(entry.name)) continue;
    if (tally) {
      if (tally.seen >= tally.cap) return;
      tally.seen += 1;
    }
    const full = join(root, entry.name);
    // A link to a folder is a folder for the reader: without the slash it looked like a
    // file, and nothing in the tree said otherwise. It is still not entered — following
    // links would turn one cycle into an endless walk.
    const folder = entry.isDirectory() || (entry.isSymbolicLink() && Boolean(statSync(full, { throwIfNoEntry: false })?.isDirectory()));
    if (out.length < limit) out.push(relPath(full) + (folder ? "/" : ""));
    if (!entry.isDirectory()) continue;
    // A folder at the last allowed level is counted, not silently dropped: the answer
    // can then say that something was too deep to look at.
    if (depth === 0) { if (depthStop) depthStop.count += 1; continue; }
    walk(full, depth - 1, out, limit, tally, skip, depthStop);
  }
}

registerTool({
  name: "repo.tree",
  description: "List the workspace as indented paths, skipping node_modules, .git, dist and release — and naming the ones it skipped. Says how many paths it left out when the list does not fit.",
  schema: { type: "object", properties: { depth: { type: "number" }, limit: { type: "number", description: "How many paths to show, 1-20000, default 2000" } } },
  danger: false,
  handler: (args) => {
    const depth = Math.min(Math.max(Number(args.depth) || 3, 1), 8);
    const limit = Math.min(Math.max(Number(args.limit) || TREE_LIMIT, 1), TREE_MAX);
    const root = resolve(toolRoot());
    const hidden = skippedFolders(root, WALK_SKIP);
    const out: string[] = [];
    // Count a bounded way past the window so the answer can say how much it left out.
    const tally = { seen: 0, cap: TREE_COUNT_CAP };
    walk(root, depth, out, limit, tally);
    const omitted = Math.max(0, tally.seen - out.length);
    const exact = tally.seen < tally.cap;
    // The same disclosure search and glob already make: a tree with no node_modules
    // in it is not a tree without dependencies, and the model has to know which.
    const notes = [
      retentionNotice({ what: "paths", retention: { kept: out.length, omitted, exact }, hint: "Raise limit, lower depth, or ask for a sub-path." }),
      hidden.length ? hidden.join(", ") + " " + (hidden.length === 1 ? "was" : "were") + " not listed (.git is never read)." : "",
    ].filter(Boolean);
    return { entries: out, truncated: omitted > 0, omitted, exact, ...(hidden.length ? { skipped_dirs: hidden } : {}), ...(notes.length ? { notice: notes.join(" ") } : {}) };
  },
});

registerTool({
  name: "repo.glob",
  description: "Find files by path pattern, newest first. A pattern with no slash matches the file name at any depth (\"*.ts\"); one with a slash matches the workspace-relative path (\"src/**/*.md\"). Skips node_modules, .git, dist and release, and says how many matches it left out.",
  schema: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Glob to match, e.g. *.ts or docs/**/*.md" },
      exclude: { type: "string", description: "Skip paths matching this glob, e.g. *.test.ts (same single-glob rule as the pattern)" },
      path: { type: "string", description: "Folder to search inside, workspace-relative; default the whole workspace" },
      limit: { type: "number", description: "How many paths to show, 1-1000, default 100" },
      all_files: { type: "boolean", description: "Include node_modules, dist and release; .git is never read" },
    },
    required: ["pattern"],
  },
  danger: false,
  handler: (args) => {
    const pattern = String(args.pattern || "").trim();
    if (!pattern) fail("pattern_required");
    if (pattern.startsWith("!")) fail("pattern_negated");
    if (pattern.includes(",")) fail("pattern_list");
    const limit = Math.min(Math.max(Number(args.limit) || GLOB_LIMIT, 1), GLOB_MAX);
    const from = safePath(args.path ?? ".", "read");
    if (!statSync(from).isDirectory()) fail("not_a_directory");
    const skip = args.all_files ? VCS_SKIP : WALK_SKIP;
    const hidden = skippedFolders(from, skip);
    const deep = { count: 0 };
    const files: string[] = [];
    // One path past the cap is enough to know the walk itself was cut short; a list
    // that merely happens to end at the cap is otherwise indistinguishable from a
    // complete one, which is how "no such file" gets asserted about a file that exists.
    walk(from, SEARCH_MAX_DEPTH, files, GLOB_SCAN_CAP + 1, undefined, skip, deep);
    const filesCapped = files.length > GLOB_SCAN_CAP;
    const scanned = filesCapped ? files.slice(0, GLOB_SCAN_CAP) : files;
    const root = resolve(toolRoot());
    const rows: Array<{ rel: string; mtimeMs: number; size: number }> = [];
    // The same exclude rule as repo.search: "everything but the tests" is one call.
    const exclude = parseInclude(args.exclude);
    if (exclude && "error" in exclude) fail(exclude.error);
    const excludePattern = exclude && "pattern" in exclude ? exclude.pattern : "";
    for (const rel of scanned) {
      if (rel.endsWith("/")) continue;
      if (!matchesGlob(rel, pattern)) continue;
      if (excludePattern && matchesGlob(rel, excludePattern)) continue;
      try {
        const info = statSync(join(root, rel));
        rows.push({ rel, mtimeMs: info.mtimeMs, size: info.size });
      } catch { /* deleted while the walk ran: not a match any more */ }
    }
    // Newest first: the file just written is the one the caller usually wants, and the
    // head window has to be the useful end. Ties fall back to the path, so the answer
    // is stable between runs. (DSH's glob is modification-time ordered for the same
    // reason; dsh-tool-fs-search README.)
    rows.sort((a, b) => b.mtimeMs - a.mtimeMs || a.rel.localeCompare(b.rel));
    const { kept, retention } = retainItems(rows, limit);
    const notes: string[] = [];
    const notice = retentionNotice({ what: "files", retention, hint: "Raise limit, narrow the pattern, or search a sub-path." });
    if (notice) notes.push(notice);
    if (filesCapped) notes.push("The walk stopped after " + GLOB_SCAN_CAP + " paths, so matches beyond it were not seen; search a sub-path to go deeper.");
    if (hidden.length) notes.push(hidden.join(", ") + " " + (hidden.length === 1 ? "was" : "were") + " not searched; pass all_files: true to include " + (hidden.length === 1 ? "it" : "them") + " (.git is never read).");
    if (deep.count) notes.push(deep.count + " folder" + (deep.count === 1 ? " is" : "s are") + " deeper than " + SEARCH_MAX_DEPTH + " levels and " + (deep.count === 1 ? "was" : "were") + " not searched; search that sub-path directly.");
    return {
      pattern,
      path: relPath(from),
      entries: kept.map((row) => row.rel),
      count: kept.length,
      total: rows.length,
      ...(hidden.length ? { skipped_dirs: hidden } : {}),
      ...(deep.count ? { depth_limited: deep.count } : {}),
      truncated: retention.omitted > 0 || filesCapped,
      omitted: retention.omitted,
      exact: retention.exact && !filesCapped,
      ...(notes.length ? { notice: notes.join(" ") } : {}),
    };
  },
});

registerTool({
  name: "repo.search",
  description: "Find text in the workspace and return file, line and the matching text. q is a literal string unless regex is true; a regex is matched line by line by a linear-time engine — alternation, groups, classes, ^ $, \\b and {m,n} work, backreferences and lookaround are refused rather than risk a hang. Ask for context lines to see the neighbours, and for blocks when several hits belong together. path searches one folder, include narrows it to one glob (\"*.ts\", \"src/**/*.md\"); when the answer stops at limit or the file list fills up, it says so and how much was not scanned.",
  schema: { type: "object", properties: { q: { type: "string" }, regex: { type: "boolean", description: "Treat q as a regular expression, matched per line: no backreferences, lookaround, named groups or \\p{...}" }, path: { type: "string", description: "Folder to search inside, workspace-relative; default the whole workspace" }, max_files: { type: "number", description: "Stop collecting files after this many, 1-20000, default 4000" }, limit: { type: "number" }, include: { type: "string", description: "Only files whose path matches this glob, e.g. *.ts or src/**/*.md (one positive glob: no negation, no comma lists)" }, exclude: { type: "string", description: "Skip files whose path matches this glob, e.g. *.test.ts (same single-glob rule as include)" }, context: { type: "number", description: "Lines around each hit, 0-3, default 0" }, blocks: { type: "boolean", description: "Merge hits that sit in one neighbourhood into a single block (needs context)" }, whole_word: { type: "boolean", description: "Only match the literal when it stands on its own (not inside a longer identifier); literal queries only" }, ignore_case: { type: "boolean", description: "Match ASCII case-insensitively; literal queries only (a regex keeps its own case rules)" }, all_files: { type: "boolean", description: "Include node_modules, dist and release; .git is never read" } }, required: ["q"] },
  danger: false,
  handler: async (args) => {
    const needle = String(args.q || "");
    if (!needle) fail("query_required");
    // A pattern is compiled once, before any file is opened: a pattern this engine
    // refuses is answered as a pattern problem, not as "nothing matched".
    let matcher: ((line: string) => boolean) | null = null;
    let regexInfo: { instructions: number; literal: boolean } | null = null;
    if (args.regex) {
      try {
        const compiled = compileLinearRegex(needle);
        matcher = (line: string) => compiled.test(line);
        regexInfo = { instructions: compiled.instructions, literal: compiled.literal };
      } catch (error) {
        if (error instanceof LinearRegexError) fail(error.code, error.message);
        throw error;
      }
    }
    // whole_word keeps "id" from matching inside "width": the literal has to stand on
    // its own, which is the difference between a useful search and a wall of noise.
    const wholeWord = args.whole_word === true && !matcher;
    // Case folding for literals: a model searching TODO should find todo, and there is
    // nothing subtle about comparing two lowercase strings. A regex keeps its own case
    // rules (lowercasing a pattern would turn \D into \d).
    const foldCase = args.ignore_case === true && !matcher;
    const needleKey = foldCase ? needle.toLowerCase() : needle;
    const lineMatches = matcher ?? (wholeWord
      ? (row: string) => hasWholeWord(foldCase ? row.toLowerCase() : row, needleKey)
      : (row: string) => (foldCase ? row.toLowerCase() : row).includes(needleKey));
    const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 500);
    const context = Math.min(Math.max(Number(args.context) || 0, 0), 3);
    const merge = Boolean(args.blocks) && context > 0;
    const include = parseInclude(args.include);
    if (include && "error" in include) fail(include.error);
    const pattern = include && "pattern" in include ? include.pattern : "";
    // "find X but not the tests" is half of every real search; exclude is the same
    // single-glob rule as include, so a wrong shape is refused the same way.
    const exclude = parseInclude(args.exclude);
    if (exclude && "error" in exclude) fail(exclude.error);
    const excludePattern = exclude && "pattern" in exclude ? exclude.pattern : "";
    const results: Array<{ rel: string; line: number; text: string; clipped?: boolean; before?: string[]; after?: string[] }> = [];
    const blocks: Array<{ rel: string; startLine: number; endLine: number; lines: Array<{ line: number; text: string; hit: boolean }>; clipped?: boolean }> = [];
    const from = safePath(args.path ?? ".", "read");
    if (!statSync(from).isDirectory()) fail("not_a_directory");
    if (args.whole_word === true && args.regex === true) fail("whole_word_literal_only");
    if (args.ignore_case === true && args.regex === true) fail("ignore_case_literal_only");
    const maxFiles = Math.min(Math.max(Number(args.max_files) || SEARCH_FILE_CAP, 1), SEARCH_FILE_MAX);
    const skip = args.all_files ? VCS_SKIP : WALK_SKIP;
    const hidden = skippedFolders(from, skip);
    const deep = { count: 0 };
    const files: string[] = [];
    walk(from, SEARCH_MAX_DEPTH, files, maxFiles, undefined, skip, deep);
    // A list that filled up is not the whole tree: searching it and saying nothing would
    // answer "not found" about files that were never opened.
    const filesCapped = files.length >= maxFiles;
    const searchable = files.filter((rel) => !rel.endsWith("/"));
    const candidates = searchable
      .filter((rel) => (pattern ? matchesGlob(rel, pattern) : true))
      .filter((rel) => (excludePattern ? !matchesGlob(rel, excludePattern) : true));
    // A search that stops at its limit is not an answer to "where is this used": say how
    // much of the tree it never looked at instead of letting the caller read the cut as
    // "there is nothing else" (the same mistake the capped listings made).
    let scanned = 0;
    let stoppedEarly = false;
    // What this search could not read. A skipped file is not a file without a match:
    // ripgrep reads a 2 MB log and finds the line, and our old loop dropped it without
    // a word, so "not found" could mean "never opened".
    const skipped = { large: 0, binary: 0, unreadable: 0 };
    for (const rel of candidates) {
      if (rel.endsWith("/")) continue;
      // Only the mode that is actually collecting decides when there is enough: asking
      // blocks for a limit in plain mode never fires, so the scan used to read every file
      // of the tree and could never admit it had stopped early.
      const enough = merge ? blocks.length >= limit : results.length >= limit;
      if (enough) { stoppedEarly = true; break; }
      const full = join(resolve(toolRoot()), rel);
      // Yield to the loop between files: the timeout timer has to be able to run.
      const info = await stat(full).catch(() => null);
      if (!info) { skipped.unreadable += 1; continue; }
      if (info.size > SEARCH_MAX_BYTES) { skipped.large += 1; continue; }
      let buffer: Buffer;
      try { buffer = await readFile(full); } catch { skipped.unreadable += 1; continue; }
      // A NUL in the head means binary: matching it as UTF-8 produces garbage rows,
      // and ripgrep does not report those matches either.
      if (buffer.subarray(0, SEARCH_BINARY_SNIFF).includes(0)) { skipped.binary += 1; continue; }
      scanned += 1;
      const text = buffer.toString("utf8");
      // A literal can be ruled out before the file is split into lines; a pattern
      // cannot, because a digit class or an anchor can match text that does not
      // contain the pattern's own characters.
      if (!matcher && !text.toLowerCase().includes(needle.toLowerCase())) continue;
      const rows = text.split(/\r?\n/);
      // A file that ends with a newline has an empty last row; it is not a line.
      if (rows.length && rows[rows.length - 1] === "") rows.pop();
      const hits: number[] = [];
      rows.forEach((row, index) => { if (lineMatches(row)) hits.push(index); });
      if (!hits.length) continue;

      if (!merge) {
        for (const index of hits) {
          if (results.length >= limit) break;
          // A preview that was cut says so, in the text and in a field: a model that
          // treats a 300-character slice as the whole line concludes the rest of the
          // code is missing and edits around a line it never saw in full.
          const preview = previewLine(rows[index], 300);
          const hit: { rel: string; line: number; text: string; clipped?: boolean; before?: string[]; after?: string[] } = {
            rel,
            line: index + 1,
            text: preview.text,
            ...(preview.clipped ? { clipped: true } : {}),
          };
          // The line alone is often not enough to decide whether it matters; a couple
          // of neighbours are what makes a result usable without opening the file.
          if (context > 0) {
            const slice = (from: number, to: number) => rows.slice(from, to).map((line) => previewLine(line, 160).text);
            hit.before = slice(Math.max(0, index - context), index);
            hit.after = slice(index + 1, Math.min(rows.length, index + 1 + context));
          }
          results.push(hit);
        }
        continue;
      }

      // Two hits in one neighbourhood are one piece of code, not two rows repeating the
      // same neighbours: merge them the way a person reads a search result.
      let current: { rel: string; startLine: number; endLine: number; lines: Array<{ line: number; text: string; hit: boolean }>; lastIndex: number; clipped?: boolean } | null = null;
      const flush = () => { if (current) { blocks.push({ rel: current.rel, startLine: current.startLine, endLine: current.endLine, lines: current.lines, ...(current.clipped ? { clipped: true } : {}) }); current = null; } };
      for (const index of hits) {
        const from = Math.max(0, index - context);
        const to = Math.min(rows.length, index + 1 + context);
        if (current && from <= current.lastIndex + 1) {
          for (let line = current.lastIndex + 1; line < to; line += 1) {
            if (current.lines.length >= 80) break;
            const preview = previewLine(rows[line], 160);
            if (preview.clipped) current.clipped = true;
            current.lines.push({ line: line + 1, text: preview.text, hit: line === index });
          }
          current.endLine = Math.max(current.endLine, to);
          current.lastIndex = Math.max(current.lastIndex, to - 1);
          continue;
        }
        if (blocks.length >= limit) break;
        flush();
        const lines: Array<{ line: number; text: string; hit: boolean }> = [];
        let clipped = false;
        for (let line = from; line < to && lines.length < 80; line += 1) {
          const preview = previewLine(rows[line], 160);
          if (preview.clipped) clipped = true;
          lines.push({ line: line + 1, text: preview.text, hit: line === index });
        }
        current = { rel, startLine: from + 1, endLine: to, lines, lastIndex: to - 1, ...(clipped ? { clipped: true } : {}) };
      }
      flush();
    }
    // How much of the tree this answer actually covers: `scanned` is files whose text was
    // read, and a scan that stopped at the limit says so rather than letting the cut read
    // as "nothing else matched".
    const notices: string[] = [];
    if (filesCapped) notices.push("The file list stopped at " + maxFiles + " paths under " + relPath(from) + ", so anything beyond it was never searched; narrow path, or raise max_files.");
    if (hidden.length) notices.push(hidden.join(", ") + " " + (hidden.length === 1 ? "was" : "were") + " not searched; pass all_files: true to include " + (hidden.length === 1 ? "it" : "them") + " (.git is never read).");
    if (deep.count) notices.push(deep.count + " folder" + (deep.count === 1 ? " is" : "s are") + " deeper than " + SEARCH_MAX_DEPTH + " levels and " + (deep.count === 1 ? "was" : "were") + " not searched; search that sub-path directly.");
    if (stoppedEarly) notices.push("The scan stopped after " + scanned + " of " + candidates.length + " matching files once " + limit + (limit === 1 ? " hit was" : " hits were") + " found, so more may exist. Narrow the query (a longer literal or a narrower include) or raise limit.");
    if (skipped.large) notices.push(skipped.large + " file" + (skipped.large === 1 ? " is" : "s are") + " larger than " + Math.round(SEARCH_MAX_BYTES / 1_000_000) + " MB and " + (skipped.large === 1 ? "was" : "were") + " not searched; open one with fs.read, or narrow path/include.");
    if (skipped.binary) notices.push(skipped.binary + " binary file" + (skipped.binary === 1 ? " was" : "s were") + " not searched (the file contains NUL bytes, so it is not text).");
    if (skipped.unreadable) notices.push(skipped.unreadable + " file" + (skipped.unreadable === 1 ? " could" : "s could") + " not be read.");
    const coverage = {
      from: relPath(from),
      scanned,
      candidates: candidates.length,
      filesCapped,
      skipped,
      ...(hidden.length ? { skipped_dirs: hidden } : {}),
      ...(deep.count ? { depth_limited: deep.count } : {}),
      truncated: stoppedEarly || filesCapped || skipped.large > 0 || skipped.unreadable > 0 || deep.count > 0,
      ...(regexInfo ? { regex: regexInfo } : {}),
      ...(notices.length ? { notice: notices.join(" ") } : {}),
    };
    if (merge) return { blocks: blocks.slice(0, limit), blockCount: blocks.length, context, merged: true, ...coverage };
    return { results, count: results.length, context, merged: false, ...coverage };
  },
});

registerTool({
  name: "repo.read",
  description: "Read a file by workspace-relative path (alias of fs.read, kept for compatibility).",
  schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  danger: false,
  handler: (args) => {
    const target = safePath(args.path, "read");
    const info = statSync(target);
    if (!info.isFile()) fail("not_a_file");
    observeVersion(target, info);
    const size = info.size;
    const bytes = readFileSync(target);
    const text = size <= READ_LIMIT ? decodeTextOrFail(bytes) : (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0) ? fail("not_text") : bytes.subarray(0, READ_LIMIT).toString("utf8"));
    return { path: relPath(target), text, truncated: size > READ_LIMIT, bytes: size };
  },
});

/* --------------------------------------------------------------- media tools */

/**
 * Optional provider wiring for the media tools. The main process configures
 * resolveProviders from the gateway's provider/cloud settings; tests configure a
 * local resolver and process runner. Without a resolver the tools remain usable
 * for metadata only and fail explicitly when describe/transcribe is requested.
 */
export type MediaToolRuntime = {
  resolveProviders?: (task: MediaTask, signal?: AbortSignal) => Promise<MediaProviderConfig[]> | MediaProviderConfig[];
  runner?: ProcessRunner;
  ffmpegPath?: string;
  ffprobePath?: string;
};

let mediaToolRuntime: MediaToolRuntime = {};
let mediaToolBridgeConfigured = false;

export function configureMediaTools(runtime: MediaToolRuntime | null = {}): void {
  mediaToolRuntime = runtime ? { ...runtime } : {};
  mediaToolBridgeConfigured = Boolean(runtime && typeof runtime.resolveProviders === "function");
}

/** True when a provider bridge was installed (used by diagnostics, not by routing). */
export function hasMediaProviderBridge(): boolean { return mediaToolBridgeConfigured; }

const MEDIA_TOOL_TIMEOUT_MS = 240_000;
const MEDIA_PROVIDER_CAP = 100;
const MEDIA_PROVIDER_MAX_RESPONSE_CHARS = 512 * 1024;
const MEDIA_VISION_CHAR_LIMIT = 16_000;

type MediaProviderError = Error & { status?: number; code?: string };

function mediaText(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function mediaNumber(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}
function mediaClampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = mediaNumber(value);
  return n === undefined ? fallback : Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * Build ordered MediaProviderConfig candidates from the gateway's admin payloads.
 * Payloads are the /admin/cloud and /admin/providers responses (snake_case);
 * camelCase aliases are accepted so other callers/tests can use either shape.
 * Vision accepts every configured dialect; audio transcription only selects
 * OpenAI-compatible profiles because it posts multipart to /audio/transcriptions.
 */
export function mediaProvidersFromGateway(cloud: unknown, rows: unknown): MediaProviderConfig[] {
  const cloudRow = cloud && typeof cloud === "object" && !Array.isArray(cloud) ? cloud as Record<string, unknown> : null;
  const profiles = Array.isArray(rows)
    ? rows.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object" && !Array.isArray(row)))
    : [];
  const candidates: MediaProviderConfig[] = [];
  const seen = new Set<string>();
  const add = (row: Record<string, unknown> | null, modelValue: string): void => {
    if (!row || candidates.length >= MEDIA_PROVIDER_CAP || !modelValue) return;
    const baseUrl = mediaText(row.base_url ?? row.baseUrl, 400);
    if (!baseUrl) return;
    const kind = normalizeKind(row.kind);
    const apiKey = mediaText(row.api_key ?? row.apiKey, 2000);
    const dedupe = [kind, baseUrl, modelValue, apiKey ? "keyed:" + apiKey : "keyless"].join("|");
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    const group = mediaText(row.id, 80) || (row === cloudRow ? "active" : kind);
    const model = mediaText(modelValue, 200);
    if (!model) return;
    const tasks: MediaTask[] = kind === "openai" ? ["vision", "audio"] : ["vision"];
    const agentId = mediaText(row.agent_id ?? row.agentId, 120);
    const maxTokens = mediaNumber(row.max_tokens ?? row.maxTokens);
    const candidate: MediaProviderConfig = {
      id: group + ":" + model,
      kind,
      baseUrl,
      apiKey,
      model,
      tasks,
      enabled: true,
    };
    if (agentId) candidate.agentId = agentId;
    if (maxTokens !== undefined && maxTokens > 0) candidate.maxTokens = Math.min(200_000, Math.round(maxTokens));
    if (kind === "ollama" || isLoopbackUrl(baseUrl)) candidate.apiKeyOptional = true;
    candidates.push(candidate);
  };
  if (cloudRow) add(cloudRow, mediaText(cloudRow.model, 200));
  for (const row of profiles) {
    const models = Array.isArray(row.models)
      ? row.models.map((item) => mediaText(item, 200)).filter(Boolean)
      : [];
    add(row, models[0] || mediaText(row.model, 200));
  }
  for (const row of profiles) {
    const models = Array.isArray(row.models)
      ? row.models.map((item) => mediaText(item, 200)).filter(Boolean)
      : [];
    for (const model of models.slice(1)) add(row, model);
  }
  return candidates;
}

function mediaProviderSupportsTask(provider: MediaProviderConfig, task: MediaTask): boolean {
  if (Array.isArray(provider.tasks)) return provider.tasks.includes(task);
  if (typeof provider.task === "string") return provider.task === task;
  return provider.kind === task;
}

function mediaProviderReady(provider: MediaProviderConfig, task: MediaTask): boolean {
  if (!provider || provider.enabled === false || !mediaProviderSupportsTask(provider, task)) return false;
  if (!mediaText(provider.baseUrl) || !mediaText(provider.model)) return false;
  if (task === "audio" && normalizeKind(provider.kind) !== "openai") return false;
  if (!mediaText(provider.apiKey) && provider.apiKeyOptional !== true) return false;
  return true;
}

function mediaAllowedRoots(): string[] {
  return [toolRoot(), ...listGrants().map((grant) => grant.path)];
}

async function resolveMediaProviders(task: MediaTask, signal?: AbortSignal): Promise<MediaProviderConfig[]> {
  const resolver = mediaToolRuntime.resolveProviders;
  if (typeof resolver !== "function") return [];
  if (signal?.aborted) fail("aborted", "The media operation was aborted.");
  let raw: unknown;
  try {
    raw = await resolver(task, signal);
  } catch (error) {
    if (signal?.aborted) fail("aborted", "The media operation was aborted.");
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 240);
    fail("media_provider_lookup_failed", "Could not load media provider settings: " + message);
  }
  if (signal?.aborted) fail("aborted", "The media operation was aborted.");
  return Array.isArray(raw)
    ? raw.filter((item): item is MediaProviderConfig => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    : [];
}

async function requireMediaProviders(task: MediaTask, signal?: AbortSignal): Promise<MediaProviderConfig[]> {
  const all = await resolveMediaProviders(task, signal);
  const usable = all.filter((provider) => mediaProviderReady(provider, task));
  if (usable.length) return usable;
  if (task === "vision") {
    const detail = all.length
      ? "Configured profiles were found, but none has a usable base URL, model and API key (a key is optional for loopback/Ollama)."
      : "No vision provider profile is configured or reachable.";
    fail("no_vision_provider", "No vision provider is available. " + detail + " Call without describe: true for metadata only.");
  }
  const detail = all.length
    ? "Configured profiles were found, but none is an OpenAI-compatible profile with a usable base URL, model and API key."
    : "No audio transcription provider profile is configured or reachable.";
  fail("no_transcriber", "No audio transcriber is available. " + detail + " Call without transcribe: true for metadata only.");
}

function providerRouteError(route: ProviderRouteFailure): MediaProviderError {
  const error = new Error(route.message) as MediaProviderError;
  if (route.classification === "aborted") { error.name = "AbortError"; error.code = "ABORT_ERR"; return error; }
  if (route.classification === "timeout") { error.name = "TimeoutError"; error.code = "ETIMEDOUT"; return error; }
  if (route.classification === "network") { error.code = "ECONNREFUSED"; return error; }
  const lastStatus = [...route.attempts].reverse().find((item) => typeof item.status === "number")?.status;
  const mapped = route.classification === "auth" ? 401
    : route.classification === "rate_limit" ? 429
    : route.classification === "request" ? 400
    : route.classification === "server" ? 502
    : undefined;
  const status = lastStatus ?? mapped;
  if (status !== undefined) error.status = status;
  return error;
}

function normalizeProviderError(error: unknown): Error {
  if (!(error instanceof Error)) return new Error(String(error).slice(0, 300));
  if (typeof (error as MediaProviderError).status === "number") return error;
  const raw = error.message || "";
  if (raw.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const next = new Error(typeof parsed.message === "string" && parsed.message ? parsed.message : raw) as MediaProviderError;
        const status = mediaNumber(parsed.status);
        if (status !== undefined) next.status = status;
        if (typeof parsed.code === "string" && parsed.code) next.code = parsed.code;
        if (error.name && error.name !== "Error") next.name = error.name;
        return next;
      }
    } catch { /* not a JSON provider error */ }
  }
  return error;
}

const MEDIA_VISION_SYSTEM_PROMPT = "You extract factual visual evidence from supplied media. Describe only what is directly visible. Never invent unseen details, identities, sounds or events. Be concise.";

async function executeVisionRequest(
  context: MediaProviderExecuteContext,
  request: { prompt: string; images: Array<{ mime: string; data: string }> },
): Promise<string> {
  let text = "";
  try {
    await streamProvider({
      kind: normalizeKind(context.provider.kind),
      baseUrl: String(context.provider.baseUrl || ""),
      apiKey: String(context.provider.apiKey || ""),
      model: context.model,
      agentId: mediaText(context.provider.agentId, 120),
    }, [
      { role: "system", content: MEDIA_VISION_SYSTEM_PROMPT },
      { role: "user", content: request.prompt, images: request.images },
    ], context.signal, (delta) => {
      const piece = delta.choices?.[0]?.delta?.content;
      if (typeof piece === "string" && piece && text.length < MEDIA_VISION_CHAR_LIMIT) {
        text += piece.slice(0, MEDIA_VISION_CHAR_LIMIT - text.length);
      }
    });
  } catch (error) {
    throw normalizeProviderError(error);
  }
  return text.trim();
}

function mediaFocusClause(focus?: string): string {
  return focus ? " Additional focus requested by the caller: " + focus : "";
}

async function describeImageThroughProviders(
  input: ImageDescribeInput,
  providers: MediaProviderConfig[],
  focus?: string,
): Promise<{ text: string }> {
  const data = await readFile(input.path);
  if (!data.length) throw new Error("Image file is empty; nothing was sent to the vision provider.");
  if (data.length > MEDIA_LIMITS.imageBytes) throw new Error("Image exceeds the " + MEDIA_LIMITS.imageBytes + " byte media limit.");
  const route = await routeMediaProvider<string>({
    task: "vision",
    providers,
    signal: input.signal,
    timeoutMs: MEDIA_LIMITS.providerTimeoutMs,
    execute: (context) => executeVisionRequest(context, {
      prompt: "Describe the attached image concisely and factually. Include visible text, main subjects, layout and colours when relevant. Do not guess unseen details." + mediaFocusClause(focus),
      images: [{ mime: input.mime, data: data.toString("base64") }],
    }),
  });
  if (!route.ok) throw providerRouteError(route);
  return { text: route.result };
}

async function describeVideoFramesThroughProviders(
  input: DescribeFramesInput,
  providers: MediaProviderConfig[],
  focus?: string,
): Promise<{ summary: string }> {
  const frames = input.frames.slice(0, MEDIA_LIMITS.maxVideoFrames);
  if (!frames.length) throw new Error("No sampled frames were available for vision description.");
  const images = frames.map((frame) => {
    if (frame.data.length > MEDIA_LIMITS.frameBytes) throw new Error("A sampled frame exceeds the " + MEDIA_LIMITS.frameBytes + " byte frame limit.");
    return { mime: frame.mime, data: Buffer.from(frame.data).toString("base64") };
  });
  const timestamps = frames.map((frame) => frame.timestampSeconds + "s").join(", ");
  const route = await routeMediaProvider<string>({
    task: "vision",
    providers,
    signal: input.signal,
    timeoutMs: MEDIA_LIMITS.providerTimeoutMs,
    execute: (context) => executeVisionRequest(context, {
      prompt: "These " + frames.length + " images are frames sampled from a " + input.durationSeconds + "s video at timestamps " + timestamps + ". Describe only what is visible across these sampled frames, referring to timestamps when helpful. Do not infer motion, sound or events not shown." + mediaFocusClause(focus),
      images,
    }),
  });
  if (!route.ok) throw providerRouteError(route);
  return { summary: route.result };
}

function audioTranscriptionEndpoint(base: string): string {
  const root = String(base || "").trim().replace(/\/+$/, "");
  if (!root) throw new Error("Audio provider base URL is missing.");
  if (root.endsWith("/audio/transcriptions")) return root;
  if (/\/v\d+(?:[a-z]+)?(?:\/[^/]+)*$/i.test(root)) return root + "/audio/transcriptions";
  return root + "/v1/audio/transcriptions";
}

async function readBoundedResponseText(response: Response, limit: number): Promise<string> {
  if (!response.body) return (await response.text()).slice(0, limit);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value || !part.value.length) continue;
      const remaining = limit - total;
      if (remaining <= 0) { try { await reader.cancel(); } catch { /* already closed */ } break; }
      const slice = part.value.length > remaining ? part.value.subarray(0, remaining) : part.value;
      chunks.push(Buffer.from(slice));
      total += slice.length;
      if (total >= limit) { try { await reader.cancel(); } catch { /* already closed */ } break; }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function executeAudioTranscription(context: MediaProviderExecuteContext, input: TranscribeInput): Promise<TranscribeResult> {
  const kind = normalizeKind(context.provider.kind);
  if (kind !== "openai") {
    const error = new Error("Provider " + context.provider.id + " (" + kind + ") does not expose OpenAI-compatible audio transcription.") as MediaProviderError;
    error.status = 400;
    throw error;
  }
  const apiKey = mediaText(context.provider.apiKey, 2000);
  const url = audioTranscriptionEndpoint(String(context.provider.baseUrl || ""));
  assertSafeSecretUrl(url, [apiKey]);
  const buffer = await readFile(input.path);
  if (buffer.length > MEDIA_LIMITS.audioBytes) {
    const error = new Error("Audio file exceeds the " + MEDIA_LIMITS.audioBytes + " byte transcription limit.") as MediaProviderError;
    error.status = 413;
    throw error;
  }
  const form = new FormData();
  form.append("model", context.model);
  form.append("file", new Blob([buffer], { type: input.mime }), basename(input.path));
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = "Bearer " + apiKey;
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers, body: form, signal: context.signal });
  } catch (error) {
    throw normalizeProviderError(error);
  }
  const payloadText = await readBoundedResponseText(response, MEDIA_PROVIDER_MAX_RESPONSE_CHARS);
  if (!response.ok) {
    let detail = payloadText.trim();
    let code = "";
    try {
      const parsed = JSON.parse(payloadText) as Record<string, unknown>;
      const nested = parsed && typeof parsed.error === "object" && parsed.error !== null ? parsed.error as Record<string, unknown> : parsed;
      if (typeof nested.message === "string" && nested.message.trim()) detail = nested.message.trim();
      if (typeof nested.code === "string") code = nested.code;
      else if (typeof nested.type === "string") code = nested.type;
    } catch { /* plain text error body */ }
    const error = new Error("Audio provider returned HTTP " + response.status + (detail ? ": " + detail.slice(0, 240) : "")) as MediaProviderError;
    error.status = response.status;
    if (code) error.code = code.slice(0, 80);
    throw error;
  }
  if (!payloadText.trim()) return "";
  let parsed: Record<string, unknown> | null = null;
  try {
    const value = JSON.parse(payloadText) as unknown;
    parsed = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { /* plain-text transcript */ }
  if (!parsed) return payloadText.trim().slice(0, 100_000);
  const result: { text?: string; transcript?: string; language?: string; segments?: Array<{ startSeconds: number; endSeconds?: number; text: string }> } = {};
  const text = typeof parsed.text === "string" ? parsed.text : typeof parsed.transcript === "string" ? parsed.transcript : "";
  if (text.trim()) result.text = text.slice(0, 100_000);
  if (typeof parsed.language === "string" && parsed.language.trim()) result.language = parsed.language.trim().slice(0, 40);
  if (Array.isArray(parsed.segments)) {
    const segments: Array<{ startSeconds: number; endSeconds?: number; text: string }> = [];
    for (const raw of parsed.segments.slice(0, 256)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const row = raw as Record<string, unknown>;
      const start = mediaNumber(row.startSeconds ?? row.start);
      const end = mediaNumber(row.endSeconds ?? row.end);
      const segmentText = typeof row.text === "string" ? row.text.trim().slice(0, 2000) : "";
      if (!segmentText || start === undefined || start < 0) continue;
      const segment: { startSeconds: number; endSeconds?: number; text: string } = { startSeconds: start, text: segmentText };
      if (end !== undefined && end >= start) segment.endSeconds = end;
      segments.push(segment);
    }
    if (segments.length) result.segments = segments;
  }
  return result.text || result.segments ? result : "";
}

async function transcribeAudioThroughProviders(input: TranscribeInput, providers: MediaProviderConfig[]): Promise<TranscribeResult> {
  const route = await routeMediaProvider<TranscribeResult>({
    task: "audio",
    providers,
    signal: input.signal,
    timeoutMs: MEDIA_LIMITS.providerTimeoutMs,
    execute: (context) => executeAudioTranscription(context, input),
  });
  if (!route.ok) throw providerRouteError(route);
  return route.result;
}

function compactMediaEvidence(evidence: Parameters<typeof formatEvidenceForModel>[0]): Record<string, unknown> {
  const parsed = JSON.parse(formatEvidenceForModel(evidence)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Media evidence formatter returned a non-object payload.");
  return parsed as Record<string, unknown>;
}

function mediaToolFailure(error: unknown, signal?: AbortSignal): never {
  if (error instanceof ToolFailure) throw error;
  if (signal?.aborted || (error instanceof MediaLensError && error.code === "aborted")) fail("aborted", "The media operation was aborted.");
  if (error instanceof MediaLensError) {
    const last = Array.isArray(error.attempts) ? error.attempts.slice(-3).map((item) => [item.stage, item.tool, item.code].filter(Boolean).join("/")).join(", ") : "";
    fail(error.code, error.message + (last ? " Attempts: " + last : ""));
  }
  throw error;
}

async function runMediaTool(signal: AbortSignal | undefined, work: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown>> {
  try {
    return await work();
  } catch (error) {
    mediaToolFailure(error, signal);
  }
}

registerTool({
  name: "media.read_image",
  description: "Read bounded evidence from an image in the workspace (or an access-granted folder): mime, dimensions, bytes, attempts and failures, returned as compact JSON with no base64. Metadata uses header sniffing with an ffprobe fallback. Set describe: true to send the image to a configured vision provider for a factual description; that fails with no_vision_provider when no usable provider exists and never invents a description.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path inside the workspace / an access-granted folder." },
      describe: { type: "boolean", description: "Also ask a configured vision provider to describe the image (default false: metadata only)." },
      prompt: { type: "string", description: "Optional extra focus for the vision description (max 1000 chars)." },
    },
    required: ["path"],
  },
  danger: false,
  timeoutMs: MEDIA_TOOL_TIMEOUT_MS,
  handler: (args, context) => runMediaTool(context?.signal, async () => {
    const target = safePath(args.path, "read");
    const describe = args.describe === true;
    const focus = mediaText(args.prompt, 1000);
    const providers = describe ? await requireMediaProviders("vision", context?.signal) : [];
    const evidence = await readImageEvidence(target, {
      allowedRoots: mediaAllowedRoots(),
      signal: context?.signal,
      runner: mediaToolRuntime.runner,
      ffprobePath: mediaToolRuntime.ffprobePath,
      ...(describe ? { describe: (input) => describeImageThroughProviders(input, providers, focus || undefined) } : {}),
    });
    return compactMediaEvidence(evidence);
  }),
});

registerTool({
  name: "media.read_video",
  description: "Read bounded evidence from a video in the workspace (or an access-granted folder): ffprobe metadata, up to max_frames (1-12, default 6) JPEG frame samples with timestamps, attempts and failures, returned as compact JSON. Requires ffmpeg and ffprobe. Frames stay in memory and are never inlined as base64 or written as temp files. Set describe: true to send sampled frames to a configured vision provider; that fails with no_vision_provider when no usable provider exists.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path inside the workspace / an access-granted folder." },
      describe: { type: "boolean", description: "Also ask a configured vision provider to describe the sampled frames (default false)." },
      max_frames: { type: "number", description: "Number of frames to sample, 1-12 (default 6)." },
      timestamps: { type: "array", items: { type: "number" }, maxItems: 12, description: "Optional specific timestamps in seconds to sample instead of evenly spaced frames." },
      prompt: { type: "string", description: "Optional extra focus for the vision description (max 1000 chars)." },
    },
    required: ["path"],
  },
  danger: false,
  timeoutMs: MEDIA_TOOL_TIMEOUT_MS,
  handler: (args, context) => runMediaTool(context?.signal, async () => {
    const target = safePath(args.path, "read");
    const describe = args.describe === true;
    const focus = mediaText(args.prompt, 1000);
    const maxFrames = mediaClampInt(args.max_frames, MEDIA_LIMITS.videoFrames, 1, MEDIA_LIMITS.maxVideoFrames);
    const timestamps = Array.isArray(args.timestamps)
      ? args.timestamps.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0).slice(0, MEDIA_LIMITS.maxVideoFrames)
      : [];
    const providers = describe ? await requireMediaProviders("vision", context?.signal) : [];
    const evidence = await readVideoEvidence(target, {
      allowedRoots: mediaAllowedRoots(),
      signal: context?.signal,
      runner: mediaToolRuntime.runner,
      ffmpegPath: mediaToolRuntime.ffmpegPath,
      ffprobePath: mediaToolRuntime.ffprobePath,
      maxFrames,
      ...(timestamps.length ? { frameTimestampsSeconds: timestamps } : {}),
      includeFrameData: false,
      ...(describe ? { describeFrames: (input) => describeVideoFramesThroughProviders(input, providers, focus || undefined) } : {}),
    });
    return compactMediaEvidence(evidence);
  }),
});

registerTool({
  name: "media.read_audio",
  description: "Read audio metadata via ffprobe (duration, streams, bytes) as compact JSON. Metadata-only by default. Set transcribe: true to upload the audio file to a configured OpenAI-compatible provider's /audio/transcriptions endpoint; that fails with no_transcriber when no usable provider is configured and never invents a transcript.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path inside the workspace / an access-granted folder." },
      transcribe: { type: "boolean", description: "Also transcribe through a configured OpenAI-compatible provider (default false: metadata only)." },
    },
    required: ["path"],
  },
  danger: false,
  timeoutMs: MEDIA_TOOL_TIMEOUT_MS,
  handler: (args, context) => runMediaTool(context?.signal, async () => {
    const target = safePath(args.path, "read");
    const transcribe = args.transcribe === true;
    const providers = transcribe ? await requireMediaProviders("audio", context?.signal) : [];
    const options: AudioEvidenceOptions = {
      allowedRoots: mediaAllowedRoots(),
      signal: context?.signal,
      runner: mediaToolRuntime.runner,
      ffprobePath: mediaToolRuntime.ffprobePath,
      metadataOnly: !transcribe,
    };
    if (transcribe) options.transcribe = (input) => transcribeAudioThroughProviders(input, providers);
    const evidence = await readAudioEvidence(target, options);
    return compactMediaEvidence(evidence);
  }),
});

/* ----------------------------------------------- office preview */

/** Expanded preview input limit (the core keeps its own 25 MB default for other callers). */
export const OFFICE_PREVIEW_MAX_BYTES = 50 * 1024 * 1024;

/** Folders the preview may read: the workspace root plus every access-granted folder. */
export function officeAllowedRoots(): string[] {
  return [toolRoot(), ...listGrants().map((grant) => grant.path)];
}

/** Write grants only: a read-only grant must never authorize creating or overwriting files. */
export function officeWriteAllowedRoots(): string[] {
  return [toolRoot(), ...listGrants().filter((grant) => grant.mode === "write").map((grant) => grant.path)];
}

function officePreviewFailure(code: OfficeErrorCode, message: string): OfficePreviewFailure {
  const safe = String(message).slice(0, 300);
  return { ok: false, kind: "error", code, error: code, message: safe };
}

/**
 * Resolve a workspace-relative or absolute path with the same root policy as
 * safePath, then run the bounded read-only Office preview. Never throws: every
 * failure (bad argument, outside root, corrupt archive, macros) is a value.
 */
export async function previewOfficePath(rawPath: unknown): Promise<OfficePreview> {
  const value = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!value) return officePreviewFailure("OFFICE_INVALID_ARGUMENT", "path must be a non-empty string");
  if (value.includes("\0")) return officePreviewFailure("OFFICE_INVALID_ARGUMENT", "path must not contain NUL characters");
  const root = realLocation(resolve(toolRoot()));
  const target = isAbsolute(value) ? resolve(value) : resolve(root, value);
  try {
    return await previewOfficeFile(target, { allowedRoots: officeAllowedRoots(), maxBytes: OFFICE_PREVIEW_MAX_BYTES });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return officePreviewFailure("OFFICE_INTERNAL", "Office preview failed: " + detail.slice(0, 160));
  }
}

registerTool({
  name: "office.preview",
  description: "Read-only text preview of a .docx, .pptx or .xlsx file inside the workspace (or an access-granted folder), returned as JSON. Success: {ok:true, kind:'docx', paragraphs, truncated, text} / {ok:true, kind:'pptx', slides:[{index,texts}], truncated, text} / {ok:true, kind:'xlsx', sheets:[{name,rows,truncated}], truncated, text}. Failure: {ok:false, kind:'error', code, error, message} with codes such as OFFICE_OUTSIDE_ROOT, OFFICE_NOT_FOUND, OFFICE_UNSUPPORTED_EXTENSION (macro-enabled files are rejected), OFFICE_TOO_LARGE, OFFICE_INVALID_ZIP. No macros are executed and no network is used.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path to a .docx, .pptx or .xlsx file inside the workspace / an access-granted folder." },
    },
    required: ["path"],
  },
  danger: false,
  handler: (args) => previewOfficePath(args.path),
});

/* ----------------------------------------------- office create */

function officeWriteFailure(code: OfficeWriteFailure["code"], message: string): OfficeWriteFailure {
  return { ok: false, code, message: String(message).slice(0, 300) };
}

/** Resolve a workspace-relative or absolute write target with the preview's root policy. Never throws. */
export function resolveOfficeWritePath(rawPath: unknown): { ok: true; path: string } | OfficeWriteFailure {
  const value = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!value) return officeWriteFailure("OFFICE_INVALID_ARGUMENT", "path must be a non-empty string");
  if (value.includes("\0")) return officeWriteFailure("OFFICE_INVALID_ARGUMENT", "path must not contain NUL characters");
  const root = resolve(toolRoot());
  return { ok: true, path: isAbsolute(value) ? resolve(value) : resolve(root, value) };
}

async function runOfficeWrite<T>(work: () => Promise<T>): Promise<T | OfficeWriteFailure> {
  try {
    return await work();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return officeWriteFailure("OFFICE_INTERNAL", "Office write failed: " + detail.slice(0, 160));
  }
}

registerTool({
  name: "office.create_docx",
  description: "Create a .docx Word document inside the workspace or an access-granted folder. Returns typed JSON {ok:true, path, bytes, paragraphs} or {ok:false, code, message}. Existing files are refused unless overwrite is true; no macros are executed and no network is used.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path to the output .docx file inside the workspace / an access-granted folder. Its parent directory must exist." },
      title: { type: "string", maxLength: OFFICE_WRITE_LIMITS.titleChars, description: "Optional document title." },
      paragraphs: { type: "array", maxItems: OFFICE_WRITE_LIMITS.docxParagraphs, items: { type: "string", maxLength: OFFICE_WRITE_LIMITS.paragraphChars }, description: "Paragraph texts; at least one paragraph or a title is required (the title counts toward the 1000-paragraph limit)." },
      overwrite: { type: "boolean", description: "Replace an existing file (default false)." },
    },
    required: ["path", "paragraphs"],
  },
  danger: true,
  handler: async (args) => {
    const target = resolveOfficeWritePath(args.path);
    if (!target.ok) return target;
    return await runOfficeWrite(() => createDocx(
      { title: args.title as string | undefined, paragraphs: args.paragraphs as string[] },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: args.overwrite as boolean | undefined },
    ));
  },
});

registerTool({
  name: "office.create_pptx",
  description: "Create a .pptx PowerPoint deck inside the workspace or an access-granted folder. Returns typed JSON {ok:true, path, bytes, slides} or {ok:false, code, message}. Each slide is {title, bullets?, notes?}; existing files are refused unless overwrite is true.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path to the output .pptx file inside the workspace / an access-granted folder. Its parent directory must exist." },
      title: { type: "string", maxLength: OFFICE_WRITE_LIMITS.titleChars, description: "Optional deck title." },
      slides: {
        type: "array",
        minItems: 1,
        maxItems: OFFICE_WRITE_LIMITS.pptxSlides,
        description: "Slides in order (1-60).",
        items: {
          type: "object",
          properties: {
            title: { type: "string", maxLength: OFFICE_WRITE_LIMITS.pptxTextChars, description: "Slide title (non-empty)." },
            bullets: { type: "array", maxItems: OFFICE_WRITE_LIMITS.pptxTextsPerSlide - 1, items: { type: "string", maxLength: OFFICE_WRITE_LIMITS.pptxTextChars }, description: "Up to 99 bullet texts." },
            notes: { type: "array", maxItems: OFFICE_WRITE_LIMITS.pptxTextsPerSlide, items: { type: "string", maxLength: OFFICE_WRITE_LIMITS.pptxTextChars }, description: "Up to 100 speaker-note lines." },
          },
          required: ["title"],
        },
      },
      overwrite: { type: "boolean", description: "Replace an existing file (default false)." },
    },
    required: ["path", "slides"],
  },
  danger: true,
  handler: async (args) => {
    const target = resolveOfficeWritePath(args.path);
    if (!target.ok) return target;
    return await runOfficeWrite(() => createPptx(
      { title: args.title as string | undefined, slides: args.slides as Array<{ title: string; bullets?: string[]; notes?: string[] }> },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: args.overwrite as boolean | undefined },
    ));
  },
});

registerTool({
  name: "office.create_xlsx",
  description: "Create a .xlsx Excel workbook inside the workspace or an access-granted folder. Returns typed JSON {ok:true, path, bytes, sheets} or {ok:false, code, message}. Each sheet is {name, rows:string[][]}; sheet names are sanitized and de-duplicated; existing files are refused unless overwrite is true.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Workspace-relative or absolute path to the output .xlsx file inside the workspace / an access-granted folder. Its parent directory must exist." },
      title: { type: "string", maxLength: OFFICE_WRITE_LIMITS.titleChars, description: "Optional workbook title." },
      sheets: {
        type: "array",
        minItems: 1,
        maxItems: OFFICE_WRITE_LIMITS.xlsxSheets,
        description: "Sheets in order (1-20); each has up to 200 rows of up to 50 string cells (500 chars each).",
        items: {
          type: "object",
          properties: {
            name: { type: "string", maxLength: OFFICE_WRITE_LIMITS.xlsxSheetNameChars, description: "Sheet name (sanitized and made unique by the writer)." },
            rows: {
              type: "array",
              maxItems: OFFICE_WRITE_LIMITS.xlsxRows,
              items: { type: "array", maxItems: OFFICE_WRITE_LIMITS.xlsxColumns, items: { type: "string", maxLength: OFFICE_WRITE_LIMITS.xlsxCellChars } },
            },
          },
          required: ["name", "rows"],
        },
      },
      overwrite: { type: "boolean", description: "Replace an existing file (default false)." },
    },
    required: ["path", "sheets"],
  },
  danger: true,
  handler: async (args) => {
    const target = resolveOfficeWritePath(args.path);
    if (!target.ok) return target;
    return await runOfficeWrite(() => createXlsx(
      { title: args.title as string | undefined, sheets: args.sheets as Array<{ name: string; rows: string[][] }> },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: args.overwrite as boolean | undefined },
    ));
  },
});

/* ----------------------------------------------- Windows computer use */

/** Runner/screenshot folder wiring for the desktop tools; tests inject a fake runner. */
export type ComputerUseRuntime = { runner?: PowerShellRunner; screenshotDir?: string };
let computerUseRuntime: ComputerUseRuntime = { runner: defaultPowerShellRunner, screenshotDir: "" };

/** Wire the computer-use tools to the app's runner and screenshots folder. */
export function configureComputerUseTools(runtime: ComputerUseRuntime | null = {}): void {
  computerUseRuntime = {
    runner: runtime?.runner ?? defaultPowerShellRunner,
    screenshotDir: typeof runtime?.screenshotDir === "string" ? runtime.screenshotDir : "",
  };
}

function currentComputerUseRunner(): PowerShellRunner {
  return computerUseRuntime.runner ?? defaultPowerShellRunner;
}

function currentComputerUseScreenshotRoots(): string[] {
  return [tmpdir(), ...(computerUseRuntime.screenshotDir ? [computerUseRuntime.screenshotDir] : []), toolRoot()];
}

export type ComputerUsePathCheck = { ok: true; path: string } | { ok: false; error: { code: "invalid_argument"; message: string } };

function withinRealRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

/**
 * Resolve a caller-supplied screenshot path against the temp directory, the
 * app's screenshots folder and the workspace. The nearest existing ancestor is
 * resolved too, so a symlink or junction cannot point a capture outside them.
 */
export function validateComputerUseScreenshotPath(rawPath: unknown, allowedRoots: readonly string[]): ComputerUsePathCheck {
  const invalid = (message: string): ComputerUsePathCheck => ({ ok: false, error: { code: "invalid_argument", message } });
  if (typeof rawPath !== "string" || !rawPath.trim() || rawPath.length > 4096 || rawPath.includes("\0")) {
    return invalid("path must be a non-empty string of at most 4096 characters ending in .png");
  }
  let candidate: string;
  try { candidate = resolve(rawPath); } catch { return invalid("path is not a valid file path"); }
  if (extname(candidate).toLowerCase() !== ".png") return invalid("screenshot path must end in .png");
  const target = realLocation(candidate);
  const permitted = Array.isArray(allowedRoots) && allowedRoots.some((root) => {
    if (typeof root !== "string" || !root.trim()) return false;
    try { return withinRealRoot(realLocation(resolve(root)), target); } catch { return false; }
  });
  if (!permitted) return invalid("screenshot path must be inside the temp directory, the app screenshots folder, or the workspace");
  return { ok: true, path: candidate };
}

registerTool({
  name: "computer.list_windows",
  description: "List visible top-level windows on this Windows desktop (up to 100), including title, process name, pid, bounds and minimized state. Read-only; returns compact JSON {ok:true, windows:[...]} or {ok:false, error:{code, message}}.",
  schema: { type: "object", properties: {
      processName: { type: "string", maxLength: 128, description: "Optional case-insensitive process-name substring filter (for example chrome or notepad)." },
    } },
  danger: false,
  handler: (args) => listWindows({ runner: currentComputerUseRunner(), ...(typeof args.processName === "string" ? { processName: args.processName } : {}) }),
});

registerTool({
  name: "computer.get_ui_outline",
  description: "Read the Windows UI Automation outline of the foreground window or a matching top-level window (up to 500 nodes and depth 12). Read-only; returns compact JSON {ok:true, windowTitle, nodes, text} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      windowTitle: { type: "string", maxLength: 512, description: "Optional full or partial top-level window title; ignored when windowHandle is set; omit both to read the foreground window." },
      windowHandle: { type: "integer", minimum: 1, maximum: 4294967295, description: "Optional native window handle from computer.list_windows; takes precedence over windowTitle." },
      maxNodes: { type: "integer", minimum: 1, maximum: MAX_OUTLINE_NODES, description: "Maximum number of UI nodes to return (1-500, default 200)." },
    },
  },
  danger: false,
  handler: (args) => {
    const options: UiOutlineOptions = { runner: currentComputerUseRunner() };
    if (args.windowTitle !== undefined) options.windowTitle = args.windowTitle as string;
    if (args.windowHandle !== undefined) options.windowHandle = args.windowHandle as number;
    if (args.maxNodes !== undefined) options.maxNodes = args.maxNodes as number;
    return getUiOutline(options);
  },
});

registerTool({
  name: "computer.get_element",
  description: "Read a UIA element in a window by name: control type, automationId, processId, bounds, enabled/offscreen flags, ValuePattern value/isReadOnly (password fields are redacted and report isPassword), HelpText helpText, acceleratorKey/itemStatus/isRequiredForForm/isKeyboardFocusable/hasKeyboardFocus, TextPattern text/selection (truncated, password-skipped), TogglePattern toggleState, SelectionItemPattern isSelected and RangeValuePattern rangeValue/rangeMinimum/rangeMaximum when supported. Read-only; no mouse movement or focus change. Returns compact JSON or {ok:false, error:{code,message}}.",
  schema: {
    type: "object",
    properties: {
      windowTitle: { type: "string", maxLength: 512, description: "Top-level window title (exact or partial match). Ignored when windowHandle is set; omit both to use the foreground window." },
      windowHandle: { type: "integer", minimum: 1, maximum: 4294967295, description: "Optional native window handle from computer.list_windows; takes precedence over windowTitle." },
      elementName: { type: "string", minLength: 1, maxLength: 512, description: "Accessible name (UIA Name) of the enabled element. Provide elementName or automationId." },
      automationId: { type: "string", minLength: 1, maxLength: 256, description: "Optional UIA AutomationId; matches when elementName is omitted or combined with it." },
      controlType: { type: "string", maxLength: 64, description: "Optional UIA control type such as Button, Edit, CheckBox." },
      index: { type: "integer", minimum: 0, maximum: 99, description: "Zero-based match index when several enabled controls share the name/automationId (default 0)." },
    },
  },
  danger: false,
  handler: (args) => {
    const options: GetElementOptions = { runner: currentComputerUseRunner() };
    if (typeof args.elementName === "string") options.elementName = args.elementName;
    if (typeof args.automationId === "string") options.automationId = args.automationId;
    if (typeof args.windowTitle === "string") options.windowTitle = args.windowTitle;
    if (typeof args.windowHandle === "number") options.windowHandle = args.windowHandle;
    if (typeof args.controlType === "string") options.controlType = args.controlType;
    if (typeof args.index === "number") options.index = args.index;
    return getElement(options);
  },
});

registerTool({
  name: "computer.screenshot",
  description: "Capture the primary display, a selected display, or one window (windowHandle from computer.list_windows) to a PNG file. Window capture uses PrintWindow and does not need the window in front. Requires approval because it reads the screen and writes a file. Optional path must end in .png and stay inside the temp directory, the app screenshots folder, or the workspace; returns compact JSON {ok:true, path, width, height} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", maxLength: 4096, description: "Optional output .png path inside the temp directory, the app screenshots folder, or the workspace. Its parent folder must exist." },
      display: { description: "Display to capture: \"primary\" (default) or an integer 0-31.", anyOf: [{ type: "integer", minimum: 0, maximum: 31 }, { type: "string", enum: ["primary"] }] },
      windowHandle: { type: "integer", minimum: 1, maximum: 4294967295, description: "Optional native window handle from computer.list_windows; captures that window with PrintWindow instead of the display." },
    },
  },
  danger: true,
  handler: (args) => {
    const options: ScreenshotOptions = { runner: currentComputerUseRunner() };
    if (args.path !== undefined) {
      const checked = validateComputerUseScreenshotPath(args.path, currentComputerUseScreenshotRoots());
      if (!checked.ok) return checked;
      options.path = checked.path;
    }
    if (args.display !== undefined) options.display = args.display as ScreenshotOptions["display"];
    if (args.windowHandle !== undefined) options.windowHandle = args.windowHandle as number;
    return screenshot(options);
  },
});

registerTool({
  name: "computer.invoke_element",
  description: "Invoke, toggle, select, set a range value, or set the value of a UIA element in a window by name without moving the mouse or changing focus. Requires approval because it changes another app's UI. Optionally narrow with controlType; when value is provided with the default action it uses ValuePattern.SetValue, and action=\"set_range\" uses RangeValuePattern.SetValue with a finite numeric value for Slider/Spinner controls. Returns {ok:true, windowTitle, elementName, controlType, action} or {ok:false, error:{code,message}}.",
  schema: {
    type: "object",
    properties: {
      windowTitle: { type: "string", maxLength: 512, description: "Top-level window title (exact or partial match). Ignored when windowHandle is set; omit both to use the foreground window." },
      windowHandle: { type: "integer", minimum: 1, maximum: 4294967295, description: "Optional native window handle from computer.list_windows; takes precedence over windowTitle." },
      elementName: { type: "string", minLength: 1, maxLength: 512, description: "Accessible name (UIA Name) of the enabled element to act on. Provide elementName or automationId." },
      automationId: { type: "string", minLength: 1, maxLength: 256, description: "Optional UIA AutomationId; matches when elementName is omitted or combined with it." },
      controlType: { type: "string", maxLength: 64, description: "Optional UIA control type such as Button, CheckBox, ListItem, Edit." },
      value: { type: "string", maxLength: MAX_TEXT_LENGTH, description: "Optional text for ValuePattern.SetValue (for example a text field); when set, invoke/toggle/select are not used. Required for action set_range as a finite decimal number string (for example \"7\") passed to RangeValuePattern.SetValue." },
      action: { type: "string", enum: ["auto", "invoke", "toggle", "select", "expand", "collapse", "scroll_up", "scroll_down", "scroll_left", "scroll_right", "page_up", "page_down", "page_left", "page_right", "scroll_into_view", "focus", "set_range"], description: "Optional UIA action. auto (default) tries invoke/toggle/select; expand/collapse use ExpandCollapsePattern; scroll_*/page_* use ScrollPattern; scroll_into_view uses ScrollItemPattern; focus calls SetFocus (may activate the window); set_range uses RangeValuePattern.SetValue and requires a finite numeric value within the control's Minimum..Maximum." },
      index: { type: "integer", minimum: 0, maximum: 99, description: "Zero-based match index when several enabled controls share the name/automationId (default 0)." },
    },
  },
  danger: true,
  handler: (args) => {
    const options: InvokeElementOptions = { runner: currentComputerUseRunner() };
    if (typeof args.elementName === "string") options.elementName = args.elementName;
    if (typeof args.automationId === "string") options.automationId = args.automationId;
    if (typeof args.windowTitle === "string") options.windowTitle = args.windowTitle;
    if (typeof args.windowHandle === "number") options.windowHandle = args.windowHandle;
    if (typeof args.controlType === "string") options.controlType = args.controlType;
    if (typeof args.value === "string") options.value = args.value;
    if (typeof args.action === "string") options.action = args.action;
    if (typeof args.index === "number") options.index = args.index;
    return invokeElement(options);
  },
});

registerTool({
  name: "computer.click",
  description: "Move the mouse cursor to screen coordinates and click a button (optional clickCount 1 or 2 for double-click, optional holdMs 0-3000, optional modifiers ctrl/shift/alt/meta). Requires approval because it changes this computer; x and y must be integers from 0 to 20000. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      x: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen x coordinate in pixels (0-20000)." },
      y: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen y coordinate in pixels (0-20000)." },
      button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left)." },
      clickCount: { type: "integer", minimum: 1, maximum: 2, description: "Number of clicks: 1 (default) or 2 for double-click." },
      holdMs: { type: "integer", minimum: 0, maximum: 3000, description: "Optional mouse button hold duration in milliseconds (0-3000, default 30)." },
      modifiers: { type: "array", items: { type: "string", enum: ["ctrl", "shift", "alt", "meta"] }, maxItems: 4, uniqueItems: true, description: "Optional keyboard modifiers held during the click." },
    },
    required: ["x", "y"],
  },
  danger: true,
  handler: (args) => {
    const options: ClickOptions = { runner: currentComputerUseRunner(), x: args.x as number, y: args.y as number };
    if (args.button !== undefined) options.button = args.button as ClickOptions["button"];
    if (args.clickCount !== undefined) options.clickCount = args.clickCount as ClickOptions["clickCount"];
    if (args.holdMs !== undefined) options.holdMs = args.holdMs as number;
    if (args.modifiers !== undefined) options.modifiers = args.modifiers as ClickOptions["modifiers"];
    return click(options);
  },
});

registerTool({
  name: "computer.scroll",
  description: "Move the mouse cursor to screen coordinates and scroll wheel lines (deltaX/deltaY integers -10 to 10, at least one nonzero; positive deltaY scrolls up, positive deltaX scrolls left). Requires approval because it changes this computer; x and y must be integers from 0 to 20000. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      x: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen x coordinate in pixels (0-20000)." },
      y: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen y coordinate in pixels (0-20000)." },
      deltaX: { type: "integer", minimum: -10, maximum: 10, description: "Horizontal wheel lines (-10 to 10); positive reveals content to the left." },
      deltaY: { type: "integer", minimum: -10, maximum: 10, description: "Vertical wheel lines (-10 to 10); positive reveals content above." },
    },
    required: ["x", "y"],
  },
  danger: true,
  handler: (args) => {
    const options: ScrollOptions = { runner: currentComputerUseRunner(), x: args.x as number, y: args.y as number };
    if (args.deltaX !== undefined) options.deltaX = args.deltaX as number;
    if (args.deltaY !== undefined) options.deltaY = args.deltaY as number;
    return scroll(options);
  },
});

registerTool({
  name: "computer.drag",
  description: "Move the mouse from one screen point to another while holding a button (coordinates 0-20000, optional durationMs 50-5000 and modifiers ctrl/shift/alt/meta). Requires approval because it changes this computer. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      x1: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Start screen x coordinate (0-20000)." },
      y1: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Start screen y coordinate (0-20000)." },
      x2: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "End screen x coordinate (0-20000)." },
      y2: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "End screen y coordinate (0-20000)." },
      button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left)." },
      durationMs: { type: "integer", minimum: 50, maximum: 5000, description: "Optional drag duration in milliseconds (50-5000, default 400)." },
      modifiers: { type: "array", items: { type: "string", enum: ["ctrl", "shift", "alt", "meta"] }, maxItems: 4, uniqueItems: true, description: "Optional keyboard modifiers held during the drag." },
    },
    required: ["x1", "y1", "x2", "y2"],
  },
  danger: true,
  handler: (args) => {
    const options: DragOptions = { runner: currentComputerUseRunner(), x1: args.x1 as number, y1: args.y1 as number, x2: args.x2 as number, y2: args.y2 as number };
    if (args.button !== undefined) options.button = args.button as DragOptions["button"];
    if (args.durationMs !== undefined) options.durationMs = args.durationMs as number;
    if (args.modifiers !== undefined) options.modifiers = args.modifiers as DragOptions["modifiers"];
    return drag(options);
  },
});

registerTool({
  name: "computer.hover",
  description: "Move the mouse cursor to screen coordinates without clicking (hover). Requires approval because it changes this computer; x and y must be integers from 0 to 20000. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      x: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen x coordinate in pixels (0-20000)." },
      y: { type: "integer", minimum: 0, maximum: MAX_COORD, description: "Screen y coordinate in pixels (0-20000)." },
    },
    required: ["x", "y"],
  },
  danger: true,
  handler: (args) => {
    const options: HoverOptions = { runner: currentComputerUseRunner(), x: args.x as number, y: args.y as number };
    return hover(options);
  },
});

registerTool({
  name: "computer.toggle_mouse",
  description: "Press or release a mouse button at the current cursor position without moving it. Requires approval because it changes this computer. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button to press or release." },
      direction: { type: "string", enum: ["down", "up"], description: "Press (down) or release (up) the button." },
    },
    required: ["button", "direction"],
  },
  danger: true,
  handler: (args) => {
    const options: ToggleMouseOptions = { runner: currentComputerUseRunner(), button: args.button as ToggleMouseOptions["button"], direction: args.direction as ToggleMouseOptions["direction"] };
    return toggleMouse(options);
  },
});

registerTool({
  name: "computer.type_text",
  description: "Type text into the focused window using the clipboard-independent Windows SendKeys path. Requires approval because it changes this computer; text must be 1-10000 characters. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      text: { type: "string", minLength: 1, maxLength: MAX_TEXT_LENGTH, description: "Text to type (1-10000 characters)." },
    },
    required: ["text"],
  },
  danger: true,
  handler: (args) => typeText({ runner: currentComputerUseRunner(), text: args.text as string }),
});

registerTool({
  name: "computer.keypress",
  description: "Press one whitelisted key or a Ctrl+key combo (letters, digits, Enter, Tab, Esc, Backspace, arrow keys), optionally holding ctrl/shift/alt/meta modifiers. Requires approval because it changes this computer. Returns compact JSON {ok:true} or {ok:false, error:{code, message}}.",
  schema: {
    type: "object",
    properties: {
      keys: { type: "string", minLength: 1, maxLength: 64, description: "A whitelisted key name or Ctrl+letter/digit/named-key combo, for example Enter, Tab, or Ctrl+a." },
      modifiers: { type: "array", items: { type: "string", enum: ["ctrl", "shift", "alt", "meta"] }, maxItems: 4, uniqueItems: true, description: "Optional modifiers held during a single-key press (do not combine with Ctrl+ keys)." },
    },
    required: ["keys"],
  },
  danger: true,
  handler: (args) => keypress({ runner: currentComputerUseRunner(), keys: args.keys as string, ...(args.modifiers !== undefined ? { modifiers: args.modifiers as KeypressOptions["modifiers"] } : {}) }),
});

/* ----------------------------------------------- image / video generation */

/** Settings-page provider values the agent generation tools run against. */
export type MediaGenerationSettings = { baseUrl: string; apiKey: string; model: string; protocol?: string };
export type MediaGenerationKind = "image" | "video";
export type MediaGenerationRuntime = {
  resolveConfig?: (kind: MediaGenerationKind, signal?: AbortSignal) => MediaGenerationSettings | Promise<MediaGenerationSettings>;
  fetch?: FetchLike;
  timeoutMs?: number;
  poll?: { maxAttempts?: number; intervalMs?: number; maxTotalMs?: number };
};
let mediaGenerationRuntime: MediaGenerationRuntime = {};

/** Wire the image/video generation tools to the app settings; tests may inject fetch/poll limits. */
export function configureMediaGenerationTools(runtime: MediaGenerationRuntime | null = {}): void {
  mediaGenerationRuntime = runtime ? { ...runtime } : {};
}

function isLoopbackGenerationEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
    const parts = host.split(".");
    return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  } catch { return false; }
}

/** Build the ProviderConfig both the IPC handlers and the agent tools hand to media-generation. */
export function mediaGenerationProviderConfig(kind: MediaGenerationKind, config: Partial<MediaGenerationSettings> | null | undefined): ProviderConfig {
  const source = config && typeof config === "object" ? config : {};
  const baseUrl = typeof source.baseUrl === "string" ? source.baseUrl.trim() : "";
  const apiKey = typeof source.apiKey === "string" ? source.apiKey.trim() : "";
  const model = typeof source.model === "string" ? source.model.trim() : "";
  const protocolOverride = typeof source.protocol === "string" ? source.protocol.trim().toLowerCase() : "";
  let minimaxImage = false, dashscopeImage = false, dashscopeAsyncImage = false;
  if (kind === "image") {
    try {
      const host = new URL(baseUrl).hostname.toLowerCase();
      minimaxImage = host.includes("minimax");
      dashscopeImage = host.includes("dashscope") && (/^wan/i.test(model) || /^qwen-image-(?:max|2)/i.test(model));
      dashscopeAsyncImage = host.includes("dashscope") && /^qwen-image(?:-plus)?$/i.test(model);
    } catch { minimaxImage = false; dashscopeImage = false; dashscopeAsyncImage = false; }
    if (["openai", "minimax", "dashscope-sync", "dashscope-async"].includes(protocolOverride)) {
      minimaxImage = protocolOverride === "minimax";
      dashscopeImage = protocolOverride === "dashscope-sync";
      dashscopeAsyncImage = protocolOverride === "dashscope-async";
    }
  }
  const provider: ProviderConfig = {
    id: kind === "image" ? (minimaxImage ? "configured-minimax-image" : dashscopeAsyncImage ? "configured-dashscope-async-image" : dashscopeImage ? "configured-dashscope-image" : "configured-image") : "configured-video",
    kind: kind === "image" ? (minimaxImage ? MINIMAX_IMAGE_PROVIDER_KIND : dashscopeAsyncImage ? DASHSCOPE_ASYNC_IMAGE_PROVIDER_KIND : dashscopeImage ? DASHSCOPE_IMAGE_PROVIDER_KIND : OPENAI_IMAGE_PROVIDER_KIND) : ASYNC_VIDEO_PROVIDER_KIND,
    baseUrl,
    model,
  };
  if (apiKey) provider.apiKey = apiKey;
  if (kind === "video") {
    try {
      const host = new URL(baseUrl).hostname.toLowerCase();
      const forceGeneric = protocolOverride === "generic";
      const useMinimax = !forceGeneric && (protocolOverride === "minimax" || (protocolOverride !== "dashscope" && host.includes("minimax")));
      const useDashscope = !forceGeneric && !useMinimax && (protocolOverride === "dashscope" || (protocolOverride !== "minimax" && host.includes("dashscope") && /^wan/i.test(model)));
      if (useMinimax) {
        const prefix = new URL(baseUrl).pathname.replace(/\/+$/, "").endsWith("/v1") ? "" : "/v1";
        provider.minimaxVideo = true;
        provider.video = {
          submitUrl: prefix + "/video_generation",
          pollUrl: prefix + "/query/video_generation?task_id={jobId}",
          fileRetrieveUrl: prefix + "/files/retrieve?file_id={fileId}",
          responseFields: { jobId: "task_id", status: "status", error: "base_resp.status_msg", fileId: "file_id", downloadUrl: "file.download_url" },
          statusValues: { queued: ["preparing", "queueing"], processing: ["processing"], succeeded: ["success"], failed: ["fail"] },
        };
      } else if (useDashscope) {
        const prefix = new URL(baseUrl).pathname.replace(/\/+$/, "").endsWith("/api/v1") ? "" : "/api/v1";
        provider.dashscopeVideo = true;
        provider.video = {
          submitUrl: prefix + "/services/aigc/video-generation/video-synthesis",
          pollUrl: prefix + "/tasks/{jobId}",
          responseFields: { jobId: "output.task_id", status: "output.task_status", videoUrl: "output.video_url", error: "output.message" },
          statusValues: { queued: ["pending"], processing: ["running"], succeeded: ["succeeded"], failed: ["failed", "canceled", "cancelled"] },
        };
      }
    } catch { /* leave the generic async protocol */ }
  }
  // Local loopback providers may omit a key; media-generation still enforces HTTPS whenever auth is present.
  if (isLoopbackGenerationEndpoint(baseUrl)) provider.requiresApiKey = false;
  return provider;
}

function mediaGenerationConfigured(config: MediaGenerationSettings): boolean {
  if (!config.baseUrl || !config.model) return false;
  return Boolean(config.apiKey) || isLoopbackGenerationEndpoint(config.baseUrl);
}

async function resolveMediaGenerationSettings(kind: MediaGenerationKind, signal?: AbortSignal): Promise<MediaGenerationSettings> {
  const resolver = mediaGenerationRuntime.resolveConfig;
  const label = kind === "image" ? "Image" : "Video";
  if (typeof resolver !== "function") fail("provider_unconfigured", label + " generation is not configured. Set its Base URL, Model and API key in Settings -> Image and video.");
  if (signal?.aborted) fail("aborted", "The media generation was aborted.");
  let raw: unknown;
  try {
    raw = await resolver(kind, signal);
  } catch (error) {
    if (signal?.aborted) fail("aborted", "The media generation was aborted.");
    const message = error instanceof Error ? error.message : String(error);
    fail("provider_unconfigured", "Could not load " + label.toLowerCase() + " generation settings: " + message.slice(0, 200));
  }
  if (signal?.aborted) fail("aborted", "The media generation was aborted.");
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const config: MediaGenerationSettings = {
    baseUrl: typeof source.baseUrl === "string" ? source.baseUrl.trim() : "",
    apiKey: typeof source.apiKey === "string" ? source.apiKey.trim() : "",
    model: typeof source.model === "string" ? source.model.trim() : "",
    protocol: typeof source.protocol === "string" ? source.protocol.trim() : "",
  };
  if (!mediaGenerationConfigured(config)) {
    fail("provider_unconfigured", label + " generation is not configured. Set its Base URL, Model and API key in Settings -> Image and video.");
  }
  return config;
}

function summarizeMediaGenerationAttempts(result: { attempts: ProviderAttempt[] }): Record<string, unknown> {
  let success = 0, failure = 0, pending = 0;
  for (const attempt of result.attempts) {
    if (attempt.outcome === "success") success += 1;
    else if (attempt.outcome === "pending") pending += 1;
    else failure += 1;
  }
  const last = result.attempts[result.attempts.length - 1];
  const summary: Record<string, unknown> = { total: result.attempts.length, success, failure, pending };
  if (last) {
    summary.last = {
      phase: last.phase,
      attempt: last.attempt,
      outcome: last.outcome,
      ...(last.status !== undefined ? { status: last.status } : {}),
      ...(last.category ? { category: last.category } : {}),
      ...(last.jobStatus ? { jobStatus: last.jobStatus } : {}),
      durationMs: last.durationMs,
    };
  }
  return summary;
}

function compactMediaGenerationError(error: unknown): Record<string, unknown> {
  const source = error && typeof error === "object" && !Array.isArray(error) ? error as Record<string, unknown> : {};
  const category = typeof source.category === "string" && source.category ? source.category : "unknown";
  const code = typeof source.code === "string" && source.code ? source.code : category;
  const message = typeof source.message === "string" && source.message ? source.message.slice(0, 500) : "Media generation failed.";
  return { category, code, message, ...(typeof source.status === "number" ? { status: source.status } : {}) };
}

function generatedImageExtension(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  if (normalized === "image/bmp") return "bmp";
  return "png";
}

function generatedImageBytes(image: { b64Json?: string; dataUrl?: string; mimeType: string }): { bytes: Buffer; mimeType: string } | null {
  if (typeof image.b64Json === "string" && image.b64Json.trim()) {
    const cleaned = image.b64Json.replace(/\s+/g, "");
    if (cleaned && /^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return { bytes: Buffer.from(cleaned, "base64"), mimeType: image.mimeType || "image/png" };
  }
  if (typeof image.dataUrl === "string") {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(image.dataUrl);
    if (match) {
      const cleaned = match[2].replace(/\s+/g, "");
      if (cleaned && /^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return { bytes: Buffer.from(cleaned, "base64"), mimeType: image.mimeType || match[1].toLowerCase() };
    }
  }
  return null;
}

/** Save one base64/data-URL image under the workspace and return its relative path. */
function saveGeneratedImage(image: { b64Json?: string; dataUrl?: string; mimeType: string }, index: number): string | null {
  const decoded = generatedImageBytes(image);
  if (!decoded || !decoded.bytes.length) return null;
  const name = "image-" + Date.now() + "-" + randomBytes(4).toString("hex") + "-" + (index + 1) + "." + generatedImageExtension(decoded.mimeType);
  const target = safePath(join(".orbit", "generated", name));
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, decoded.bytes, { flag: "wx" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail("generated_image_save_failed", "Could not save generated image: " + message.slice(0, 200));
  }
  return relPath(target);
}

async function runMediaGenerationTool(signal: AbortSignal | undefined, work: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown>> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ToolFailure) throw error;
    if (signal?.aborted) fail("aborted", "The media generation was aborted.");
    const message = error instanceof Error ? error.message : String(error);
    fail("media_generation_failed", message.slice(0, 300));
  }
}

const REFERENCE_IMAGE_EXTENSIONS: Record<string, "image/png" | "image/jpeg" | "image/webp"> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
function sniffReferenceImageMime(bytes: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}
/** Read a workspace or access-granted reference image; the data URL stays in memory for the provider request only. */
function readReferenceImagePath(raw: unknown, field = "referenceImagePath"): { dataUrl: string; name: string } {
  if (typeof raw !== "string" || !raw.trim()) fail("reference_image_path_invalid", field + " must be a non-empty path to a local image inside the workspace or an access-granted folder.");
  const value = raw.trim();
  if (/^(?:https?|data|file|blob|ftp):/i.test(value)) fail("reference_image_path_invalid", field + " must be a local file path, not a URL or data URL.");
  const target = safeReadPath(value);
  const stats = (() => { try { return statSync(target, { throwIfNoEntry: false }); } catch (error) { fail("reference_image_unreadable", "Could not inspect the reference image: " + (error instanceof Error ? error.message : String(error)).slice(0, 160)); } })();
  if (!stats) fail("not_found", field + " was not found: " + basename(target));
  if (!stats.isFile()) fail("not_a_file", field + " must point to a regular image file.");
  if (stats.size <= 0) fail("reference_image_invalid", field + " file is empty.");
  if (stats.size > MAX_REFERENCE_IMAGE_BYTES) fail("reference_image_too_large", field + " exceeds the 8 MB limit.");
  const expected = REFERENCE_IMAGE_EXTENSIONS[extname(target).toLowerCase()];
  if (!expected) fail("reference_image_unsupported", field + " must be a .png, .jpg, .jpeg, or .webp file.");
  const bytes = (() => { try { return readFileSync(target); } catch (error) { fail("reference_image_unreadable", "Could not read the reference image: " + (error instanceof Error ? error.message : String(error)).slice(0, 160)); } })();
  if (bytes.length > MAX_REFERENCE_IMAGE_BYTES) fail("reference_image_too_large", field + " exceeds the 8 MB limit.");
  const mime = sniffReferenceImageMime(bytes);
  if (!mime) fail("reference_image_invalid", field + " is not a valid PNG, JPEG, or WebP file.");
  if (mime !== expected) fail("reference_image_type_mismatch", field + " content does not match its file extension.");
  return { dataUrl: "data:" + mime + ";base64," + bytes.toString("base64"), name: basename(target) };
}

registerTool({
  name: "media.generate_image",
  description: "Generate up to 4 images from a prompt with the image provider configured in Settings -> Image and video. Data-URL/base64 images are saved under the workspace .orbit/generated/ folder; URL-only results are returned in urls without downloading. Returns compact JSON {ok, files, urls?, attempts, error?} and never returns base64 data.",
  schema: {
    type: "object",
    properties: {
      prompt: { type: "string", description: "What to draw (non-empty)." },
      size: { type: "string", description: "Output size such as 1024x1024 (provider-supported size list applies)." },
      count: { type: "integer", minimum: 1, maximum: 4, description: "Number of images to generate, 1-4 (default 1)." },
      model: { type: "string", description: "Optional model override; defaults to the model configured in Settings." },
      referenceImagePath: { type: "string", description: "Optional path to a PNG, JPEG or WebP reference image inside the workspace or an access-granted folder (max 8 MB). When set the image is sent as a multipart image edit input and never returned in the output." },
      referenceImagePaths: { type: "array", items: { type: "string" }, minItems: 1, maxItems: MAX_REFERENCE_IMAGES, description: "Optional up to 4 local reference images (PNG/JPEG/WebP, max 8 MB each) inside the workspace or access-granted folders. Sent as multipart edit inputs; with multiple images the OpenAI-compatible field is image[]." },
    },
    required: ["prompt"],
  },
  danger: false,
  timeoutMs: 240_000,
  handler: (args, context) => runMediaGenerationTool(context?.signal, async () => {
    const config = await resolveMediaGenerationSettings("image", context?.signal);
    const request: ImageRequest = { prompt: typeof args.prompt === "string" ? args.prompt : "" };
    if (typeof args.size === "string" && args.size.trim()) request.size = args.size.trim();
    if (args.count !== undefined) request.count = typeof args.count === "number" ? args.count : Number(args.count);
    if (typeof args.model === "string" && args.model.trim()) request.model = args.model.trim();
    if (args.referenceImagePath !== undefined) request.referenceImage = readReferenceImagePath(args.referenceImagePath);
    if (args.referenceImagePaths !== undefined) {
      if (!Array.isArray(args.referenceImagePaths) || args.referenceImagePaths.length < 1) fail("reference_image_paths_invalid", "referenceImagePaths must be a non-empty array of local image paths.");
      if (args.referenceImagePaths.length > MAX_REFERENCE_IMAGES) fail("too_many_reference_images", "At most " + MAX_REFERENCE_IMAGES + " reference images are supported.");
      request.referenceImages = args.referenceImagePaths.map((item, index) => readReferenceImagePath(item, "referenceImagePaths[" + index + "]"));
    }
    if ((request.referenceImage ? 1 : 0) + (request.referenceImages?.length || 0) > MAX_REFERENCE_IMAGES) fail("too_many_reference_images", "At most " + MAX_REFERENCE_IMAGES + " reference images are supported.");
    const result = await generateImage(request, {
      provider: mediaGenerationProviderConfig("image", config),
      ...(mediaGenerationRuntime.fetch ? { fetch: mediaGenerationRuntime.fetch } : {}),
      ...(mediaGenerationRuntime.timeoutMs !== undefined ? { timeoutMs: mediaGenerationRuntime.timeoutMs } : {}),
      ...(context?.signal ? { signal: context.signal } : {}),
    });
    const files: string[] = [];
    const urls: string[] = [];
    if (result.ok) {
      const images = result.images.slice(0, MAX_IMAGES_PER_CALL);
      for (let index = 0; index < images.length; index += 1) {
        const image = images[index];
        const saved = saveGeneratedImage(image, index);
        if (saved) files.push(saved);
        else if (typeof image.url === "string" && image.url) urls.push(image.url);
      }
    }
    const output: Record<string, unknown> = { ok: result.ok, files, attempts: summarizeMediaGenerationAttempts(result) };
    if (urls.length) output.urls = urls;
    if (!result.ok) output.error = compactMediaGenerationError(result.error);
    return output;
  }),
});

registerTool({
  name: "media.generate_video",
  description: "Generate one video from a prompt with the async video provider configured in Settings -> Image and video. Optional first/last-frame local images are sent as multipart form fields and never returned in the output. Returns compact JSON {ok, videoUrl, attempts, error?}; the video is not downloaded.",
  schema: {
    type: "object",
    properties: {
      prompt: { type: "string", description: "What happens in the video (non-empty)." },
      durationSeconds: { type: "integer", minimum: 1, maximum: 30, description: "Clip length in seconds, 1-30 (default 5)." },
      size: { type: "string", description: "Output size such as 1280x720 (provider-supported size list applies)." },
      aspectRatio: { type: "string", description: "Aspect ratio such as 16:9 or 9:16." },
      model: { type: "string", description: "Optional model override; defaults to the model configured in Settings." },
      firstFramePath: { type: "string", description: "Optional path to a first-frame PNG, JPEG or WebP image inside the workspace or an access-granted folder (max 8 MB). Sent as the multipart first_frame file and never returned in the output." },
      lastFramePath: { type: "string", description: "Optional path to a last-frame PNG, JPEG or WebP image inside the workspace or an access-granted folder (max 8 MB). Sent as the multipart last_frame file and never returned in the output." },
    },
    required: ["prompt"],
  },
  danger: false,
  timeoutMs: 360_000,
  handler: (args, context) => runMediaGenerationTool(context?.signal, async () => {
    const config = await resolveMediaGenerationSettings("video", context?.signal);
    const request: VideoRequest = { prompt: typeof args.prompt === "string" ? args.prompt : "" };
    if (typeof args.size === "string" && args.size.trim()) request.size = args.size.trim();
    if (args.durationSeconds !== undefined) request.durationSeconds = typeof args.durationSeconds === "number" ? args.durationSeconds : Number(args.durationSeconds);
    if (typeof args.aspectRatio === "string" && args.aspectRatio.trim()) request.aspectRatio = args.aspectRatio.trim();
    if (typeof args.model === "string" && args.model.trim()) request.model = args.model.trim();
    if (args.firstFramePath !== undefined) request.firstFrame = readReferenceImagePath(args.firstFramePath, "firstFramePath");
    if (args.lastFramePath !== undefined) request.lastFrame = readReferenceImagePath(args.lastFramePath, "lastFramePath");
    const result = await generateVideo(request, {
      provider: mediaGenerationProviderConfig("video", config),
      ...(mediaGenerationRuntime.fetch ? { fetch: mediaGenerationRuntime.fetch } : {}),
      ...(mediaGenerationRuntime.timeoutMs !== undefined ? { timeoutMs: mediaGenerationRuntime.timeoutMs } : {}),
      ...(mediaGenerationRuntime.poll ? { poll: mediaGenerationRuntime.poll } : {}),
      ...(context?.signal ? { signal: context.signal } : {}),
    });
    const output: Record<string, unknown> = { ok: result.ok, attempts: summarizeMediaGenerationAttempts(result) };
    if (result.ok) output.videoUrl = result.videoUrl;
    else output.error = compactMediaGenerationError(result.error);
    return output;
  }),
});

/** Run one tool; failures come back as a code instead of an exception. */
/** A tool that has not answered in this long is reported as a failure, not waited on forever. */
export const DEFAULT_TOOL_TIMEOUT_MS = 120_000;

export type ToolCallResult = { ok: boolean; result?: unknown; error?: string; hint?: string };

/**
 * Run one tool, never letting a stuck one stall the whole turn.
 *
 * Without this a single call — a fetch to a host that never answers, a read on a
 * dead network share — left the agent loop waiting forever: the model never got a
 * result and the only way out was killing the app. The work is not force-killed
 * (that cannot be done safely), but the caller is released with tool_timeout so
 * the conversation can continue and say what happened.
 */
export async function callLocalTool(
  name: string,
  args: Record<string, unknown>,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ToolCallResult> {
  const def = REGISTRY.get(name);
  if (!def) return { ok: false, error: "tool_not_found" };
  if (options.signal?.aborted) return { ok: false, error: "aborted", hint: name + " was aborted before it started." };
  const limit = Math.max(1_000, options.timeoutMs ?? def.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS);
  const controller = new AbortController();
  let settleAbort: ((result: ToolCallResult) => void) | undefined;
  const abortWait = options.signal ? new Promise<ToolCallResult>((settle) => { settleAbort = settle; }) : null;
  const onAbort = () => {
    controller.abort();
    settleAbort?.({ ok: false, error: "aborted", hint: name + " was aborted." });
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) onAbort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ToolCallResult>((settle) => {
    timer = setTimeout(() => {
      controller.abort();
      settle({
        ok: false,
        error: "tool_timeout",
        hint: name + " did not answer within " + Math.round(limit / 1000) + "s; it is still running in the background.",
      });
    }, limit);
    // Never keep the process alive just for a timeout that has already been reported.
    (timer as unknown as { unref?: () => void }).unref?.();
  });
  try {
    const work = (async (): Promise<ToolCallResult> => {
      try {
        // Snapshot before the handler changes anything. A failed snapshot must never block the edit.
        if (mutationObserver) { try { mutationObserver(name, args || {}); } catch { /* best effort */ } }
        return { ok: true, result: await def.handler(args || {}, { signal: controller.signal }) };
      } catch (error) {
        if (error instanceof ToolFailure) return { ok: false, error: error.code, ...(error.hint ? { hint: error.hint } : {}) };
        const text = String(error instanceof Error ? error.message : error).slice(0, 300);
        // The node error codes the file tools actually hit are worth naming: a caller
        // that gets "not_found" can recover, and one that gets "ENOENT: no such file..."
        // has to read English. The OS text stays as the hint so nothing is lost.
        const mapped = /ENOENT/.test(text) ? "not_found"
          : /EACCES|EPERM/.test(text) ? "access_denied"
          : /EISDIR/.test(text) ? "not_a_file"
          : /ENOTDIR/.test(text) ? "not_a_directory"
          : /ENOSPC/.test(text) ? "disk_full"
          : "";
        return mapped ? { ok: false, error: mapped, hint: text } : { ok: false, error: text };
      }
    })();
    return await Promise.race(abortWait ? [work, timeout, abortWait] : [work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
