import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * fs.list with details.
 *
 * A bare name does not say whether the next call can be fs.read or must be another
 * fs.list, so a model walked a folder one fs.stat per child. DSH's directory entries
 * carry name, type and size (dsh-fs FsDirEntry: { name, type: 'file' | 'directory' |
 * 'other', size? }); this is the same answer behind an opt-in flag, with the plain
 * name list unchanged for every existing caller.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-list-details-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("without details the answer is still the sorted name list", async () => {
  workspace({ "b.txt": "bb", "a.txt": "a", "src/index.ts": "x" });
  const listed = await callLocalTool("fs.list", { path: "." });
  assert.equal(listed.ok, true, listed.error);
  assert.deepEqual(listed.result.entries, ["a.txt", "b.txt", "src"]);
  assert.equal(listed.result.details, undefined);
});

test("details names the type and the size of each entry", async () => {
  workspace({ "b.txt": "12345", "a.txt": "a", "src/index.ts": "x" });
  const listed = await callLocalTool("fs.list", { path: ".", details: true });
  assert.equal(listed.ok, true, listed.error);
  assert.deepEqual(listed.result.entries, [
    { name: "a.txt", type: "file", bytes: 1 },
    { name: "b.txt", type: "file", bytes: 5 },
    { name: "src", type: "directory" },
  ]);
  assert.equal(listed.result.details, true);
});

test("a subfolder lists its own entries with types", async () => {
  workspace({ "src/deep/mod.ts": "x", "src/readme.md": "y" });
  const listed = await callLocalTool("fs.list", { path: "src", details: true });
  assert.equal(listed.ok, true, listed.error);
  assert.deepEqual(listed.result.entries.map((row) => [row.name, row.type]), [["deep", "directory"], ["readme.md", "file"]]);
});

test("details keeps the 1,000-entry cap and its exact count", async () => {
  const files = {};
  for (let index = 0; index < 1005; index += 1) files["f" + String(index).padStart(4, "0") + ".txt"] = "x";
  workspace(files);
  const listed = await callLocalTool("fs.list", { path: ".", details: true });
  assert.equal(listed.ok, true, listed.error);
  assert.equal(listed.result.entries.length, 1000);
  assert.equal(listed.result.omitted, 5);
  assert.equal(listed.result.exact, true);
  assert.match(String(listed.result.notice), /5 more/);
});

test("a missing folder is a clean failure, not an empty listing", async () => {
  workspace({});
  const listed = await callLocalTool("fs.list", { path: "nope", details: true });
  assert.equal(listed.ok, false);
  assert.equal(listed.error, "not_found");
});
