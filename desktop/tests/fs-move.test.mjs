import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * fs.move through the real handler.
 *
 * A rename replaces the destination's bytes as completely as fs.write does, so the
 * read-before-write rule has to cover it: DSH's fs observation policy refuses a write
 * to a file the session never read (FS_NOT_OBSERVED) and a write built on a stale read
 * (FS_STALE_VERSION). Renaming onto a file the model never opened used to erase it with
 * no evidence anyone had seen it.
 */

function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hx-move-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

const readOf = (name) => callLocalTool("fs.read", { path: name });

test("a rename to a fresh name still works, and records where the file went", async () => {
  const dir = workspace({ "a.txt": "alpha\n" });
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "b.txt" });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(moved.result.overwritten, undefined);
  assert.equal(existsSync(join(dir, "a.txt")), false);
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "alpha\n");

  // The old path is known to be gone, so re-creating it is a deliberate act.
  const recreated = await callLocalTool("fs.write", { path: "a.txt", content: "new\n" });
  assert.equal(recreated.ok, true, recreated.error);
});

test("moving onto a file nobody read is refused and both files survive", async () => {
  const dir = workspace({ "a.txt": "alpha\n", "b.txt": "bravo\n" });
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "b.txt" });
  assert.equal(moved.ok, false);
  assert.equal(moved.error, "destination_exists");
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "alpha\n");
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "bravo\n");
});

test("after reading the destination, overwrite: true replaces it", async () => {
  const dir = workspace({ "a.txt": "alpha\n", "b.txt": "bravo\n" });
  await readOf("b.txt");
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "b.txt", overwrite: true });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(moved.result.overwritten, true);
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "alpha\n");
  assert.equal(existsSync(join(dir, "a.txt")), false);
});

test("a destination that changed after the read is refused as stale", async () => {
  const dir = workspace({ "a.txt": "alpha\n", "b.txt": "bravo\n" });
  await readOf("b.txt");
  writeFileSync(join(dir, "b.txt"), "bravo, edited by the user\n", "utf8");
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "b.txt", overwrite: true });
  assert.equal(moved.ok, false);
  assert.equal(moved.error, "fs_stale_version");
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "alpha\n", "the source stays where it was");
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "bravo, edited by the user\n");
});

test("a folder is never replaced by a move", async () => {
  const dir = workspace({ "a.txt": "alpha\n", "folder/keep.txt": "keep\n" });
  const refused = await callLocalTool("fs.move", { from: "a.txt", to: "folder" });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "destination_exists");
  await readOf("folder/keep.txt");
  const stillRefused = await callLocalTool("fs.move", { from: "a.txt", to: "folder", overwrite: true });
  assert.equal(stillRefused.ok, false);
  assert.equal(stillRefused.error, "not_a_file");
  assert.equal(existsSync(join(dir, "folder", "keep.txt")), true);
});

test("a move onto itself changes nothing and says so", async () => {
  workspace({ "a.txt": "alpha\n" });
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "a.txt" });
  assert.equal(moved.ok, false);
  assert.equal(moved.error, "same_path");
});

test("a missing source is not_found", async () => {
  workspace({});
  const moved = await callLocalTool("fs.move", { from: "ghost.txt", to: "elsewhere.txt" });
  assert.equal(moved.ok, false);
  assert.equal(moved.error, "not_found");
});
