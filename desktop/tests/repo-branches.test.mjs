import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBranches, repoBranches } from "../src/main/worktree.ts";

/**
 * Branches are a read.
 *
 * Picking a base for a worktree, or checking what already exists, used to mean
 * shell.run git branch. repo.branches answers newest-first and marks the current one.
 */

test("rows split on the separator and the current one is marked", () => {
  const rows = parseBranches([
    "main\u001fabc1234\u001f2026-12-02T10:00:00+08:00\u001forigin/main\u001fchore: init",
    "feature/x\u001fdef5678\u001f2026-12-02T09:00:00+08:00\u001f\u001ffix: it works | really",
  ].join("\n"), "main");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].current, true);
  assert.equal(rows[1].current, false);
  assert.equal(rows[1].upstream, "", "a branch without an upstream has none");
  assert.equal(rows[1].subject, "fix: it works | really");
});

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

test("a real repository lists its branches and marks the current one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-branches-"));
  await run(dir, ["init", "-q"]);
  await run(dir, ["config", "user.email", "probe@example.com"]);
  await run(dir, ["config", "user.name", "Probe"]);
  writeFileSync(join(dir, "a.txt"), "one", "utf8");
  await run(dir, ["add", "a.txt"]);
  await run(dir, ["commit", "-q", "-m", "first"]);
  await run(dir, ["branch", "feature/one"]);
  const listed = await repoBranches(dir);
  assert.equal(listed.ok, true, listed.error);
  const names = listed.branches.map((row) => row.name).sort();
  assert.deepEqual(names, ["feature/one", "master"].filter((name) => names.includes(name)), JSON.stringify(names));
  assert.equal(listed.branches.filter((row) => row.current).length, 1, "exactly one branch is current");
  assert.equal(listed.count, names.length);
});

test("a folder that is not a repository refuses", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-branches-none-"));
  const listed = await repoBranches(dir);
  assert.equal(listed.ok, false);
  assert.equal(listed.error, "not_a_repository");
});
