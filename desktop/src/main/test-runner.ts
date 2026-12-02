/**
 * Running a project's own tests and telling the model what broke.
 *
 * A coding agent that can run the suite but only gets "exit 1" has to read the whole
 * log next. This runs the project's declared test script, keeps a bounded tail, and
 * extracts the failing test names with the assertion lines under them, so the next
 * turn starts from "parser.test: expected 3, got 2" instead of from the beginning.
 *
 * Running tests executes project code, so the tool is marked dangerous and goes
 * through the same approval as shell.run.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fail, registerTool, safePath } from "./agent-tools.ts";
import { decodeConsole, killTree, shellJobCenter } from "./agent-shell.ts";

/** The project's declared test script, or null when there is nothing to run. */
export function detectTestCommand(root: string): { command: string; source: string } | null {
  const file = join(root, "package.json");
  if (!existsSync(file)) return null;
  try {
    const pkg = JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, unknown> };
    const scripts = pkg && typeof pkg.scripts === "object" && pkg.scripts ? pkg.scripts : {};
    for (const name of ["test", "test:unit", "test:all"]) {
      const value = typeof scripts[name] === "string" ? scripts[name].trim() : "";
      if (!value) continue;
      // npm init writes this placeholder; running it is not a test run.
      if (/^echo\s+"?Error: no test specified/i.test(value)) continue;
      return { command: value, source: "scripts." + name };
    }
    return null;
  } catch {
    return null;
  }
}

const MAX_FAILURES = 12;
const MAX_DETAIL = 8;
const MAX_LINE = 200;

const FAILURE = [
  /^\s*[✖✕]\s+(.+)$/,                    // node:test and vitest write a cross
  /^\s*not ok \d+\s*-\s*(.+)$/,          // TAP
  /^\s*(?:FAIL|FAILED)\s+(.+)$/,           // jest, pytest
  /^\s*[×✗]\s+(.+)$/,
];
const DETAIL = /assert|expected|actual|error:|traceback|at .+\(.+:\d+\)/i;
// Node 24 prints "ℹ pass 292"; Node 22 prints "# pass 292". Both are real output
// from a user's machine, so both are read: the counts must not depend on which
// Node happens to be running the project's tests.
const PASSED = [/^[ℹ#]\s*pass\s+(\d+)/m, /(\d+)\s+passed/i];
const FAILED_COUNT = [/^[ℹ#]\s*fail\s+(\d+)/m, /(\d+)\s+failed/i];

function firstCount(patterns: RegExp[], text: string): number | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

/**
 * The short version of a test log: what failed, why, and how many passed. Nothing
 * invented — when the log does not say, the count is null.
 */
export function summarizeTests(stdout: string, stderr: string): { failures: string[]; detail: string[]; passed: number | null; failed: number | null } {
  const text = (stdout || "") + "\n" + (stderr || "");
  const lines = text.split(/\r?\n/);
  const failures: string[] = [];
  const detail: string[] = [];
  const seen = new Set<string>();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.length > 400) continue;
    const hit = FAILURE.map((pattern) => pattern.exec(line)).find(Boolean);
    if (hit) {
      const name = String(hit[1] || "").replace(/\s+/g, " ").slice(0, MAX_LINE);
      if (name && !seen.has(name) && failures.length < MAX_FAILURES) { seen.add(name); failures.push(name); }
      continue;
    }
    if (detail.length < MAX_DETAIL && DETAIL.test(line)) {
      const row = line.replace(/\s+/g, " ").slice(0, MAX_LINE);
      if (!seen.has(row)) { seen.add(row); detail.push(row); }
    }
  }
  return { failures, detail, passed: firstCount(PASSED, text), failed: firstCount(FAILED_COUNT, text) };
}

export type TestRun = {
  success: boolean;
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  failures: string[];
  detail: string[];
  passed: number | null;
  failed: number | null;
  tail: string;
  /** Set when the suite outlived its deadline and kept running as a job. */
  promoted?: boolean;
  jobId?: string;
};

const OUTPUT_LIMIT = 96 * 1024;
const TAIL_CHARS = 4000;

/** Run one command to completion (or to its deadline) and summarize it. */
export function runTestCommand(input: { root: string; command: string; timeoutMs?: number }): Promise<TestRun> {
  const timeoutMs = Math.min(Math.max(Number(input.timeoutMs) || 180_000, 5_000), 300_000);
  const started = Date.now();
  const shellExe = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "/bin/sh";
  const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", '"' + input.command + '"'] : ["-c", input.command];
  return new Promise((settle, reject) => {
    // A process started by a test runner passes NODE_TEST_CONTEXT down; a child
    // "node --test" then decides it is nested and skips every file. The test run
    // here is independent, so the variable must not travel with it.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(shellExe, shellArgs, { cwd: input.root, windowsHide: true, detached: process.platform !== "win32", windowsVerbatimArguments: process.platform === "win32", env });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let bytes = 0;
    let timedOut = false;
    let promoted = "";
    const keep = (bucket: Buffer[]) => (chunk: Buffer) => {
      // After promotion the job page is the only place the rest of the log can go.
      if (promoted) { try { shellJobCenter()?.append(promoted, bucket === out ? "stdout" : "stderr", decodeConsole(chunk)); } catch { /* registry gone */ } }
      if (bytes < OUTPUT_LIMIT) { bucket.push(chunk); bytes += chunk.length; }
    };
    child.stdout?.on("data", keep(out));
    child.stderr?.on("data", keep(err));
    let done = false;
    const report = (code: number | null) => {
      const stdout = decodeConsole(Buffer.concat(out));
      const stderr = decodeConsole(Buffer.concat(err));
      const summary = summarizeTests(stdout, stderr);
      return {
        // The handler answered (the envelope's ok) — success is the suite's verdict.
        // Two different meanings of "ok" in one object is how a red run reads as green.
        success: !timedOut && code === 0,
        command: input.command,
        exitCode: code,
        timedOut,
        durationMs: Date.now() - started,
        failures: summary.failures,
        detail: summary.detail,
        passed: summary.passed,
        failed: summary.failed,
        tail: (stdout + "\n" + stderr).trim().slice(-TAIL_CHARS),
        ...(promoted ? { promoted: true, jobId: promoted } : {}),
      };
    };
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      settle(report(code));
    };
    // A suite that outlives its deadline is promoted into the job registry instead of
    // being killed: test.run and shell.run answer the same way (DSH keeps a timed-out
    // foreground command running as its background job).
    const timer = setTimeout(() => {
      timedOut = true;
      const center = shellJobCenter();
      if (!center) { killTree(child.pid ?? 0); return; }
      const job = center.create({ kind: "shell", title: "test: " + input.command.slice(0, 80), command: input.command });
      promoted = job.id;
      center.append(job.id, "log", "promoted after " + Math.round(timeoutMs / 1000) + "s; still running");
      center.append(job.id, "stdout", decodeConsole(Buffer.concat(out)));
      center.append(job.id, "stderr", decodeConsole(Buffer.concat(err)));
      center.attachKill(job.id, () => killTree(child.pid ?? 0));
      child.once("exit", (code: number | null) => { try { center.finish(job.id, code === 0 ? "done" : "failed", code); } catch { /* registry gone */ } });
      if (!done) { done = true; clearTimeout(timer); settle(report(null)); }
    }, timeoutMs);
    child.once("error", (error: Error) => { done = true; clearTimeout(timer); reject(error); });
    child.once("exit", (code: number | null) => finish(code));
  });
}

registerTool({
  name: "test.run",
  description: "Run this project's own test script and get a short report: failing test names, the assertion lines under them, pass/fail counts, the exit code and a tail of the log. Use it instead of running the suite through shell.run; pass command only when the project has no test script.",
  schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Project folder inside the workspace; defaults to the workspace root" },
      command: { type: "string", description: "Override the command; only when the project has no test script" },
      timeout_s: { type: "number", description: "5-300 seconds, default 180" },
      changed: { type: "array", items: { type: "string" }, description: "Files to cover; defaults to what git reports as changed" },
    },
    additionalProperties: false,
  },
  danger: true,
  timeoutMs: 320_000,
  handler: async (args) => {
    const root = safePath(args.path ?? ".");
    if (!statSync(root).isDirectory()) fail("not_a_directory");
    const override = String(args.command ?? "").trim();
    const detected = detectTestCommand(root);
    const command = override || detected?.command || "";
    if (!command) fail("no_test_script");
    if (command.length > 4000) fail("command_too_long");
    const seconds = Math.min(Math.max(Number(args.timeout_s) || 180, 5), 300);
    const changed = Array.isArray(args.changed) ? (args.changed as unknown[]).map((row) => String(row)).slice(0, 200) : undefined;
    const plan = planRelevantRun({ command, root, changed });
    const result = await runTestCommand({ root, command: plan.command, timeoutMs: seconds * 1000 });
    return { ...result, source: override ? "command" : detected?.source || "command", selected: plan.files, selection: plan.reason, fullCommand: command };
  },
});

/* ------------------------------------------------------ running only what changed */

import { readdirSync, statSync as statOf } from "node:fs";
import { spawnSync as spawnSyncOf } from "node:child_process";
import { relative as relativeOf } from "node:path";

const TEST_FILE = /(^|[\\/])(?:test_[^/\\]+\.py|[^/\\]+\.(?:test|spec)\.[cm]?[jt]sx?)$/i;
const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "release", "coverage", ".next", "out", "target"]);

/** Test files under this project, as relative paths, found without unbounded walking. */
export function testFiles(root: string, limit = 500): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (found.length >= limit || depth > 5) return;
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>;
    try { entries = readdirSync(dir, { withFileTypes: true }) as never; } catch { return; }
    for (const entry of entries) {
      if (found.length >= limit) return;
      const full = dir + "/" + entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && TEST_FILE.test("/" + entry.name)) {
        found.push(relativeOf(root, full).split("\\").join("/"));
      }
    }
  };
  walk(root, 0);
  return found;
}

/** Paths git reports as modified, added or deleted, relative to the project root. */
export function changedFiles(root: string): string[] {
  const run = spawnSyncOf("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8", timeout: 10_000, windowsHide: true });
  if (run.status !== 0 || !run.stdout) return [];
  return String(run.stdout).split(/\r?\n/).flatMap((line) => {
    const value = line.slice(3).trim();
    if (!value) return [];
    const arrow = value.indexOf(" -> ");
    return [arrow >= 0 ? value.slice(arrow + 4) : value];
  });
}

/** The test files that plausibly cover these changed paths (same stem anywhere in the tree). */
export function mapChangedToTests(changed: string[], candidates: string[]): string[] {
  const picked = new Set<string>();
  for (const file of changed) {
    const base = String(file).split("/").pop() || "";
    if (TEST_FILE.test("/" + base)) { if (candidates.includes(file)) picked.add(file); continue; }
    const stem = base.replace(/\.[^.]+$/, "");
    if (stem.length < 3) continue;
    for (const candidate of candidates) {
      const name = candidate.split("/").pop() || "";
      if (name.toLowerCase().includes(stem.toLowerCase())) picked.add(candidate);
    }
  }
  return [...picked];
}

export type RelevantPlan = { command: string; files: string[]; reason: string };

/**
 * Narrow a run to the tests that look related. The declared command is kept and
 * the files are appended only for runners that accept paths; an unrecognised
 * runner runs everything rather than guessing wrong.
 */
export function planRelevantRun(input: { command: string; root: string; changed?: string[] }): RelevantPlan {
  const command = String(input.command || "");
  const changed = Array.isArray(input.changed) ? input.changed.filter((row) => typeof row === "string" && row.trim()) : changedFiles(input.root);
  if (!changed.length) return { command, files: [], reason: "no_changes" };
  const files = mapChangedToTests(changed, testFiles(input.root));
  if (!files.length) return { command, files: [], reason: "no_matching_tests" };
  const base = command.trim();
  let narrowed = "";
  if (/\bnode\s+--test\b/.test(base)) narrowed = base + " " + files.map(quote).join(" ");
  else if (/\b(vitest|jest)\b/.test(base)) narrowed = base + " " + files.map(quote).join(" ");
  else if (/\bpytest\b/.test(base)) narrowed = base + " " + files.map(quote).join(" ");
  if (!narrowed) return { command, files, reason: "runner_not_narrowable" };
  return { command: narrowed, files, reason: "changed_files" };
}

function quote(path: string): string {
  return /\s/.test(path) ? '"' + path.replace(/"/g, '\\"') + '"' : path;
}
