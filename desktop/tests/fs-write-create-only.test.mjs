import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * "Create this file" is not "replace this file".
 *
 * Creating a new path was always allowed; replacing one needs a prior read. A model
 * scaffolding a file it believes is new could still land on an existing one, so
 * create_only refuses instead of guessing.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-create-"));
  configureTools(dir);
  return dir;
}

test("create_only writes a new file", async () => {
  const dir = workspace();
  const written = await callLocalTool("fs.write", { path: "new.txt", content: "hello", create_only: true });
  assert.equal(written.ok, true, written.error);
  assert.equal(readFileSync(join(dir, "new.txt"), "utf8"), "hello");
});

test("create_only refuses an existing file and leaves it alone", async () => {
  const dir = workspace();
  writeFileSync(join(dir, "keep.txt"), "original", "utf8");
  const refused = await callLocalTool("fs.write", { path: "keep.txt", content: "clobbered", create_only: true });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /file_exists/);
  assert.equal(readFileSync(join(dir, "keep.txt"), "utf8"), "original");
});
