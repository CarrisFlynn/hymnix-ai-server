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
import { decodeConsole, killTree } from "./agent-shell.ts";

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
const PASSED = [/^ℹ\s*pass\s+(\d+)/m, /(\d+)\s+passed/i];
const FAILED_COUNT = [/^ℹ\s*fail\s+(\d+)/m, /(\d+)\s+failed/i];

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
  ok: boolean;
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  failures: string[];
  detail: string[];
  passed: number | null;
  failed: number | null;
  tail: string;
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
    const child = spawn(shellExe, shellArgs, { cwd: input.root, windowsHide: true, windowsVerbatimArguments: process.platform === "win32", env });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let bytes = 0;
    const keep = (bucket: Buffer[]) => (chunk: Buffer) => {
      if (bytes < OUTPUT_LIMIT) { bucket.push(chunk); bytes += chunk.length; }
    };
    child.stdout?.on("data", keep(out));
    child.stderr?.on("data", keep(err));
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid ?? 0); }, timeoutMs);
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const stdout = decodeConsole(Buffer.concat(out));
      const stderr = decodeConsole(Buffer.concat(err));
      const summary = summarizeTests(stdout, stderr);
      settle({
        ok: !timedOut && code === 0,
        command: input.command,
        exitCode: code,
        timedOut,
        durationMs: Date.now() - started,
        failures: summary.failures,
        detail: summary.detail,
        passed: summary.passed,
        failed: summary.failed,
        tail: (stdout + "\n" + stderr).trim().slice(-TAIL_CHARS),
      });
    };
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
    const result = await runTestCommand({ root, command, timeoutMs: seconds * 1000 });
    return { ...result, source: override ? "command" : detected?.source || "command" };
  },
});
