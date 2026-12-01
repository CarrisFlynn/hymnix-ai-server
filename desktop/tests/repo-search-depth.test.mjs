import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * The walk had a fixed depth of 8 and said nothing about it.
 *
 * ripgrep walks as deep as the tree goes; a file twelve folders down simply did not
 * exist as far as our search was concerned, and the answer read as "not found". The
 * limit is now 24 and anything still deeper is counted and named.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-depth-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

const deepPath = (levels, name) => Array.from({ length: levels }, (_, index) => "d" + index).join("/") + "/" + name;
const deepBody = (levels) => Array.from({ length: levels }, (_, index) => "d" + index).join("\\");

test("a file twelve folders down is searched now", async () => {
  workspace({ [deepPath(12, "deep.ts")]: "const needle = 1;\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.equal(found.result.count, 1, JSON.stringify(found.result));
  assert.equal(found.result.results[0].rel, deepPath(12, "deep.ts"));
  assert.equal(found.result.depth_limited, undefined);
});

test("a tree deeper than the limit says so instead of pretending to be empty", async () => {
  // 26 levels: the walk stops at 24 and must count the folders it did not enter.
  workspace({ [deepPath(26, "too-deep.ts")]: "const needle = 1;\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.equal(found.result.count, 0);
  assert.ok(found.result.depth_limited >= 1, JSON.stringify(found.result.depth_limited));
  assert.equal(found.result.truncated, true, "the answer is not the whole tree");
  assert.match(String(found.result.notice), /deeper than 24 levels/);
});

test("glob obeys the same depth rule", async () => {
  workspace({ [deepPath(12, "deep.ts")]: "x", [deepPath(26, "too-deep.ts")]: "x" });
  const found = await callLocalTool("repo.glob", { pattern: "*.ts" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.entries, [deepPath(12, "deep.ts")]);
  assert.ok(found.result.depth_limited >= 1, JSON.stringify(found.result.depth_limited));
  assert.match(String(found.result.notice), /deeper than 24 levels/);
});

test("a shallow tree carries no depth field at all", async () => {
  workspace({ "a.ts": "needle\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.result.depth_limited, undefined);
  assert.equal(found.result.notice, undefined);
});
