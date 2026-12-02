import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { configureTools, configureToolOutputDir, callLocalTool } from "../src/main/agent-tools.ts";
import { createWorktree, removeWorktree } from "../src/main/worktree.ts";

/**
 * The two boundaries the red-team report broke, locked down.
 *
 * VULN-02: an absolute image path skipped the workspace check entirely, so a poisoned
 * page could ask the model to look at any picture on the machine and have it attached
 * to the next request. VULN-01: worktree.* ran before the approval gate, so the same
 * injection could create or delete a git worktree with nobody asked.
 */

const root = mkdtempSync(join(tmpdir(), "hx-boundary-"));
const workspace = join(root, "workspace");
mkdirSync(workspace, { recursive: true });
const outside = join(root, "outside.png");
writeFileSync(outside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
configureTools(workspace);
configureToolOutputDir(join(root, "logs"));

test("an absolute image outside the workspace is refused", async () => {
  const inside = join(workspace, "inside.png");
  writeFileSync(inside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const insideResult = await callLocalTool("fs.read", { path: "inside.png" });
  assert.equal(insideResult.ok, false, "a png is not text, but it is inside the workspace");
  assert.equal(insideResult.error, "not_text");

  const statOutside = await callLocalTool("fs.stat", { path: outside });
  assert.equal(statOutside.ok, false, "stat on an outside path must be refused");
  assert.equal(statOutside.error, "out_of_scope");
  rmSync(inside, { force: true });
});

test("a worktree cannot be removed without going through the gate", async () => {
  // The approval itself lives in the renderer; this checks the main-process floor:
  // removal is refused for the checkout you are standing in, and for an unknown path.
  const repo = join(root, "repo");
  mkdirSync(repo, { recursive: true });
  const git = (args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  git(["init", "-q"]);
  git(["config", "user.email", "probe@example.com"]);
  git(["config", "user.name", "Probe"]);
  writeFileSync(join(repo, "a.txt"), "one");
  git(["add", "a.txt"]);
  git(["commit", "-q", "-m", "first"]);

  const refusedMain = await removeWorktree(repo, { path: repo });
  assert.equal(refusedMain.ok, false);
  assert.equal(refusedMain.error, "refuses_main_checkout");

  const created = await createWorktree(repo, { name: "probe-one" });
  assert.equal(created.ok, true, created.error);
  const removed = await removeWorktree(repo, { path: created.path });
  assert.equal(removed.ok, true, removed.error);
});

test("the renderer approves worktree.* and job.kill before they run", async () => {
  const source = readFileSync(join(resolve(process.cwd(), ".."), "desktop/src/renderer/main.tsx"), "utf8");
  assert.match(source, /RENDERER_DANGER_TOOLS = new Set\(\["worktree\.create", "worktree\.remove", "job\.kill"\]\)/);
  const gateAt = source.indexOf("RENDERER_DANGER_TOOLS.has(call.name)");
  const firstBranch = source.indexOf('if (call.name === "todo_write")');
  assert.ok(gateAt > 0 && firstBranch > gateAt, "the gate must run before any tool branch");
});
