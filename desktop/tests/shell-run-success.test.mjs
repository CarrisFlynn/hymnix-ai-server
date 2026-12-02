import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import "../src/main/agent-shell.ts";

/**
 * A finished call is not a successful command.
 *
 * shell.run always answered ok:true — the shell did answer. A failing command differed
 * only in exit_code, so a model skimming the envelope could report a red build as green.
 * success now carries the command's own verdict, and a non-zero exit says so.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-shell-success-"));
  configureTools(dir);
  return dir;
}

test("a failing command says success is false", async () => {
  workspace();
  const run = await callLocalTool("shell.run", { command: "exit 3" });
  assert.equal(run.ok, true, "the call itself succeeded");
  assert.equal(run.result.success, false);
  assert.equal(run.result.exit_code, 3);
  assert.match(String(run.result.note), /exited 3/);
});

test("a passing command says success is true and has no note", async () => {
  workspace();
  const run = await callLocalTool("shell.run", { command: "echo hi" });
  assert.equal(run.result.success, true);
  assert.equal(run.result.note, undefined);
  assert.match(String(run.result.stdout), /hi/);
});
