import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/** fs.edit through the real handler, on real files with real line endings. */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-edit-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

/** Editing requires the current bytes to have been read, so tests read first. */
async function observe(...names) {
  for (const name of names) await callLocalTool("fs.read", { path: name });
}

test("an exact match still works and says nothing extra", async () => {
  const dir = workspace({ "a.txt": "alpha\nbeta\n" });
  await observe("a.txt");
  const result = await callLocalTool("fs.edit", { path: "a.txt", find: "beta", replace: "BETA" });
  assert.equal(result.ok, true);
  assert.equal(result.result.matched, undefined);
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "alpha\nBETA\n");
});

test("a LF body finds the same lines in a CRLF file, and says so", async () => {
  const dir = workspace({ "crlf.txt": "alpha\r\nbeta\r\n" });
  await observe("crlf.txt");
  const result = await callLocalTool("fs.edit", { path: "crlf.txt", find: "alpha\nbeta", replace: "ALPHA\nBETA" });
  assert.equal(result.ok, true);
  assert.equal(result.result.matched, "line_endings");
  assert.equal(readFileSync(join(dir, "crlf.txt"), "utf8"), "ALPHA\r\nBETA\r\n", "the file keeps its own line endings");
});

test("a trailing newline the file does not have is tolerated", async () => {
  const dir = workspace({ "tail.txt": "first\nlast" });
  await observe("tail.txt");
  const result = await callLocalTool("fs.edit", { path: "tail.txt", find: "first\nlast\n", replace: "first\nLAST" });
  assert.equal(result.ok, true);
  assert.equal(result.result.matched, "trailing_newline");
  assert.equal(readFileSync(join(dir, "tail.txt"), "utf8"), "first\nLAST");
});

test("tolerance never turns an ambiguous edit into a guess", async () => {
  const dir = workspace({ "two.txt": "same\nsame\n" });
  await observe("two.txt");
  const result = await callLocalTool("fs.edit", { path: "two.txt", find: "same", replace: "once" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "find_not_unique");
  const missing = await callLocalTool("fs.edit", { path: "two.txt", find: "not here at all", replace: "x" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "find_not_present");
  assert.equal(readFileSync(join(dir, "two.txt"), "utf8"), "same\nsame\n", "nothing was written");
});
