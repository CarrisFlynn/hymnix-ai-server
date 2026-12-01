import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

// A range read used to be a slice of the first 200 KB: lines past that point were
// unreachable, so "ask for a range" could not deliver the range anyone wanted — the
// tail of a 3 MB build log, the middle of a generated file, a line cited by a compiler
// three quarters of the way in. Big files are now streamed and the window is real.

const root = mkdtempSync(join(tmpdir(), "hymnix-read-window-"));
configureTools(root);

const rows = (count) => Array.from({ length: count }, (_, index) => "line " + String(index + 1).padStart(6, "0") + " " + "x".repeat(40)).join("\n") + "\n";
// 60,000 rows of ~52 bytes: about 3 MB, far past the 200 KB the old slice stopped at.
const big = rows(60_000);
writeFileSync(join(root, "big.log"), big, "utf8");
writeFileSync(join(root, "big-crlf.log"), big.replaceAll("\n", "\r\n"), "utf8");
writeFileSync(join(root, "one-line.log"), "x".repeat(600_000), "utf8");
writeFileSync(join(root, "small.ts"), "one\ntwo\nthree\n", "utf8");

test("a range deep inside a big file reaches those lines", async () => {
  const { ok, result } = await callLocalTool("fs.read", { path: "big.log", start: 50_000, lines: 3, numbered: true });
  assert.equal(ok, true);
  assert.equal(result.windowed, true);
  assert.equal(result.start, 50_000);
  assert.equal(result.returned, 3);
  assert.match(result.text, /^50000\s+line 050000 /, "the first line is the one asked for, numbered by the file");
  assert.match(result.text, /50002\s+line 050002 /);
  assert.equal(result.totalLines, null, "a window that filled up does not pretend to know the total");
  assert.equal(result.truncated, true);
});

test("a range that runs to the end of a big file reports the true total", async () => {
  const { ok, result } = await callLocalTool("fs.read", { path: "big.log", start: 59_998, lines: 10 });
  assert.equal(ok, true);
  assert.equal(result.returned, 3, "two rows and the last one, no phantom line from the trailing newline");
  assert.equal(result.totalLines, 60_000);
  assert.equal(result.truncated, false);
  assert.match(result.text, /line 060000/);
});

test("the same range works on a CRLF file and normalises the endings", async () => {
  const { result } = await callLocalTool("fs.read", { path: "big-crlf.log", start: 45_000, lines: 2 });
  assert.equal(result.returned, 2);
  assert.ok(!result.text.includes("\r"), "the range normalises line endings, as the small-file path already did");
  assert.match(result.text, /line 045000/);
});

test("a whole big file is still head-truncated, and says so", async () => {
  const { result } = await callLocalTool("fs.read", { path: "big.log" });
  assert.equal(result.truncated, true);
  assert.equal(result.bytes, big.length);
  assert.equal(result.windowed, undefined, "no range asked for, no window used");
});

test("one enormous line is clipped instead of becoming the whole answer", async () => {
  const { result } = await callLocalTool("fs.read", { path: "one-line.log", start: 1, lines: 5 });
  assert.equal(result.returned, 1);
  assert.equal(result.clipped, true);
  assert.ok(result.text.length <= 200 * 1024, "the answer stays inside the read budget");
});

test("small files keep the exact behaviour they had", async () => {
  const { result } = await callLocalTool("fs.read", { path: "small.ts", start: 2, lines: 2, numbered: true });
  assert.equal(result.windowed, undefined, "a file that fits the window takes the old path");
  assert.equal(result.text, "2\ttwo\n3\tthree");
  assert.equal(result.totalLines, 3);
});

test("cleanup", () => {
  rmSync(root, { recursive: true, force: true });
});
