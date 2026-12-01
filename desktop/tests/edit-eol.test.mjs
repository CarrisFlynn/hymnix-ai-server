import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

async function edit(name, content, args) {
  const root = mkdtempSync(join(tmpdir(), "hx-eol-"));
  configureTools(root);
  writeFileSync(join(root, name), content);
  await callLocalTool("fs.read", { path: name });
  const result = await callLocalTool("fs.edit", { path: name, ...args });
  return { result, text: readFileSync(join(root, name), "utf8") };
}

test("a CRLF file that ends without a newline still matches", async () => {
  const { result, text } = await edit("a.txt", "abc\r\nfoo", { find: "abc\nfoo\n", replace: "abc\nbar\n" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(text, "abc\r\nbar\r\n", "the file keeps its own endings");
});

test("an LF file with a trailing newline still matches exactly", async () => {
  const { result, text } = await edit("b.txt", "abc\nfoo\n", { find: "abc\nfoo\n", replace: "abc\nbar\n" });
  assert.equal(result.ok, true);
  assert.equal(text, "abc\nbar\n");
});
