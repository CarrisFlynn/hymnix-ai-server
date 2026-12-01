import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { retainItems, retentionNotice } from "../src/main/retention.ts";

// A capped listing used to answer with no sign that it had been cut: fs.list returned
// 1,000 names for a folder of 1,200 and the model reported the missing 200 as absent,
// and repo.tree said "truncated" without saying how much. Both now report the exact
// count and the way to see the rest.

const root = mkdtempSync(join(tmpdir(), "hymnix-retention-"));
configureTools(root);

test("a folder with more entries than fit says exactly how many were left out", async () => {
  const folder = join(root, "many");
  mkdirSync(folder, { recursive: true });
  for (let index = 0; index < 1050; index += 1) writeFileSync(join(folder, "file-" + String(index).padStart(4, "0") + ".txt"), "x", "utf8");
  const { ok, result } = await callLocalTool("fs.list", { path: "many" });
  assert.equal(ok, true);
  assert.equal(result.entries.length, 1000);
  assert.equal(result.omitted, 50);
  assert.equal(result.truncated, true);
  assert.equal(result.exact, true);
  assert.match(result.notice, /Showing 1000 of 1050 entries; 50 more were left out\./);
  assert.match(result.notice, /sub-folder/, "the notice says what to do about it");
  assert.equal(result.path, "many");
});

test("a folder that fits is unchanged and carries no notice", async () => {
  mkdirSync(join(root, "few"), { recursive: true });
  writeFileSync(join(root, "few", "b.txt"), "x");
  writeFileSync(join(root, "few", "a.txt"), "x");
  const { result } = await callLocalTool("fs.list", { path: "few" });
  assert.deepEqual(result.entries, ["a.txt", "b.txt"], "still a sorted list of names");
  assert.equal(result.omitted, 0);
  assert.equal(result.truncated, false);
  assert.equal(result.notice, undefined);
});

// The tree walks the whole tool root, so it gets a root of its own: three folders of
// three files, twelve paths once the three folders are counted.
const treeRoot = mkdtempSync(join(tmpdir(), "hymnix-retention-tree-"));
for (const group of ["a", "b", "c"]) {
  mkdirSync(join(treeRoot, group), { recursive: true });
  for (const name of ["one", "two", "three"]) writeFileSync(join(treeRoot, group, name + ".ts"), "x", "utf8");
}

test("a tree that hits its limit reports the real number of paths", async () => {
  configureTools(treeRoot);
  try {
    const { ok, result } = await callLocalTool("repo.tree", { depth: 3, limit: 5 });
    assert.equal(ok, true);
    assert.equal(result.entries.length, 5);
    assert.equal(result.omitted, 7);
    assert.equal(result.exact, true, "the walk counted the whole tree, not just the window");
    assert.match(result.notice, /Showing 5 of 12 paths; 7 more were left out\./);
  } finally {
    configureTools(root);
  }
});

test("a tree that fits is unchanged", async () => {
  configureTools(treeRoot);
  try {
    const { result } = await callLocalTool("repo.tree", { depth: 2 });
    assert.equal(result.entries.length, 12);
    assert.equal(result.omitted, 0);
    assert.equal(result.truncated, false);
    assert.equal(result.notice, undefined);
    assert.equal(result.exact, true);
  } finally {
    configureTools(root);
  }
});

test("the retainer and its notice cover the edges", () => {
  const empty = retainItems([], 10);
  assert.deepEqual(empty.kept, []);
  assert.equal(retentionNotice({ what: "entries", retention: empty.retention, hint: "x" }), "", "nothing was left out, nothing to say");
  const exact = retentionNotice({ what: "entries", retention: { kept: 2, omitted: 3, exact: true }, hint: "Narrow it." });
  assert.equal(exact, "Showing 2 of 5 entries; 3 more were left out. Narrow it.");
  const lower = retentionNotice({ what: "paths", retention: { kept: 2000, omitted: 48000, exact: false }, hint: "Narrow it." });
  assert.equal(lower, "Showing the first 2000 paths; at least 48000 more were left out. Narrow it.", "an untrue precision is worse than a bound");
});

test("cleanup", () => {
  rmSync(root, { recursive: true, force: true });
  rmSync(treeRoot, { recursive: true, force: true });
});
