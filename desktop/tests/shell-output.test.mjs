import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureToolOutputDir, configureTools, writeToolLog } from "../src/main/agent-tools.ts";
import "../src/main/agent-shell.ts";

// A long command used to come back as its first 64 KB, which is the one part of a
// failing build that never says why it failed: the reason is on the last lines. The
// answer now carries the tail and the complete text lands in a log file, so nothing
// the command printed is lost.

const root = mkdtempSync(join(tmpdir(), "hymnix-shell-root-"));
const logs = join(tmpdir(), "hymnix-shell-logs-" + process.pid);
configureTools(root);
configureToolOutputDir(logs);

writeFileSync(join(root, "say.mjs"), 'process.stdout.write("SHORT-' + "OK" + '");\n', "utf8");
writeFileSync(join(root, "emit.mjs"), [
  'const out = process.stdout;',
  'out.write("HEAD-MARKER\\n");',
  'for (let i = 0; i < 4000; i += 1) out.write("row " + i + " " + "x".repeat(60) + "\\n");',
  'out.write("TAIL-MARKER\\n");',
].join("\n"), "utf8");

const run = (command) => callLocalTool("shell.run", { command, timeout_s: 30 });

test("a short answer comes back whole and writes no log", async () => {
  const { ok, result } = await run("node say.mjs");
  assert.equal(ok, true);
  assert.equal(result.stdout.trim(), "SHORT-OK");
  assert.equal(result.truncated, false);
  assert.equal(result.log_path, undefined, "a small command must not leave a file behind");
});

test("a long answer keeps its tail, where a failure prints, and says how big it was", async () => {
  const { ok, result } = await run("node emit.mjs");
  assert.equal(ok, true);
  assert.equal(result.truncated, true);
  assert.ok(result.stdout.includes("TAIL-MARKER"), "the last lines are the ones worth keeping");
  assert.ok(!result.stdout.includes("HEAD-MARKER"), "the head is the part that gets dropped");
  assert.ok(result.stdout_bytes > 200_000, "the real byte count, not the size of the trimmed answer");
  assert.ok(result.stdout.length <= 64 * 1024, "the answer itself stays inside the context budget");
  assert.equal(result.trimmed, "tail");
});

test("the complete output is on disk and fs.read can open it", async () => {
  const { ok, result } = await run("node emit.mjs");
  assert.equal(ok, true);
  assert.ok(result.log_path && existsSync(result.log_path), "the log the answer points at exists");
  const body = readFileSync(result.log_path, "utf8");
  assert.ok(body.includes("HEAD-MARKER"), "the log keeps the part the answer dropped");
  assert.ok(body.includes("TAIL-MARKER"));
  assert.ok(body.includes("$ node emit.mjs"), "the log names the command it belongs to");
  const read = await callLocalTool("fs.read", { path: result.log_path });
  assert.equal(read.ok, true);
  assert.ok(read.result.text.includes("HEAD-MARKER"));
  assert.equal(read.result.path, result.log_path, "an outside path is named in full, not as ../../");
});

test("log files do not pile up", async () => {
  rmSync(logs, { recursive: true, force: true });
  for (let i = 0; i < 45; i += 1) {
    assert.ok(writeToolLog("prune", "entry " + i).length > 0);
    await new Promise((settle) => setTimeout(settle, 2));
  }
  const left = readdirSync(logs).filter((name) => name.endsWith(".log"));
  assert.ok(left.length <= 40, "the newest 40 logs survive, the rest is removed: " + left.length);
  assert.ok(left.length >= 39, "pruning keeps a useful window, it does not wipe the folder");
});

test("a log that cannot be written is admitted, not hidden", async () => {
  // Point the log at a path under a regular file: mkdirSync fails the way a full or
  // unreadable profile does, and the answer must still carry the command's result.
  writeFileSync(join(root, "blocker"), "not a directory", "utf8");
  configureToolOutputDir(join(root, "blocker", "logs"));
  try {
    const { ok, result } = await run("node emit.mjs");
    assert.equal(ok, true, "the command still succeeded");
    assert.equal(result.truncated, true);
    assert.equal(result.log_path, "");
    assert.equal(result.log_unavailable, true, "the answer says the rest was not stored");
    assert.equal(result.exit_code, 0);
  } finally {
    configureToolOutputDir(logs);
  }
});

test("fs.read still refuses a path outside the workspace and outside the logs", async () => {
  const outside = mkdtempSync(join(tmpdir(), "hymnix-shell-secret-"));
  writeFileSync(join(outside, "secret.txt"), "do not read me", "utf8");
  const read = await callLocalTool("fs.read", { path: join(outside, "secret.txt") });
  assert.equal(read.ok, false);
  assert.equal(read.error, "out_of_scope");
  rmSync(outside, { recursive: true, force: true });
});

test("cleanup", () => {
  rmSync(root, { recursive: true, force: true });
  rmSync(logs, { recursive: true, force: true });
});
