import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseNumstat, repoDiff } from "../src/main/worktree.ts";

/**
 * Reviewing your own work is a read, not a shell command.
 *
 * repo.status says which files differ; seeing the change itself needed shell.run git
 * diff, a danger tool that stops for approval. repo.diff answers with the counts and
 * the patch, capped, and says how big the full patch was.
 */

test("numstat counts files and lines, and marks binaries", () => {
  const stats = parseNumstat("12\t4\tsrc/a.ts\n-\t-\tlogo.png\n0\t3\tb.ts");
  assert.equal(stats.files, 3);
  assert.equal(stats.added, 12);
  assert.equal(stats.removed, 7);
  assert.equal(stats.binary, 1);
});

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error, stdout) => settle({ ok: !error, out: String(stdout || "") }));
});

async function repo() {
  const dir = mkdtempSync(join(tmpdir(), "hx-diff-"));
  await run(dir, ["init", "-q"]);
  await run(dir, ["config", "user.email", "probe@example.com"]);
  await run(dir, ["config", "user.name", "Probe"]);
  writeFileSync(join(dir, "a.txt"), "one\n", "utf8");
  await run(dir, ["add", "a.txt"]);
  await run(dir, ["commit", "-q", "-m", "first"]);
  return dir;
}

test("a clean tree has no patch", async () => {
  const dir = await repo();
  const diff = await repoDiff(dir);
  assert.equal(diff.ok, true, diff.error);
  assert.equal(diff.clean, true);
  assert.equal(diff.files, 0);
  assert.equal(diff.patch, "");
});

test("an edit shows its counts and its hunk", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "a.txt"), "one\ntwo\n", "utf8");
  const diff = await repoDiff(dir);
  assert.equal(diff.ok, true, diff.error);
  assert.equal(diff.files, 1);
  assert.equal(diff.added, 1);
  assert.match(String(diff.patch), /\+two/);
  assert.equal(diff.truncated, false);
});

test("a small budget cuts the patch at a line and says how big it was", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "a.txt"), Array.from({ length: 400 }, (_, index) => "line " + index).join("\n") + "\n", "utf8");
  const diff = await repoDiff(dir, { maxChars: 600 });
  assert.equal(diff.truncated, true);
  assert.ok(String(diff.patch).length <= 600, String(diff.patch.length));
  assert.equal(String(diff.patch).endsWith("\n"), true, "a cut ends on a line");
  assert.ok(Number(diff.patch_chars) > 600);
  assert.match(String(diff.notice), /Narrow path/);
});

test("the staged view is separate from the working tree", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "a.txt"), "one\ntwo\n", "utf8");
  await run(dir, ["add", "a.txt"]);
  const working = await repoDiff(dir);
  const staged = await repoDiff(dir, { staged: true });
  assert.equal(working.files, 0, "everything is staged");
  assert.equal(staged.files, 1);
  assert.match(String(staged.patch), /\+two/);
});

test("base: head sees staged and unstaged together", async () => {
  const dir = await repo();
  writeFileSync(join(dir, "a.txt"), "one\ntwo\n", "utf8");
  await run(dir, ["add", "a.txt"]);
  writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n", "utf8");
  const working = await repoDiff(dir);
  const staged = await repoDiff(dir, { staged: true });
  const head = await repoDiff(dir, { base: "head" });
  assert.equal(working.files, 1, "the unstaged change");
  assert.equal(staged.files, 1, "the staged one");
  assert.equal(head.files, 1);
  assert.equal(head.base, "head");
  assert.match(String(head.patch), /\+two/, "both edits are in the head view");
  assert.match(String(head.patch), /\+three/);
  assert.equal(working.base, "worktree", "the default stays the working tree");
});
