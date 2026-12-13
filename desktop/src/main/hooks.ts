/**
 * Lifecycle hooks: user commands around tool calls.
 *
 * Claude Code and Codex both let a project run its own command at named points, and
 * both treat a non-zero exit as a decision rather than a log line. This is the
 * smallest version of that: one JSON file, four events, a payload on stdin and the
 * environment, a timeout, and an explicit "block" mode for tool.before.
 *
 * Hooks are off until the user turns them on in Settings, and the file is read fresh
 * on every run so editing it does not require a restart.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const HOOK_EVENTS = ["tool.before", "tool.after", "session.start", "session.end"] as const;
export type HookEvent = typeof HOOK_EVENTS[number];

export type HookSpec = {
  /** Names one hook in logs and in the blocking message. */
  id?: string;
  event: HookEvent;
  command: string;
  /** Exit non-zero blocks a tool.before; elsewhere it is only reported. */
  onFailure?: "warn" | "block";
  timeoutMs?: number;
};

export type HookOutcome = { id: string; event: HookEvent; code: number | null; blocked: boolean; output: string; timedOut: boolean };
export type HookPayload = { workspace: string; tool?: string; args?: unknown; result?: unknown; session?: string };

const MAX_OUTPUT = 2000;
const DEFAULT_TIMEOUT = 10_000;

/** A missing file is an empty list; a malformed file is reported, not thrown. */
export function readHooks(path: string): { hooks: HookSpec[]; error?: string } {
  try {
    if (!existsSync(path)) return { hooks: [] };
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const list = Array.isArray(parsed) ? parsed : (parsed as { hooks?: unknown })?.hooks;
    if (!Array.isArray(list)) return { hooks: [], error: "hooks_not_a_list" };
    const hooks = list.filter((item): item is HookSpec => Boolean(item)
      && typeof (item as HookSpec).command === "string"
      && (item as HookSpec).command.trim() !== ""
      && HOOK_EVENTS.includes((item as HookSpec).event));
    return { hooks };
  } catch {
    return { hooks: [], error: "hooks_unreadable" };
  }
}

/** Write a starter file so the first edit is not a syntax lesson. */
export function writeHookTemplate(path: string): void {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ hooks: [
    { id: "example", event: "tool.before", command: "node hooks/check.js", onFailure: "warn", timeoutMs: 10000 },
  ] }, null, 2), "utf8");
}

function runOne(hook: HookSpec, payload: HookPayload): Promise<HookOutcome> {
  const id = String(hook.id || hook.command).slice(0, 60);
  const timeout = Math.min(60_000, Math.max(500, Number(hook.timeoutMs) || DEFAULT_TIMEOUT));
  return new Promise((resolve) => {
    let output = "";
    let timedOut = false;
    const child = spawn(hook.command, {
      shell: true,
      cwd: payload.workspace && existsSync(payload.workspace) ? payload.workspace : undefined,
      env: {
        ...process.env,
        ORBIT_HOOK_EVENT: hook.event,
        ORBIT_HOOK_WORKSPACE: payload.workspace,
        ORBIT_HOOK_TOOL: payload.tool || "",
        ORBIT_HOOK_SESSION: payload.session || "",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    // A shell on Windows outlives a plain kill: `node -e` keeps running and the tool
    // call waits for a hook the user already gave up on, so the whole tree goes.
    const stop = () => {
      if (!child.pid) return;
      try {
        if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        else child.kill("SIGKILL");
      } catch { try { child.kill(); } catch { /* already gone */ } }
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeout);
    const collect = (chunk: Buffer) => { if (output.length < MAX_OUTPUT) output += chunk.toString("utf8"); };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ id, event: hook.event, code: null, blocked: false, output: String(error.message).slice(0, MAX_OUTPUT), timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const failed = timedOut || code !== 0;
      resolve({
        id,
        event: hook.event,
        code,
        blocked: failed && hook.onFailure === "block" && hook.event === "tool.before",
        output: output.trim().slice(0, MAX_OUTPUT),
        timedOut,
      });
    });
    try { child.stdin?.end(JSON.stringify(payload)); } catch { /* the hook may not read it */ }
  });
}

/**
 * Run every hook for one event in order; stop at the first blocking result, because
 * a later hook cannot undo an earlier veto.
 */
export async function runHooks(path: string, event: HookEvent, payload: HookPayload, enabled: boolean): Promise<{ outcomes: HookOutcome[]; blocked?: HookOutcome }> {
  if (!enabled) return { outcomes: [] };
  const { hooks } = readHooks(path);
  const matching = hooks.filter((hook) => hook.event === event);
  const outcomes: HookOutcome[] = [];
  for (const hook of matching) {
    const outcome = await runOne(hook, payload);
    outcomes.push(outcome);
    if (outcome.blocked) return { outcomes, blocked: outcome };
  }
  return { outcomes };
}
