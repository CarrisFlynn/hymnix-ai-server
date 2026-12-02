import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * "find X but not the tests" is half of every real search.
 *
 * include could narrow to one glob; there was no way to say "not these", so a model
 * looked at test files it had just been told to ignore, or ran the search twice.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-exclude-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("repo.search skips what the exclude glob names", async () => {
  workspace({ "src/a.ts": "needle\n", "src/a.test.ts": "needle\n", "docs/guide.ts": "needle\n" });
  const all = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(all.result.count, 3);
  const narrowed = await callLocalTool("repo.search", { q: "needle", exclude: "*.test.ts" });
  const files = narrowed.result.results.map((row) => row.rel).sort();
  assert.deepEqual(files, ["docs/guide.ts", "src/a.ts"]);
});

test("repo.glob skips the same way", async () => {
  workspace({ "a.ts": "x", "a.test.ts": "x" });
  const all = await callLocalTool("repo.glob", { pattern: "*.ts" });
  assert.equal(all.result.count, 2);
  const narrowed = await callLocalTool("repo.glob", { pattern: "*.ts", exclude: "*.test.ts" });
  assert.deepEqual(narrowed.result.entries, ["a.ts"]);
});

test("a malformed exclude is refused like a malformed include", async () => {
  workspace({ "a.ts": "x" });
  const refused = await callLocalTool("repo.search", { q: "x", exclude: "a.ts,b.ts" });
  assert.equal(refused.ok, false, JSON.stringify(refused.result));
});
