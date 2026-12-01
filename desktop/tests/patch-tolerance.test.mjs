import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * patch.apply's line-block fallback.
 *
 * fs.edit already tolerates what a display hides (DSH's four-pass matcher, from Codex
 * seek_sequence.rs); patch.apply was still exact-only, so one trailing space in one
 * file failed a whole multi-file patch. The fallback is the same matcher, and the
 * transaction is still all-or-nothing: one unmatched or ambiguous block writes nothing.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-patch-tolerance-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

async function observe(...names) {
  for (const name of names) await callLocalTool("fs.read", { path: name });
}

const read = (dir, name) => readFileSync(join(dir, name), "utf8");

test("one hidden whitespace difference no longer fails the whole patch", async () => {
  const dir = workspace({ "a.ts": "const a = 1;\n", "b.ts": "first();\nsecond();\n" });
  await observe("a.ts", "b.ts");
  const patched = await callLocalTool("patch.apply", {
    edits: [
      { path: "a.ts", find: "const a = 1;", replace: "const a = 2;" },
      { path: "b.ts", find: "first();   \nsecond();", replace: "first();\nsecond();\nthird();" },
    ],
  });
  assert.equal(patched.ok, true, patched.error);
  assert.equal(patched.result.applied[0].matched, undefined, "the exact edit reports nothing extra");
  assert.equal(patched.result.applied[1].matched, "line_block");
  assert.equal(patched.result.applied[1].pass, "trailing_whitespace");
  assert.equal(read(dir, "a.ts"), "const a = 2;\n");
  assert.equal(read(dir, "b.ts"), "first();\nsecond();\nthird();\n");
});

test("a block that matches nothing fails the patch before any file is written", async () => {
  const dir = workspace({ "a.ts": "const a = 1;\n", "b.ts": "first();\n" });
  await observe("a.ts", "b.ts");
  const patched = await callLocalTool("patch.apply", {
    edits: [
      { path: "a.ts", find: "const a = 1;", replace: "const a = 2;" },
      { path: "b.ts", find: "not in this file", replace: "x" },
    ],
  });
  assert.equal(patched.ok, false);
  assert.equal(patched.error, "find_not_present");
  assert.equal(read(dir, "a.ts"), "const a = 1;\n", "the first edit was not written");
});

test("an ambiguous block is still ambiguous, and nothing is written", async () => {
  const dir = workspace({ "a.ts": "const a = 1;\n", "b.ts": "a();\nb();\na();  \n" });
  await observe("a.ts", "b.ts");
  const patched = await callLocalTool("patch.apply", {
    edits: [
      { path: "a.ts", find: "const a = 1;", replace: "const a = 2;" },
      { path: "b.ts", find: "a();   ", replace: "z();" },
    ],
  });
  assert.equal(patched.ok, false);
  assert.equal(patched.error, "find_not_unique");
  assert.equal(read(dir, "a.ts"), "const a = 1;\n");
  assert.equal(read(dir, "b.ts"), "a();\nb();\na();  \n");
});

test("all: true replaces every block the pass finds", async () => {
  const dir = workspace({ "b.ts": "a();\nb();\na();\n" });
  await observe("b.ts");
  const patched = await callLocalTool("patch.apply", {
    edits: [{ path: "b.ts", find: "a();  ", replace: "z();", all: true }],
  });
  assert.equal(patched.ok, true, patched.error);
  assert.equal(patched.result.applied[0].matched, "line_block");
  assert.equal(read(dir, "b.ts"), "z();\nb();\nz();\n");
});

test("a CRLF file stays CRLF through a block edit", async () => {
  const dir = workspace({ "w.txt": "a\r\nb   \r\nc\r\n" });
  await observe("w.txt");
  const patched = await callLocalTool("patch.apply", {
    edits: [{ path: "w.txt", find: "b\r\nc", replace: "b2\nc2" }],
  });
  assert.equal(patched.ok, true, patched.error);
  assert.equal(patched.result.applied[0].pass, "trailing_whitespace");
  assert.equal(read(dir, "w.txt"), "a\r\nb2\r\nc2\r\n");
});
