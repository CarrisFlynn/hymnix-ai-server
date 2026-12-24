import { spawn } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Run the behaviour probes in order and report one line each.
 *
 * These are the scripts that answer "does this still work in the real app", as opposed
 * to the gate's unit tests. Some need a display and the packaged app (they are marked
 * electron), some are plain node; the list below is the asserting set — the screenshot
 * and debug helpers are deliberately left out.
 *
 * Usage: node scripts/audit/run-all.mjs [--only name,name] [--all]
 */

const HERE = resolve(process.cwd(), "scripts/audit");
const ASSERTING = [
  "local-tools-probe.mjs",
  "panel-cancel-probe.mjs",
  "panel-output-probe.mjs",
  "panel-fold-probe.mjs",
  "panel-memory-probe.mjs",
  "plan-persist-probe.mjs",
  "pty-reattach-probe.mjs",
  "automation-history-probe.mjs",
  "compaction-probe.mjs",
  "context-window-probe.mjs",
  "cost-probe.mjs",
  "diff-preview-probe.mjs",
  "export-probe.mjs",
  "html-export-probe.mjs",
  "sidechat-export-probe.mjs",
  "row-export-probe.mjs",
  "session-resume-probe.mjs",
  "usage-probe.mjs",
  "fanout-probe.mjs",
  "chat-retry-probe.mjs",
  "retry-probe.mjs",
  "retry-after-probe.mjs",
  "test-run-probe.mjs",
  "jobs-decode-probe.mjs",
  "job-tail-probe.mjs",
  "ansi-tail-probe.mjs",
  "rename-tool-probe.mjs",
  "lsp-rename-probe.mjs",
  "lsp-rename-apply-probe.mjs",
  "rename-conflict-probe.mjs",
  "rename-strict-probe.mjs",
  "session-title-probe.mjs",
  "share-steps-probe.mjs",
  "shell-spill-probe.mjs",
  "fs-read-window-probe.mjs",
  "repeat-reminder-probe.mjs",
  "tool-retention-probe.mjs",
  "compact-command-probe.mjs",
  "repo-search-filter-probe.mjs",
  "time-context-probe.mjs",
  "web-fetch-spill-probe.mjs",
  "web-html-probe.mjs",
  "project-instructions-probe.mjs",
  "target-probe.mjs",
  "schedule-tool-probe.mjs",
  "pin-race-probe.mjs",
  "readonly-approval-probe.mjs",
  "tool-error-probe.mjs",
  "fs-guard-probe.mjs",
  "repo-glob-probe.mjs",
  "repo-regex-probe.mjs",
  "edit-line-block-probe.mjs",
  "access-grant-probe.mjs",
  "skill-catalog-probe.mjs",
  "image-fit-probe.mjs",
  "fs-move-probe.mjs",
  "repo-search-skip-probe.mjs",
  "patch-tolerance-probe.mjs",
  "text-guard-probe.mjs",
  "fs-list-details-probe.mjs",
  "write-append-probe.mjs",
  "mcp-probe.mjs",
  "search-dirs-probe.mjs",
  "mcp-trust-probe.mjs",
  "shell-promote-probe.mjs",
  "tool-rounds-probe.mjs",
  "mcp-reload-probe.mjs",
  "search-depth-probe.mjs",
  "parallel-tools-probe.mjs",
  "mcp-spec-refresh-probe.mjs",
  "storage-full-probe.mjs",
  "ask-timeout-probe.mjs",
  "parallel-cap-probe.mjs",
  "repo-tree-dirs-probe.mjs",
  "skill-invocation-probe.mjs",
  "test-promote-probe.mjs",
  "slash-skills-probe.mjs",
  "search-clip-probe.mjs",
  "mcp-status-probe.mjs",
  "run-code-live-state-probe.mjs",
  "mcp-liveness-probe.mjs",
  "search-boundary-probe.mjs",
  "fs-window-boundary-probe.mjs",
  "fetch-boundary-probe.mjs",
  "skill-refresh-probe.mjs",
  "fs-stat-symlink-probe.mjs",
  "export-activity-probe.mjs",
  "environment-context-probe.mjs",
  "mcp-ping-probe.mjs",
  "symlink-walk-probe.mjs",
  "ask-escape-probe.mjs",
  "fs-list-symlink-probe.mjs",
  "fs-read-partial-probe.mjs",
  "repo-status-probe.mjs",
  "repo-diff-probe.mjs",
  "repo-log-probe.mjs",
  "uia-text-probe.mjs",
  "repo-branches-probe.mjs",
  "slash-git-probe.mjs",
  "slash-diff-probe.mjs",
  "search-whole-word-probe.mjs",
  "search-ignore-case-probe.mjs",
  "slash-test-probe.mjs",
  "repo-status-staged-probe.mjs",
  "sysinfo-probe.mjs",
  "diff-report-probe.mjs",
  "repo-diff-head-probe.mjs",
  "probe-registry-probe.mjs",
  "fs-write-create-only-probe.mjs",
  "repo-exclude-probe.mjs",
  "worktree-probe.mjs",
  "fs-remove-probe.mjs",
  "fs-move-link-probe.mjs",
  "job-output-window-probe.mjs",
  "agent-state-probe.mjs",
  "plan-todos-diff-probe.mjs",
  "shell-success-probe.mjs",
  "test-verdict-probe.mjs",
  "session-search-report-probe.mjs",
  "claude-pty-probe.mjs",
  "header-layout-probe.mjs",
  "typography-uniform-probe.mjs",
  "type-census-probe.mjs",
  "provider-onboarding-probe.mjs",
  "rewind-probe.mjs",
  "context-probe.mjs",
  "search-probe.mjs",
  "context-overview-probe.mjs",
  "sidechat-probe.mjs",
  "sub2api-probe.mjs",
  "media-generation-probe.mjs",
  "palette-pages-probe.mjs",
  "office-preview-probe.mjs",
  "narrow-sidebar-probe.mjs",
  "office-export-probe.mjs",
  "sidechat-rewind-probe.mjs",
  "sidechat-image-probe.mjs",
  "sidechat-todo-probe.mjs",
  "sidechat-goal-probe.mjs",
  "sidechat-present-probe.mjs",
  "sidechat-ask-probe.mjs",
  "redteam-probe.mjs",
];

/** Probes that run under plain node and finish in about a second: cheap enough for the gate. */
/** Plain-node probes only: an Electron launch is not cheap enough to repeat on every gate,
 *  and seven of them back to back made the group flaky (a launch would fail under load and
 *  take the gate red with a probe that passes on its own). The Electron probes still run in
 *  the full sweep: `node scripts/audit/run-all.mjs`. */
const FAST = ["lsp-rename-probe.mjs", "lsp-rename-apply-probe.mjs", "rename-conflict-probe.mjs", "rename-strict-probe.mjs", "shell-spill-probe.mjs", "fs-read-window-probe.mjs", "tool-retention-probe.mjs", "repo-search-filter-probe.mjs", "tool-error-probe.mjs", "fs-guard-probe.mjs", "repo-glob-probe.mjs", "repo-regex-probe.mjs", "edit-line-block-probe.mjs", "access-grant-probe.mjs", "fs-move-probe.mjs", "repo-search-skip-probe.mjs", "patch-tolerance-probe.mjs", "text-guard-probe.mjs", "fs-list-details-probe.mjs", "write-append-probe.mjs", "mcp-probe.mjs", "search-dirs-probe.mjs", "mcp-trust-probe.mjs", "shell-promote-probe.mjs", "search-depth-probe.mjs", "repo-tree-dirs-probe.mjs", "search-clip-probe.mjs", "search-boundary-probe.mjs", "fs-window-boundary-probe.mjs", "fetch-boundary-probe.mjs", "fs-stat-symlink-probe.mjs", "export-activity-probe.mjs", "symlink-walk-probe.mjs", "fs-list-symlink-probe.mjs", "fs-read-partial-probe.mjs", "repo-status-probe.mjs", "repo-diff-probe.mjs", "repo-log-probe.mjs", "repo-branches-probe.mjs", "search-whole-word-probe.mjs", "search-ignore-case-probe.mjs", "repo-status-staged-probe.mjs", "sysinfo-probe.mjs", "diff-report-probe.mjs", "repo-diff-head-probe.mjs", "probe-registry-probe.mjs", "fs-write-create-only-probe.mjs", "repo-exclude-probe.mjs", "fs-remove-probe.mjs", "fs-move-link-probe.mjs", "job-output-window-probe.mjs", "agent-state-probe.mjs", "plan-todos-diff-probe.mjs", "shell-success-probe.mjs", "test-verdict-probe.mjs", "session-search-report-probe.mjs", "claude-pty-probe.mjs"];

const args = process.argv.slice(2);
const onlyIndex = args.indexOf("--only");
const only = onlyIndex >= 0 && args[onlyIndex + 1] ? args[onlyIndex + 1].split(",").map((name) => name.trim()).filter(Boolean) : null;
const groupIndex = args.indexOf("--group");
const group = groupIndex >= 0 ? String(args[groupIndex + 1] || "") : "";
const all = args.includes("--all");
const available = new Set(readdirSync(HERE).filter((name) => name.endsWith(".mjs")));
// A probe file that nobody listed never runs, and nothing says so. Every round adds
// one, so the registry is checked before the run instead of being trusted.
const unregistered = [...available].filter((name) => name.endsWith("-probe.mjs") && !ASSERTING.includes(name)).sort();
const missing = ASSERTING.filter((name) => !available.has(name)).sort();
if (unregistered.length) console.error("audit: unregistered probe(s), not in ASSERTING: " + unregistered.join(", "));
if (missing.length) console.error("audit: ASSERTING names with no file: " + missing.join(", "));
if (unregistered.length || missing.length) process.exitCode = 1;
const chosen = group === "fast" ? FAST : group === "slow" ? ASSERTING.filter((name) => !FAST.includes(name)) : all ? [...available].filter((name) => /probe/.test(name)).sort() : ASSERTING;
const plan = chosen
  .filter((name) => available.has(name))
  .filter((name) => !only || only.some((needle) => name.includes(needle)));

/** The last line that looks like a result (a CAPS marker or JSON), for the summary. */
function resultLine(stdout, stderr) {
  const text = (stdout || "") + "\n" + (stderr || "");
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const marked = [...lines].reverse().find((line) => /^[A-Z][A-Z0-9_]{2,}\s+\{/.test(line));
  return (marked || lines[lines.length - 1] || "").slice(0, 150);
}

function runOne(name, timeoutMs) {
  return new Promise((settle) => {
    const child = spawn(process.execPath, [join(HERE, name)], { cwd: process.cwd(), env: { ...process.env }, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill(); } catch { /* already gone */ }
      settle({ name, ok: false, code: "timeout", line: "no result within " + Math.round(timeoutMs / 1000) + "s" });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("close", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      settle({ name, ok: code === 0, code: String(code), line: resultLine(stdout, stderr) });
    });
  });
}

/**
 * Electron probes talk to the dev hook. A production build strips it, so a probe run
 * straight after `pnpm check` (which ends with a production build) times out on a
 * window that never exposes __hymnixDev — a false failure that reads like a broken
 * feature. Rebuild the dev bundle once when the hook is missing.
 */
async function ensureDevBuild() {
  const bundle = join(process.cwd(), "dist", "renderer", "assets");
  let hasHook = false;
  try {
    for (const name of readdirSync(bundle)) {
      if (!name.endsWith(".js")) continue;
      if (readFileSync(join(bundle, name), "utf8").includes("__hymnixDev")) { hasHook = true; break; }
    }
  } catch { hasHook = false; }
  if (hasHook) return;
  console.log("audit: dev hook missing from dist, rebuilding the dev bundle first");
  await new Promise((done, fail) => {
    const child = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["run", "build:dev"], { stdio: "ignore", shell: process.platform === "win32" });
    child.on("exit", (code) => (code === 0 ? done() : fail(new Error("build:dev exited " + code))));
  });
}
if (plan.some((name) => (readFileSync(join(HERE, name), "utf8")).includes("@playwright/test"))) {
  await ensureDevBuild();
}
console.log("audit: " + plan.length + " probes" + (group ? " (" + group + ")" : ""));
const results = [];
for (const name of plan) {
  const started = Date.now();
  const result = await runOne(name, 90_000);
  results.push(result);
  console.log((result.ok ? "ok   " : "FAIL ") + name.padEnd(30) + (Date.now() - started + "ms").padStart(7) + "  " + result.line);
}
const failed = results.filter((row) => !row.ok);
// A probe that dies can leave its fixture behind (a language server may still hold a
// handle), and a leftover fixture would show up in search and in git status. Only the
// fixture names the probes create are removed: a user's own .hx-* file is not ours.
const FIXTURE = /^\.hx-(?:rename-shadow|rename-fixture|[\.a-z-]*fixture[\.a-z-]*|probe[\.a-z-]*|sample[\.a-z-]*|rename-sample)(?:\.[a-z]+)?$/i;
function cleanupFixtures() {
  let removed = 0;
  for (const name of readdirSync(process.cwd())) {
    if (!FIXTURE.test(name)) continue;
    try { rmSync(join(process.cwd(), name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); removed += 1; } catch { /* still held */ }
  }
  return removed;
}
const swept = cleanupFixtures();
if (swept) console.log("audit: removed " + swept + " leftover fixture(s)");
console.log("audit: " + (results.length - failed.length) + "/" + results.length + " probes answered");
if (failed.length) {
  console.log("audit: failed " + failed.map((row) => row.name + "(" + row.code + ")").join(", "));
  process.exitCode = 1;
}