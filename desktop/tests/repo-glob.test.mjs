import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * repo.glob: discovery by pattern, the DSH glob way.
 *
 * dsh-tool-fs-search's glob is documented as: a pattern with no "/" matches basenames
 * at any depth, complete results stay modification-time ordered, and globMaxResults
 * bounds the page. Our repo.tree can only list (and stops at 2,000 paths) and
 * repo.search needs a literal to find — there was no way to ask "every *.md under
 * docs" without walking the tree by hand.
 */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-glob-"));
  for (const [name, body] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("a pattern with no slash matches the file name at any depth", async () => {
  workspace({
    "a.ts": "x",
    "src/b.ts": "x",
    "src/deep/c.ts": "x",
    "src/deep/note.md": "x",
    "src/keep.txt": "x",
  });
  const result = await callLocalTool("repo.glob", { pattern: "*.ts" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.result.entries.sort(), ["a.ts", "src/b.ts", "src/deep/c.ts"]);
});

test("a pattern with a slash is anchored to the workspace path", async () => {
  workspace({
    "docs/a.md": "x",
    "docs/guide/b.md": "x",
    "src/c.md": "x",
    "src/docs/d.md": "x",
  });
  const result = await callLocalTool("repo.glob", { pattern: "docs/**/*.md" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.result.entries.sort(), ["docs/a.md", "docs/guide/b.md"]);
});

test("results are newest first, and ties fall back to the path", async () => {
  const dir = workspace({ "old.ts": "x", "new.ts": "x", "tie-b.ts": "x", "tie-a.ts": "x" });
  const past = new Date(2020, 0, 1);
  const now = new Date(2024, 0, 1);
  utimesSync(join(dir, "old.ts"), past, past);
  utimesSync(join(dir, "new.ts"), now, now);
  utimesSync(join(dir, "tie-a.ts"), now, now);
  utimesSync(join(dir, "tie-b.ts"), now, now);
  const result = await callLocalTool("repo.glob", { pattern: "*.ts" });
  assert.deepEqual(result.result.entries.slice(0, 2).sort(), ["new.ts", "tie-a.ts"]);
  assert.equal(result.result.entries[3], "old.ts");
});

test("a page that was cut says how many matches it left out", async () => {
  workspace({ "a.ts": "x", "b.ts": "x", "c.ts": "x", "d.ts": "x" });
  const result = await callLocalTool("repo.glob", { pattern: "*.ts", limit: 2 });
  assert.equal(result.result.entries.length, 2);
  assert.equal(result.result.omitted, 2);
  assert.equal(result.result.total, 4);
  assert.equal(result.result.truncated, true);
  assert.match(String(result.result.notice), /Showing 2 of 4 files; 2 more were left out\./);
  assert.match(String(result.result.notice), /Raise limit/);
});

test("path searches one folder but still answers workspace-relative", async () => {
  workspace({ "src/a.ts": "x", "src/deep/b.ts": "x", "other/c.ts": "x" });
  const result = await callLocalTool("repo.glob", { pattern: "*.ts", path: "src" });
  assert.deepEqual(result.result.entries.sort(), ["src/a.ts", "src/deep/b.ts"]);
  assert.equal(result.result.path, "src");
});

test("node_modules is not part of the workspace walk", async () => {
  workspace({ "a.ts": "x", "node_modules/pkg/b.ts": "x" });
  const result = await callLocalTool("repo.glob", { pattern: "*.ts" });
  assert.deepEqual(result.result.entries, ["a.ts"]);
});

test("nothing found is an exact empty answer, not a truncation", async () => {
  workspace({ "a.ts": "x" });
  const result = await callLocalTool("repo.glob", { pattern: "*.rs" });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result.entries, []);
  assert.equal(result.result.total, 0);
  assert.equal(result.result.truncated, false);
  assert.equal(result.result.notice, undefined);
});

test("an empty pattern and a list are refused before the walk", async () => {
  workspace({ "a.ts": "x" });
  assert.equal((await callLocalTool("repo.glob", { pattern: "   " })).error, "pattern_required");
  assert.equal((await callLocalTool("repo.glob", { pattern: "*.ts,*.tsx" })).error, "pattern_list");
  assert.equal((await callLocalTool("repo.glob", { pattern: "!*.md" })).error, "pattern_negated");
});

test("a path outside the workspace is refused", async () => {
  workspace({ "a.ts": "x" });
  const result = await callLocalTool("repo.glob", { pattern: "*.ts", path: "../.." });
  assert.equal(result.error, "out_of_scope");
});
