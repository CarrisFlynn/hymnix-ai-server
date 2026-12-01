import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/** repo.search, through the real handler, over real files in a temporary workspace. */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-search-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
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

test("include keeps the search to the files the caller meant", async () => {
  workspace({
    "app.ts": "const needle = 1;\n",
    "readme.md": "needle in prose\n",
    "src/deep/mod.ts": "const needle = 2;\n",
    "src/notes.md": "needle in notes\n",
  });
  const typed = await callLocalTool("repo.search", { q: "needle", include: "*.ts" });
  assert.equal(typed.ok, true);
  assert.deepEqual(typed.result.results.map((hit) => hit.rel).sort(), ["app.ts", "src/deep/mod.ts"], "a pattern with no slash matches at any depth");
  const subtree = await callLocalTool("repo.search", { q: "needle", include: "src/**/*.md" });
  assert.deepEqual(subtree.result.results.map((hit) => hit.rel), ["src/notes.md"], "** spans directories, and the slash anchors the pattern");
  assert.equal(subtree.result.truncated, false);
});

test("an include that would be silently misread is refused instead", async () => {
  workspace({ "a.ts": "needle\n" });
  const negated = await callLocalTool("repo.search", { q: "needle", include: "!*.ts" });
  assert.equal(negated.ok, false);
  assert.equal(negated.error, "include_negated");
  const list = await callLocalTool("repo.search", { q: "needle", include: "*.ts,*.tsx" });
  assert.equal(list.error, "include_list");
  const spaced = await callLocalTool("repo.search", { q: "needle", include: "*.ts *.tsx" });
  assert.equal(spaced.error, "include_whitespace");
  const blank = await callLocalTool("repo.search", { q: "needle", include: "   " });
  assert.equal(blank.ok, true, "a blank include is no filter, not an error");
});

test("a scan that stops at the limit says how much it never read", async () => {
  const files = {};
  for (let index = 0; index < 5; index += 1) files["file-" + index + ".ts"] = "const needle = " + index + ";\n";
  workspace(files);
  const stopped = await callLocalTool("repo.search", { q: "needle", limit: 1 });
  assert.equal(stopped.result.count, 1);
  assert.equal(stopped.result.truncated, true, "a cut answer must not read as a complete one");
  assert.equal(stopped.result.scanned, 1);
  assert.equal(stopped.result.candidates, 5);
  assert.match(stopped.result.notice, /stopped after 1 of 5 matching files once 1 hit was found/);
  assert.match(stopped.result.notice, /raise limit/);
  const whole = await callLocalTool("repo.search", { q: "needle", limit: 50 });
  assert.equal(whole.result.truncated, false);
  assert.equal(whole.result.notice, undefined);
  assert.equal(whole.result.scanned, 5, "a finished scan does not claim to have skipped anything");
});

test("path keeps the search inside one folder", async () => {
  workspace({
    "a.ts": "needle a\n",
    "src/b.ts": "needle b\n",
    "src/deep/c.ts": "needle c\n",
  });
  const inside = await callLocalTool("repo.search", { q: "needle", path: "src" });
  assert.equal(inside.ok, true);
  assert.deepEqual(inside.result.results.map((hit) => hit.rel).sort(), ["src/b.ts", "src/deep/c.ts"]);
  assert.equal(inside.result.from, "src", "the answer says which folder it searched");
  const file = await callLocalTool("repo.search", { q: "needle", path: "a.ts" });
  assert.equal(file.ok, false);
  assert.equal(file.error, "not_a_directory");
  const escape = await callLocalTool("repo.search", { q: "needle", path: "../.." });
  assert.equal(escape.ok, false);
  assert.equal(escape.error, "out_of_scope", "a folder outside the workspace is still refused");
});

test("a file list that fills up is reported, not hidden", async () => {
  const files = {};
  for (let index = 0; index < 5; index += 1) files["f" + index + ".ts"] = "needle\n";
  workspace(files);
  const capped = await callLocalTool("repo.search", { q: "needle", max_files: 2 });
  assert.equal(capped.result.filesCapped, true);
  assert.equal(capped.result.truncated, true, "an answer about part of the tree must not read as the whole tree");
  assert.match(capped.result.notice, /file list stopped at 2 paths under \./);
  assert.match(capped.result.notice, /raise max_files/);
  assert.ok(capped.result.scanned <= 2);
  const whole = await callLocalTool("repo.search", { q: "needle", max_files: 100 });
  assert.equal(whole.result.filesCapped, false);
  assert.equal(whole.result.truncated, false);
  assert.equal(whole.result.notice, undefined);
  assert.equal(whole.result.scanned, 5);
});
