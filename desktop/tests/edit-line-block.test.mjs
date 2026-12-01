import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * fs.edit's line-block fallback, through the real handler on real files.
 *
 * DSH's patch applier (dsh-fs-patch, from Codex seek_sequence.rs) compares a block
 * of lines under four passes: exact, trailing whitespace trimmed, both ends trimmed,
 * then trimmed Unicode punctuation mapped to ASCII. The exact passes come first, so
 * nothing that used to match changes; this exercises what happens after they miss.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-line-block-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

async function observe(...names) {
  for (const name of names) await callLocalTool("fs.read", { path: name });
}

test("trailing spaces the display hid do not stop the edit", async () => {
  const dir = workspace({ "a.ts": "const a = 1;\nconst b = 2;\nconst c = 3;\n" });
  await observe("a.ts");
  const result = await callLocalTool("fs.edit", { path: "a.ts", find: "const b = 2;   \nconst c = 3;", replace: "const b = 22;\nconst c = 33;" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(result.result.pass, "trailing_whitespace");
  assert.equal(result.result.replaced, 1);
  assert.equal(readFileSync(join(dir, "a.ts"), "utf8"), "const a = 1;\nconst b = 22;\nconst c = 33;\n");
});

test("indentation that no longer lines up still names the block", async () => {
  const dir = workspace({ "b.ts": "function f() {\n    first();\n    second();\n}\n" });
  await observe("b.ts");
  const result = await callLocalTool("fs.edit", { path: "b.ts", find: "  first();\n  second();", replace: "  first();\n  second();\n  third();" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(result.result.pass, "trimmed");
  assert.equal(readFileSync(join(dir, "b.ts"), "utf8"), "function f() {\n  first();\n  second();\n  third();\n}\n");
});

test("typographic quotes and dashes match the straight ones a model types", async () => {
  const dir = workspace({ "doc.md": "He said \u201Chi\u201D \u2014 done.\nnext line\n" });
  await observe("doc.md");
  const result = await callLocalTool("fs.edit", { path: "doc.md", find: 'He said "hi" - done.', replace: 'He said "hello" - done.' });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(result.result.pass, "punctuation");
  assert.equal(readFileSync(join(dir, "doc.md"), "utf8"), 'He said "hello" - done.\nnext line\n');
});

test("an exact match is still exact, and says nothing about passes", async () => {
  const dir = workspace({ "c.txt": "alpha\nbeta\n" });
  await observe("c.txt");
  const result = await callLocalTool("fs.edit", { path: "c.txt", find: "beta", replace: "BETA" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, undefined);
  assert.equal(readFileSync(join(dir, "c.txt"), "utf8"), "alpha\nBETA\n");
});

test("two blocks that only differ by hidden spaces are still ambiguous", async () => {
  const dir = workspace({ "d.txt": "a();\nb();\na();  \n" });
  await observe("d.txt");
  const result = await callLocalTool("fs.edit", { path: "d.txt", find: "a();   ", replace: "z();" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "find_not_unique");
  assert.equal(readFileSync(join(dir, "d.txt"), "utf8"), "a();\nb();\na();  \n", "nothing was written");
});

test("all: true replaces every block the pass finds", async () => {
  const dir = workspace({ "e.txt": "a();\nb();\na();\n" });
  await observe("e.txt");
  const result = await callLocalTool("fs.edit", { path: "e.txt", find: "a();  ", replace: "z();", all: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(result.result.replaced, 2);
  assert.equal(readFileSync(join(dir, "e.txt"), "utf8"), "z();\nb();\nz();\n");
});

test("a CRLF file keeps CRLF through a block replacement", async () => {
  const dir = workspace({ "w.txt": "a\r\nb   \r\nc\r\n" });
  await observe("w.txt");
  const result = await callLocalTool("fs.edit", { path: "w.txt", find: "b\r\nc", replace: "b2\nc2" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(result.result.pass, "trailing_whitespace");
  assert.equal(readFileSync(join(dir, "w.txt"), "utf8"), "a\r\nb2\r\nc2\r\n");
});

test("a file without a final newline keeps that too", async () => {
  const dir = workspace({ "tail.txt": "x\nlast  " });
  await observe("tail.txt");
  const result = await callLocalTool("fs.edit", { path: "tail.txt", find: "last   ", replace: "LAST" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(readFileSync(join(dir, "tail.txt"), "utf8"), "x\nLAST");
});

test("an empty replacement deletes the block instead of leaving a blank line", async () => {
  const dir = workspace({ "gone.txt": "a\nb  \nc\n" });
  await observe("gone.txt");
  const result = await callLocalTool("fs.edit", { path: "gone.txt", find: "b   ", replace: "" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.matched, "line_block");
  assert.equal(readFileSync(join(dir, "gone.txt"), "utf8"), "a\nc\n");
});

test("a fragment of a line is not guessed at", async () => {
  const dir = workspace({ "f.txt": "  return 1;\n" });
  await observe("f.txt");
  const result = await callLocalTool("fs.edit", { path: "f.txt", find: "retrn", replace: "return" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "find_not_present");
  assert.equal(readFileSync(join(dir, "f.txt"), "utf8"), "  return 1;\n", "nothing was written");
});
