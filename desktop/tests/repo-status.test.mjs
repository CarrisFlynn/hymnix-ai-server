import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseStatus, repoStatus } from "../src/main/worktree.ts";

/**
 * The branch and what is dirty, without an approval prompt.
 *
 * A coding turn starts by asking where it is; the only way to answer used to be
 * shell.run git status, which is a danger tool and stops for a decision. This is a
 * read-only tool with the same answer, parsed once so every caller sees it the same.
 */

test("a clean repository", () => {
  const status = parseStatus("## main...origin/main\n");
  assert.equal(status.branch, "main");
  assert.equal(status.clean, true);
  assert.equal(status.ahead, 0);
  assert.equal(status.detached, false);
});
 
test("ahead, behind and changed files", () => {
  const status = parseStatus([
    "## feature/x...origin/feature/x [ahead 2, behind 1]",
    " M desktop/src/main/agent-tools.ts",
    "?? docs/new.md",
  ].join("\n"));
  assert.equal(status.branch, "feature/x");
  assert.equal(status.ahead, 2);
  assert.equal(status.behind, 1);
  assert.equal(status.clean, false);
  assert.equal(status.count, 2);
  assert.deepEqual(status.changed[1], { status: "??", index: "?", worktree: "?", path: "docs/new.md" });
});

test("a detached head has no branch name", () => {
  const status = parseStatus("## HEAD (no branch)\n");
  assert.equal(status.detached, true);
  assert.equal(status.branch, "");
});

test("the list is capped and says how much it left out", () => {
  const rows = ["## main"].concat(Array.from({ length: 5 }, (_, index) => " M file-" + index + ".ts"));
  const status = parseStatus(rows.join("\n"), 2);
  assert.equal(status.changed.length, 2);
  assert.equal(status.omitted, 3);
  assert.equal(status.count, 5);
});

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error, stdout) => settle({ ok: !error, out: String(stdout || "") }));
});

test("a real repository reports its branch and its dirty file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-status-"));
  await run(dir, ["init", "-q"]);
  await run(dir, ["config", "user.email", "probe@example.com"]);
  await run(dir, ["config", "user.name", "Probe"]);
  writeFileSync(join(dir, "a.txt"), "one", "utf8");
  await run(dir, ["add", "a.txt"]);
  await run(dir, ["commit", "-q", "-m", "first"]);
  writeFileSync(join(dir, "a.txt"), "two", "utf8");
  const status = await repoStatus(dir);
  assert.equal(status.ok, true, status.error);
  assert.equal(status.status.clean, false);
  assert.equal(status.status.changed.some((row) => row.path === "a.txt"), true, JSON.stringify(status.status));
});

test("the two porcelain columns stay separate", () => {
  const status = parseStatus([
    "## main",
    "M  staged-only.ts",
    " M unstaged-only.ts",
    "MM both.ts",
    "?? new.ts",
  ].join("\n"));
  const by = (name) => status.changed.find((row) => row.path === name);
  assert.deepEqual([by("staged-only.ts").index, by("staged-only.ts").worktree], ["M", ""]);
  assert.deepEqual([by("unstaged-only.ts").index, by("unstaged-only.ts").worktree], ["", "M"]);
  assert.deepEqual([by("both.ts").index, by("both.ts").worktree], ["M", "M"]);
  assert.equal(by("new.ts").status, "??");
  assert.equal(by("staged-only.ts").status, "M", "the combined code still reads as before");
});
