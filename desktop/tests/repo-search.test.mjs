import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/** repo.search, through the real handler, over real files in a temporary workspace. */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-search-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

test("a hit names its file, line and text", async () => {
  workspace({ "a.ts": "const one = 1;\nconst needle = 2;\nconst three = 3;\n" });
  const result = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(result.ok, true);
  assert.equal(result.result.count, 1);
  assert.deepEqual({ rel: result.result.results[0].rel, line: result.result.results[0].line }, { rel: "a.ts", line: 2 });
  assert.equal(result.result.results[0].before, undefined, "no context unless it was asked for");
  assert.equal(result.result.context, 0);
});

test("asked for context, a hit carries the lines around it", async () => {
  workspace({ "a.ts": "line one\nline two\nconst needle = 2;\nline four\nline five\n" });
  const result = await callLocalTool("repo.search", { q: "needle", context: 1 });
  const hit = result.result.results[0];
  assert.deepEqual(hit.before, ["line two"]);
  assert.deepEqual(hit.after, ["line four"]);
  assert.equal(result.result.context, 1);
});

test("context at the edges of a file does not invent lines", async () => {
  workspace({ "edge.ts": "needle at the top\nsecond\nthird\n" });
  const top = await callLocalTool("repo.search", { q: "needle", context: 2 });
  assert.deepEqual(top.result.results[0].before, []);
  assert.deepEqual(top.result.results[0].after, ["second", "third"]);

  workspace({ "tail.ts": "first\nsecond\nneedle at the bottom" });
  const bottom = await callLocalTool("repo.search", { q: "needle", context: 2 });
  assert.deepEqual(bottom.result.results[0].before, ["first", "second"]);
  assert.deepEqual(bottom.result.results[0].after, []);
});

test("the limit still caps the answer, and a context request is clamped", async () => {
  workspace({ "many.ts": "needle\nneedle\nneedle\nneedle\n" });
  const capped = await callLocalTool("repo.search", { q: "needle", limit: 2, context: 9 });
  assert.equal(capped.result.count, 2);
  assert.equal(capped.result.context, 3, "context is clamped to three lines");
  const empty = await callLocalTool("repo.search", { q: "" });
  assert.equal(empty.ok, false);
  assert.equal(empty.error, "query_required");
});

test("hits that sit together become one block, and distant ones stay apart", async () => {
  workspace({ "a.ts": "needle one\nline two\nneedle three\nline four\nline five\nline six\nline seven\nneedle eight\n" });
  const merged = await callLocalTool("repo.search", { q: "needle", context: 1, blocks: true });
  assert.equal(merged.result.merged, true);
  assert.equal(merged.result.blockCount, 2, JSON.stringify(merged.result.blocks));
  const [first, second] = merged.result.blocks;
  assert.equal(first.rel, "a.ts");
  assert.deepEqual([first.startLine, first.endLine], [1, 4], "the first two hits overlap into one block");
  assert.deepEqual(first.lines.map((row) => row.line), [1, 2, 3, 4]);
  assert.deepEqual(first.lines.filter((row) => row.hit).map((row) => row.line), [1, 3], "each hit is still marked");
  assert.deepEqual([second.startLine, second.endLine], [7, 8]);
});

test("blocks without context is the same answer as before", async () => {
  workspace({ "b.ts": "needle\nneedle\n" });
  const plain = await callLocalTool("repo.search", { q: "needle", blocks: true });
  assert.equal(plain.result.merged, false, "no context, nothing to merge");
  assert.equal(plain.result.count, 2);
  assert.equal(plain.result.results[0].before, undefined);
});

test("a block never grows past its line cap", async () => {
  const rows = Array.from({ length: 200 }, (_, index) => (index % 2 === 0 ? "needle" : "filler")).join("\n");
  workspace({ "big.ts": rows });
  const merged = await callLocalTool("repo.search", { q: "needle", context: 3, blocks: true, limit: 3 });
  for (const block of merged.result.blocks) assert.ok(block.lines.length <= 80, "a block stays readable");
});
