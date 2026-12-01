import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * patch.apply promises one change, not several half changes. These are behaviour
 * tests through the real handler: real files, a real read-only file, real rollback.
 */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-patch-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

/** patch.apply requires each target to have been read and unchanged. */
async function observe(...names) {
  for (const name of names) await callLocalTool("fs.read", { path: name });
}

test("a patch applies every edit when nothing goes wrong", async () => {
  const dir = workspace({ "a.txt": "one\n", "b.txt": "two\n" });
  await observe("a.txt", "b.txt");
  const result = await callLocalTool("patch.apply", { edits: [
    { path: "a.txt", find: "one", replace: "ONE" },
    { path: "b.txt", find: "two", replace: "TWO" },
  ] });
  assert.equal(result.ok, true);
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "ONE\n");
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "TWO\n");
});

test("one edit that does not match writes nothing at all", async () => {
  const dir = workspace({ "a.txt": "one\n", "b.txt": "two\n" });
  await observe("a.txt", "b.txt");
  const result = await callLocalTool("patch.apply", { edits: [
    { path: "a.txt", find: "one", replace: "ONE" },
    { path: "b.txt", find: "missing", replace: "TWO" },
  ] });
  assert.equal(result.ok, false);
  assert.equal(result.error, "find_not_present");
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n", "the first edit was validated, never written");
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "two\n");
});

test("a write that fails half-way is rolled back", async () => {
  const dir = workspace({ "a.txt": "one\n", "locked.txt": "two\n" });
  // A read-only file makes the second write fail after the first one landed.
  chmodSync(join(dir, "locked.txt"), 0o444);
  await observe("a.txt", "locked.txt");
  try {
    const result = await callLocalTool("patch.apply", { edits: [
      { path: "a.txt", find: "one", replace: "ONE" },
      { path: "locked.txt", find: "two", replace: "TWO" },
    ] });
    assert.equal(result.ok, false, "a failed write must not report success");
    assert.equal(result.error, "write_failed");
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n", "the file written before the failure is put back");
    assert.equal(readFileSync(join(dir, "locked.txt"), "utf8"), "two\n");
  } finally {
    chmodSync(join(dir, "locked.txt"), 0o666);
  }
});

test("a patch never leaves a bare LF in a CRLF file", async () => {
  const dir = workspace({ "a.txt": "abc\r\nfoo\r\nend\r\n" });
  await observe("a.txt");
  const result = await callLocalTool("patch.apply", { edits: [
    { path: "a.txt", find: "foo\r\n", replace: "baz\n" },
  ] });
  assert.equal(result.ok, true);
  const text = readFileSync(join(dir, "a.txt"), "utf8");
  assert.equal(text, "abc\r\nbaz\r\nend\r\n", "the file keeps one kind of ending");
  assert.equal(/[^\r]\n/.test(text), false, "no bare LF left behind");
});

test("a patch never touches a file outside the workspace", async () => {
  const dir = workspace({ "a.txt": "one\n" });
  const result = await callLocalTool("patch.apply", { edits: [{ path: "../escape.txt", find: "x", replace: "y" }] });
  assert.equal(result.ok, false);
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n");
});
