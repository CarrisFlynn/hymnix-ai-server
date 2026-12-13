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
import { cpus, freemem, totalmem, uptime } from "node:os";
import { cutAtCharBoundary } from "./text-boundary.ts";
import { StringDecoder } from "node:string_decoder";
import { retainItems, retentionNotice } from "./retention.ts";
import { matchesGlob, parseInclude } from "./glob-match.ts";
import { checkEdit, checkWrite, clearObservations, observeAbsent, observeVersion } from "./fs-observation.ts";
import { compileLinearRegex, LinearRegexError } from "./regex-linear.ts";
import { replaceLineBlock } from "./line-match.ts";
import { clearGrants, grantAccess, grantFor, listGrants } from "./access-grants.ts";
import { addNote, forget, listNotes } from "./memory-store.ts";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";

export type ToolDef = {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  /** Mutates this machine, so the caller must ask the user first. */
  danger: boolean;
  /** Longer than the default, for a tool that legitimately runs for minutes. */
  timeoutMs?: number;
  handler: (args: Record<string, unknown>) => unknown | Promise<unknown>;
};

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
  options: { timeoutMs?: number } = {},
): Promise<ToolCallResult> {
  const def = REGISTRY.get(name);
  if (!def) return { ok: false, error: "tool_not_found" };
  const limit = Math.max(1_000, options.timeoutMs ?? def.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ToolCallResult>((settle) => {
    timer = setTimeout(() => {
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
        return { ok: true, result: await def.handler(args || {}) };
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
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
