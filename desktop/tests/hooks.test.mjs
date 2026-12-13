import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHooks, runHooks, writeHookTemplate } from "../src/main/hooks.ts";

/**
 * Hooks run shell commands on the user's machine, so the contract has to be exact:
 * a missing file does nothing, a malformed file does nothing, "block" blocks only
 * tool.before, and a hung hook is killed instead of stalling the tool call.
 *
 * Every command below is a tiny .js file rather than an inline -e expression: shell
 * quoting differs between platforms, and the point of these tests is the runner.
 */
// Await the body before cleaning up: a synchronous try/finally around an async
// callback deletes the folder while the hooks are still running.
const withDir = async (run) => {
  const dir = mkdtempSync(join(tmpdir(), "hx-hooks-"));
  try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const write = (path, hooks) => writeFileSync(path, JSON.stringify({ hooks }), "utf8");
const script = (dir, name, body) => {
  const file = join(dir, name);
  writeFileSync(file, body, "utf8");
  return 'node "' + file.replace(/\\/g, "/") + '"';
};
const payload = { workspace: process.cwd(), tool: "fs.read", args: {} };

test("a missing file has no hooks", () => withDir((dir) => {
  assert.deepEqual(readHooks(join(dir, "hooks.json")).hooks, []);
}));

test("a malformed file reports instead of throwing", () => withDir((dir) => {
  const path = join(dir, "hooks.json");
  writeFileSync(path, "{oops", "utf8");
  const result = readHooks(path);
  assert.deepEqual(result.hooks, []);
  assert.equal(result.error, "hooks_unreadable");
}));

test("hooks without a command or with an unknown event are dropped", () => withDir((dir) => {
  const path = join(dir, "hooks.json");
  write(path, [{ event: "tool.before", command: "  " }, { event: "nope", command: "echo hi" }, { event: "tool.after", command: "echo ok" }]);
  assert.deepEqual(readHooks(path).hooks.map((h) => h.event), ["tool.after"]);
}));

test("disabled hooks do not run", () => withDir(async (dir) => {
  const path = join(dir, "hooks.json");
  const marker = join(dir, "ran.txt");
  const command = script(dir, "mark.js", "require('fs').writeFileSync(process.argv[2], '1')") + ' "' + marker.replace(/\\/g, "/") + '"';
  write(path, [{ event: "tool.before", command }]);
  const result = await runHooks(path, "tool.before", payload, false);
  assert.deepEqual(result.outcomes, []);
  assert.equal(existsSync(marker), false);
}));

test("a failing before-hook blocks, a failing after-hook does not", () => withDir(async (dir) => {
  const path = join(dir, "hooks.json");
  const fail = script(dir, "fail.js", "process.exit(3)");
  write(path, [
    { event: "tool.before", command: fail, onFailure: "block", id: "veto" },
    { event: "tool.after", command: fail, onFailure: "block", id: "late" },
  ]);
  const before = await runHooks(path, "tool.before", payload, true);
  assert.equal(before.blocked?.id, "veto");
  assert.equal(before.blocked?.code, 3);
  const after = await runHooks(path, "tool.after", payload, true);
  assert.equal(after.blocked, undefined);
  assert.equal(after.outcomes.length, 1);
}));

test("a hook receives the event, the tool and the payload", () => withDir(async (dir) => {
  const path = join(dir, "hooks.json");
  const out = join(dir, "env.txt").replace(/\\/g, "/");
  const command = script(dir, "env.js", "require('fs').writeFileSync(process.argv[2], process.env.ORBIT_HOOK_EVENT + ':' + process.env.ORBIT_HOOK_TOOL + ':' + require('fs').readFileSync(0, 'utf8'))") + ' "' + out + '"';
  write(path, [{ event: "tool.before", command }]);
  await runHooks(path, "tool.before", payload, true);
  const written = readFileSync(out, "utf8");
  assert.ok(written.startsWith("tool.before:fs.read:"), written.slice(0, 60));
  assert.ok(written.includes('"tool":"fs.read"'), "the payload arrives on stdin");
}));

test("a hung hook is killed by its timeout", () => withDir(async (dir) => {
  const path = join(dir, "hooks.json");
  const hang = script(dir, "hang.js", "setTimeout(() => {}, 60000)");
  write(path, [{ event: "tool.before", command: hang, timeoutMs: 400, onFailure: "block" }]);
  const started = Date.now();
  const result = await runHooks(path, "tool.before", payload, true);
  assert.equal(result.blocked?.timedOut, true);
  assert.ok(Date.now() - started < 8000, "should not wait for the hook");
}));

test("the template writes once and never overwrites", () => withDir((dir) => {
  const path = join(dir, "hooks.json");
  writeHookTemplate(path);
  const first = readFileSync(path, "utf8");
  writeFileSync(path, '{"hooks":[]}', "utf8");
  writeHookTemplate(path);
  assert.equal(readFileSync(path, "utf8"), '{"hooks":[]}');
  assert.ok(first.includes("tool.before"));
}));
