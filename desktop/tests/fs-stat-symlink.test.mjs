import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * fs.stat answers about the path that was asked about.
 *
 * safePath resolves every path before it checks the sandbox, so a stat on a link used
 * to describe the target as if it were the link. A model checking "is this a link?"
 * got a plain answer and a path that had quietly become a different one.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-stat-link-"));
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "inside.txt"), "x", "utf8");
  configureTools(dir);
  return dir;
}

test("a plain file carries no link fields", async () => {
  workspace();
  const stat = await callLocalTool("fs.stat", { path: "real/inside.txt" });
  assert.equal(stat.ok, true, stat.error);
  assert.equal(stat.result.symlink, undefined);
  assert.equal(stat.result.isDir, false);
});

test("a link is reported as one, with its target", async () => {
  const dir = workspace();
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  const stat = await callLocalTool("fs.stat", { path: "linked" });
  assert.equal(stat.ok, true, stat.error);
  assert.equal(stat.result.symlink, true, JSON.stringify(stat.result));
  assert.equal(stat.result.isDir, true, "the target is a directory");
  assert.equal(String(stat.result.target).endsWith("real"), true, String(stat.result.target));
});

test("the sandbox still refuses a link that leaves the workspace", async () => {
  workspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-stat-outside-"));
  const dir = join(outside, "elsewhere");
  mkdirSync(dir, { recursive: true });
  const root = mkdtempSync(join(tmpdir(), "hx-stat-root-"));
  configureTools(root);
  symlinkSync(dir, join(root, "escape"), "junction");
  const stat = await callLocalTool("fs.stat", { path: "escape" });
  assert.equal(stat.ok, false, JSON.stringify(stat.result));
  assert.match(String(stat.error), /out_of_scope/);
});
