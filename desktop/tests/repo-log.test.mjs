import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCommits, repoLog } from "../src/main/worktree.ts";

/**
 * History is a read.
 *
 * Understanding a change used to mean shell.run git log, a danger tool that stops for
 * approval. repo.log answers newest-first, says when older commits exist, and can be
 * narrowed to one path.
 */

test("rows split on the unit separator, subject intact", () => {
  const rows = parseCommits("abc1234\u001fAda\u001f2026-12-02T10:00:00+08:00\u001ffix: a | pipe in the subject");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].short, "abc1234");
  assert.equal(rows[0].author, "Ada");
  assert.equal(rows[0].subject, "fix: a | pipe in the subject");
});

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

async function repo(commits) {
  const dir = mkdtempSync(join(tmpdir(), "hx-log-"));
  await run(dir, ["init", "-q"]);
  await run(dir, ["config", "user.email", "probe@example.com"]);
  await run(dir, ["config", "user.name", "Probe"]);
  for (let index = 0; index < commits; index += 1) {
    writeFileSync(join(dir, "f.txt"), "v" + index, "utf8");
    await run(dir, ["add", "f.txt"]);
    await run(dir, ["commit", "-q", "-m", "commit " + index]);
  }
  return dir;
}

test("newest first, with the count asked for", async () => {
  const dir = await repo(3);
  const log = await repoLog(dir, { limit: 2 });
  assert.equal(log.ok, true, log.error);
  assert.equal(log.commits.length, 2);
  assert.equal(log.commits[0].subject, "commit 2");
  assert.equal(log.more, true, "an older commit exists");
  assert.match(String(log.notice), /older commits/);
});

test("a full history says there is no more", async () => {
  const dir = await repo(2);
  const log = await repoLog(dir, { limit: 10 });
  assert.equal(log.commits.length, 2);
  assert.equal(log.more, false);
  assert.equal(log.notice, undefined);
});

test("path narrows the history", async () => {
  const dir = await repo(2);
  writeFileSync(join(dir, "other.txt"), "x", "utf8");
  await run(dir, ["add", "other.txt"]);
  await run(dir, ["commit", "-q", "-m", "only other"]);
  const narrowed = await repoLog(dir, { path: "other.txt" });
  assert.equal(narrowed.commits.length, 1, JSON.stringify(narrowed.commits));
  assert.equal(narrowed.commits[0].subject, "only other");
});

test("a folder that is not a repository refuses", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-log-none-"));
  const log = await repoLog(dir);
  assert.equal(log.ok, false);
  assert.equal(log.error, "not_a_repository");
});
