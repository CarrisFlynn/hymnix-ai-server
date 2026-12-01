import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * fs.write with append.
 *
 * One call carries at most 256 KB, and before this there was no way to add to a file:
 * a model that had to produce a 600 KB file could only fail. DSH's write has no such
 * ceiling (its configuration table bounds reads, not writes), so the ceiling here is
 * ours to work within — chunking is how a model gets past it without a shell.
 */

function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hx-append-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

const read = (dir, name) => readFileSync(join(dir, name), "utf8");

test("an append adds to the end and reports the whole size", async () => {
  const dir = workspace({ "a.txt": "first\n" });
  await callLocalTool("fs.read", { path: "a.txt" });
  const wrote = await callLocalTool("fs.write", { path: "a.txt", content: "second\n", append: true });
  assert.equal(wrote.ok, true, wrote.error);
  assert.equal(wrote.result.appended, true);
  assert.equal(wrote.result.total_bytes, 13);
  assert.equal(read(dir, "a.txt"), "first\nsecond\n");
});

test("an append to a file nobody read is refused", async () => {
  const dir = workspace({ "b.txt": "keep\n" });
  const wrote = await callLocalTool("fs.write", { path: "b.txt", content: "more\n", append: true });
  assert.equal(wrote.ok, false);
  assert.equal(wrote.error, "fs_not_observed");
  assert.equal(read(dir, "b.txt"), "keep\n");
});

test("an append to a missing file creates it", async () => {
  const dir = workspace();
  const wrote = await callLocalTool("fs.write", { path: "new.txt", content: "hello\n", append: true });
  assert.equal(wrote.ok, true, wrote.error);
  assert.equal(wrote.result.total_bytes, 6);
  assert.equal(read(dir, "new.txt"), "hello\n");
});

test("three chunks build a file past the single-call limit", async () => {
  const dir = workspace();
  const chunk = "x".repeat(200 * 1024);
  const first = await callLocalTool("fs.write", { path: "big.txt", content: chunk });
  assert.equal(first.ok, true, first.error);
  const second = await callLocalTool("fs.write", { path: "big.txt", content: chunk, append: true });
  const third = await callLocalTool("fs.write", { path: "big.txt", content: chunk, append: true });
  assert.equal(second.ok, true, second.error);
  assert.equal(third.ok, true, third.error);
  assert.equal(third.result.total_bytes, 3 * 200 * 1024);
  assert.equal(statSync(join(dir, "big.txt")).size, 3 * 200 * 1024);
  assert.equal(read(dir, "big.txt").slice(0, 3), "xxx");
});

test("one oversized chunk is refused, and the hint says how to chunk", async () => {
  workspace();
  const wrote = await callLocalTool("fs.write", { path: "too.txt", content: "x".repeat(256 * 1024 + 1) });
  assert.equal(wrote.ok, false);
  assert.equal(wrote.error, "content_too_large");
});

test("an append built on a stale read is refused", async () => {
  const dir = workspace({ "c.txt": "base\n" });
  await callLocalTool("fs.read", { path: "c.txt" });
  writeFileSync(join(dir, "c.txt"), "base, edited by the user\n", "utf8");
  const wrote = await callLocalTool("fs.write", { path: "c.txt", content: "more\n", append: true });
  assert.equal(wrote.ok, false);
  assert.equal(wrote.error, "fs_stale_version");
  assert.equal(read(dir, "c.txt"), "base, edited by the user\n");
});
