import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A link to a folder is a folder in the tree.
 *
 * walk() marked directories with a trailing slash, and a junction is not a directory
 * entry: the tree listed it as a bare name, which reads as a file with no contents.
 * The walk still does not enter it, so a cycle cannot run away.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-walk-link-"));
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "a.txt"), "x", "utf8");
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  configureTools(dir);
  return dir;
}

test("the link carries the folder slash and is not entered", async () => {
  workspace();
  const tree = await callLocalTool("repo.tree", { depth: 4 });
  const entries = tree.result.entries;
  assert.ok(entries.includes("linked/"), JSON.stringify(entries));
  assert.ok(entries.includes("real/a.txt"));
  assert.equal(entries.includes("linked/a.txt"), false, "links are shown, not walked");
});

test("a file link stays a file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-walk-filelink-"));
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "a.txt"), "x", "utf8");
  symlinkSync(join(dir, "real", "a.txt"), join(dir, "alias.txt"), "file");
  configureTools(dir);
  const tree = await callLocalTool("repo.tree", { depth: 4 });
  assert.ok(tree.result.entries.includes("alias.txt"), JSON.stringify(tree.result.entries));
  assert.equal(tree.result.entries.includes("alias.txt/"), false);
});
