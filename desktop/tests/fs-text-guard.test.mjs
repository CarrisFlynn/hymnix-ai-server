import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A read returns the file's real text, or says it is not text.
 *
 * Decoding leniently turns every invalid byte into U+FFFD, so a PNG or a GBK document
 * arrived as prose with holes in it and the model reasoned about text that does not
 * exist. DSH's local provider samples 8192 bytes for NUL and rejects the rest with
 * FS_NOT_TEXT; these cases pin the same rule on every read path here.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-text-guard-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  configureTools(dir);
  return dir;
}

test("a file with NUL in its head is not text", async () => {
  workspace({ "blob.bin": Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64), Buffer.from("hello\n", "utf8")]) });
  const read = await callLocalTool("fs.read", { path: "blob.bin" });
  assert.equal(read.ok, false);
  assert.equal(read.error, "not_text");
});

test("invalid UTF-8 without a NUL is refused too", async () => {
  workspace({ "latin1.txt": Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]) });
  const read = await callLocalTool("fs.read", { path: "latin1.txt" });
  assert.equal(read.ok, false);
  assert.equal(read.error, "not_text");
});

test("real UTF-8, Chinese included, still reads exactly", async () => {
  const text = "第一行\n第二行：中文内容\n";
  workspace({ "cn.txt": text });
  const read = await callLocalTool("fs.read", { path: "cn.txt" });
  assert.equal(read.ok, true, read.error);
  assert.equal(read.result.text, text);
});

test("repo.read obeys the same rule", async () => {
  workspace({ "blob.bin": Buffer.from([0x00, 0x01, 0x02]) });
  const read = await callLocalTool("repo.read", { path: "blob.bin" });
  assert.equal(read.ok, false);
  assert.equal(read.error, "not_text");
});

test("a range read of a big binary file is refused before any line is numbered", async () => {
  workspace({ "big.bin": Buffer.concat([Buffer.alloc(4096), Buffer.alloc(300 * 1024, 0x41)]) });
  const read = await callLocalTool("fs.read", { path: "big.bin", start: 1, lines: 5 });
  assert.equal(read.ok, false);
  assert.equal(read.error, "not_text");
});

test("a range read of a big text file still works", async () => {
  const line = "const value = 1;\n";
  workspace({ "big.ts": line.repeat(20000) });
  const read = await callLocalTool("fs.read", { path: "big.ts", start: 15000, lines: 2 });
  assert.equal(read.ok, true, read.error);
  assert.equal(read.result.text, "const value = 1;\nconst value = 1;");
  assert.equal(read.result.windowed, true);
});

test("an edit of a binary file fails cleanly and changes nothing", async () => {
  const bytes = Buffer.concat([Buffer.from([0x00, 0x00]), Buffer.from("needle\n", "utf8")]);
  const dir = workspace({ "blob.bin": bytes });
  const read = await callLocalTool("fs.read", { path: "blob.bin" });
  assert.equal(read.error, "not_text");
  const edit = await callLocalTool("fs.edit", { path: "blob.bin", find: "needle", replace: "noodle" });
  assert.equal(edit.ok, false);
  assert.ok(["fs_not_observed", "not_text"].includes(edit.error), edit.error);
  assert.deepEqual(readFileSync(join(dir, "blob.bin")), bytes, "the bytes are untouched");
});
