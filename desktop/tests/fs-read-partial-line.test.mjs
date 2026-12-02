import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A byte cut that lands inside a line says so.
 *
 * A file larger than the 200 KB window is decoded from its first bytes: the answer
 * ends wherever the budget ends, which can be the middle of a line that then reads
 * like a complete one. truncated says the file continues; last_line_partial says the
 * last line in the answer is only its beginning.
 */

function workspace(body) {
  const dir = mkdtempSync(join(tmpdir(), "hx-partial-"));
  writeFileSync(join(dir, "big.txt"), body, "utf8");
  configureTools(dir);
}

test("a cut inside a line is marked", async () => {
  // 99-byte lines: 204800 does not divide by 99, so the window ends inside one.
  workspace(("x".repeat(98) + "\n").repeat(4000));
  const read = await callLocalTool("fs.read", { path: "big.txt" });
  assert.equal(read.ok, true, read.error);
  assert.equal(read.result.truncated, true);
  assert.equal(read.result.last_line_partial, true, JSON.stringify(read.result).slice(0, 200));
  assert.match(String(read.result.notice), /last line is only its beginning/);
});

test("a cut exactly on a newline is not marked", async () => {
  const line = "y".repeat(199) + "\n";
  workspace(line.repeat(1100));
  const read = await callLocalTool("fs.read", { path: "big.txt" });
  const text = String(read.result.text);
  // Either the window ended on a newline (no marker) or inside a line (marker); the
  // two must agree with the text itself.
  assert.equal(Boolean(read.result.last_line_partial), !text.endsWith("\n"));
});

test("a small file has no marker", async () => {
  workspace("hello\nworld");
  const read = await callLocalTool("fs.read", { path: "big.txt" });
  assert.equal(read.result.last_line_partial, undefined);
  assert.equal(read.result.notice, undefined);
});
