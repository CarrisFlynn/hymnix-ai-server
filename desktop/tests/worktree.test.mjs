import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, isSafeRef, listWorktrees, removeWorktree } from "../src/main/worktree.ts";

/**
 * Worktrees: the guards matter more than the happy path.
 *
 * Creating one runs git with a model-supplied name and ref; removing one deletes a
 * directory. Neither had a test: the name shape, the ref shape, the refusal to remove
 * the checkout you are standing in, and the refusal to remove something that is not a
 * worktree are the whole safety story.
 */

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error, stdout) => settle({ ok: !error, out: String(stdout || "") }));
});

async function repo() {
  const dir = mkdtempSync(join(tmpdir(), "hx-worktree-"));
  await run(dir, ["init", "-q"]);
  await run(dir, ["config", "user.email", "probe@example.com"]);
  await run(dir, ["config", "user.name", "Probe"]);
  writeFileSync(join(dir, "a.txt"), "one", "utf8");
  await run(dir, ["add", "a.txt"]);
  await run(dir, ["commit", "-q", "-m", "first"]);
  return dir;
}

test("a ref that git would read as an option is refused", () => {
  assert.equal(isSafeRef("--force"), false);
  assert.equal(isSafeRef("-h"), false);
  assert.equal(isSafeRef(""), false);
  assert.equal(isSafeRef("main"), true);
  assert.equal(isSafeRef("feature/x"), true);
});

test("a worktree is created, listed and removed", async () => {
  const dir = await repo();
  const created = await createWorktree(dir, { name: "probe-one" });
  assert.equal(created.ok, true, created.error);
  assert.equal(existsSync(created.path), true);
  assert.equal(created.branch, "probe-one");
  const listed = await listWorktrees(dir);
  assert.equal(listed.ok, true);
  assert.equal(listed.worktrees.some((row) => row.branch === "probe-one"), true, JSON.stringify(listed.worktrees));
  const removed = await removeWorktree(dir, { path: created.path });
  assert.equal(removed.ok, true, removed.error);
  assert.equal(existsSync(created.path), false);
});

test("the main checkout is never removed", async () => {
  const dir = await repo();
  const refused = await removeWorktree(dir, { path: dir });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "refuses_main_checkout");
  assert.equal(existsSync(join(dir, "a.txt")), true);
});

test("a bad name, an unknown path and a non-repository are refused", async () => {
  const dir = await repo();
  const badName = await createWorktree(dir, { name: "Bad Name!" });
  assert.equal(badName.error, "invalid_name");
  const badRef = await createWorktree(dir, { name: "ok-name", from: "--force" });
  assert.equal(badRef.error, "invalid_ref");
  const unknown = await removeWorktree(dir, { path: join(dir, "not-a-worktree") });
  assert.equal(unknown.error, "not_a_worktree");
  const outside = mkdtempSync(join(tmpdir(), "hx-worktree-none-"));
  const noRepo = await createWorktree(outside, { name: "x" });
  assert.equal(noRepo.error, "not_a_repository");
});
