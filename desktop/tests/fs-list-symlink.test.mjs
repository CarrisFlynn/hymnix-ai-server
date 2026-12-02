import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A link in a listing says what it is and what it reaches.
 *
 * readdir reports a junction as neither a directory nor a file, so fs.list details
 * typed it "other" with no size: the one field a caller uses to decide whether the
 * next call can read it or list it said nothing. The type now follows the link, and
 * the entry is marked as a link.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-list-link-"));
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "a.txt"), "hello", "utf8");
  writeFileSync(join(dir, "plain.txt"), "hi", "utf8");
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  symlinkSync(join(dir, "real", "a.txt"), join(dir, "alias.txt"), "file");
  configureTools(dir);
  return dir;
}

test("a directory link lists as a directory, marked as a link", async () => {
  workspace();
  const list = await callLocalTool("fs.list", { path: ".", details: true });
  assert.equal(list.ok, true, list.error);
  const linked = list.result.entries.find((row) => row.name === "linked");
  assert.equal(linked.type, "directory", JSON.stringify(linked));
  assert.equal(linked.symlink, true);
});

test("a file link lists as a file with its target size", async () => {
  workspace();
  const list = await callLocalTool("fs.list", { path: ".", details: true });
  const alias = list.result.entries.find((row) => row.name === "alias.txt");
  assert.equal(alias.type, "file", JSON.stringify(alias));
  assert.equal(alias.symlink, true);
  assert.equal(alias.bytes, 5);
});

test("an ordinary file is unchanged", async () => {
  workspace();
  const list = await callLocalTool("fs.list", { path: ".", details: true });
  const plain = list.result.entries.find((row) => row.name === "plain.txt");
  assert.deepEqual(plain, { name: "plain.txt", type: "file", bytes: 2 });
});
