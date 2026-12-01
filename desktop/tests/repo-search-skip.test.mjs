import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * What repo.search could not read.
 *
 * ripgrep (the engine DSH's grep drives) answers a 2 MB log and ignores binary files;
 * our loop dropped anything over 1 MB with no word and matched NUL-filled files as if
 * they were text. "Not found" must not mean "never opened", so the answer now counts
 * every file it skipped and says why.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-search-skip-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  configureTools(dir);
  return dir;
}

test("a file over the size cap is counted, not reported as no match", async () => {
  const filler = "x".repeat(1023) + "\n";
  workspace({ "big.log": filler.repeat(1100) + "needle at the end\n", "small.txt": "needle here\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.rel), ["small.txt"]);
  assert.deepEqual(found.result.skipped, { large: 1, binary: 0, unreadable: 0 });
  assert.equal(found.result.truncated, true, "the answer is not the whole tree");
  assert.match(String(found.result.notice), /larger than 1 MB/);
  assert.match(String(found.result.notice), /fs\.read/);
});

test("a binary file is skipped instead of matched as mojibake", async () => {
  const binary = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]), Buffer.from("needle in a picture\n", "utf8")]);
  workspace({ "blob.png": binary, "text.txt": "needle in text\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.rel), ["text.txt"]);
  assert.deepEqual(found.result.skipped, { large: 0, binary: 1, unreadable: 0 });
  assert.match(String(found.result.notice), /binary file/);
  assert.equal(found.result.truncated, false, "skipping non-text is not a cut answer");
});

test("a clean search still reports zeros and no notice", async () => {
  workspace({ "a.ts": "const needle = 1;\n", "b.ts": "const other = 2;\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.skipped, { large: 0, binary: 0, unreadable: 0 });
  assert.equal(found.result.truncated, false);
  assert.equal(found.result.notice, undefined);
});

test("scanned counts only the files whose text was actually read", async () => {
  const filler = "x".repeat(1023) + "\n";
  workspace({
    "big.log": filler.repeat(1100) + "needle\n",
    "blob.bin": Buffer.concat([Buffer.from([0, 0, 0]), Buffer.from("needle\n", "utf8")]),
    "real.txt": "needle\n",
  });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.equal(found.result.scanned, 1, "one file was really searched");
  assert.equal(found.result.candidates, 3);
});

test("a regex search obeys the same skip rules", async () => {
  const filler = "x".repeat(1023) + "\n";
  workspace({ "big.log": filler.repeat(1100) + "async function load() {}\n", "app.ts": "async function load() {}\n" });
  const found = await callLocalTool("repo.search", { q: "^async function ", regex: true });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.rel), ["app.ts"]);
  assert.equal(found.result.skipped.large, 1);
  assert.match(String(found.result.notice), /larger than 1 MB/);
});
