import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * repo.tree used to skip node_modules, dist and release in silence.
 *
 * The description said so; the answer did not. A model reading the tree concluded a
 * dependency was absent, while search and glob had already been taught to name what
 * they skipped (rounds 21 and 27). Same disclosure, same list.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-tree-dirs-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("a tree with vendored folders names them", async () => {
  workspace({ "src/app.ts": "x", "node_modules/dep/index.js": "x", "dist/bundle.js": "x", ".git/config": "x" });
  const tree = await callLocalTool("repo.tree", { depth: 4 });
  assert.equal(tree.ok, true, tree.error);
  assert.deepEqual(tree.result.skipped_dirs, ["dist", "node_modules"]);
  assert.match(String(tree.result.notice), /not listed/);
  assert.equal(tree.result.entries.some((row) => String(row).startsWith("node_modules")), false);
});

test("a workspace without those folders carries no note", async () => {
  workspace({ "src/app.ts": "x" });
  const tree = await callLocalTool("repo.tree", { depth: 4 });
  assert.equal(tree.result.skipped_dirs, undefined);
  assert.equal(tree.result.notice, undefined);
});

test("the retention notice and the skip note live together", async () => {
  const files = { "a/b/c/d/e.txt": "x" };
  for (let index = 0; index < 12; index += 1) files["file-" + index + ".txt"] = "x";
  workspace({ ...files, "node_modules/x/y.js": "x" });
  const tree = await callLocalTool("repo.tree", { depth: 8, limit: 5 });
  assert.equal(tree.result.omitted > 0, true, JSON.stringify(tree.result));
  assert.deepEqual(tree.result.skipped_dirs, ["node_modules"]);
  const notice = String(tree.result.notice);
  assert.match(notice, /left out|Showing/, notice);
  assert.match(notice, /not listed/, notice);
});
