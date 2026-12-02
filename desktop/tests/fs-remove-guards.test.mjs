import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * Deleting is the one tool that cannot be undone by editing again.
 *
 * fs.remove was a single rmSync: no root guard, no read-before-delete, and a folder
 * vanished with everything in it without the caller saying so. Every other mutation
 * of a file already required having read it; deletion did not.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-remove-"));
  configureTools(dir);
  return dir;
}

test("the workspace root is never removed", async () => {
  const dir = workspace();
  const refused = await callLocalTool("fs.remove", { path: "." });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /refuses_workspace_root/);
  assert.equal(existsSync(dir), true);
});

test("a file has to have been read first", async () => {
  const dir = workspace();
  writeFileSync(join(dir, "a.txt"), "one", "utf8");
  const blind = await callLocalTool("fs.remove", { path: "a.txt" });
  assert.equal(blind.ok, false);
  assert.match(String(blind.error), /fs_not_observed/);
  assert.equal(existsSync(join(dir, "a.txt")), true, "nothing was deleted");

  await callLocalTool("fs.read", { path: "a.txt" });
  const removed = await callLocalTool("fs.remove", { path: "a.txt" });
  assert.equal(removed.ok, true, removed.error);
  assert.equal(removed.result.kind, "file");
  assert.equal(removed.result.bytes, 3);
  assert.equal(existsSync(join(dir, "a.txt")), false);
});

test("a non-empty folder needs recursive, an empty one does not", async () => {
  const dir = workspace();
  mkdirSync(join(dir, "full"), { recursive: true });
  writeFileSync(join(dir, "full", "x.txt"), "x", "utf8");
  writeFileSync(join(dir, "full", "y.txt"), "y", "utf8");
  mkdirSync(join(dir, "empty"), { recursive: true });

  const refused = await callLocalTool("fs.remove", { path: "full" });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /directory_not_empty/);
  assert.equal(existsSync(join(dir, "full", "x.txt")), true);

  const forced = await callLocalTool("fs.remove", { path: "full", recursive: true });
  assert.equal(forced.ok, true, forced.error);
  assert.equal(forced.result.kind, "directory");
  assert.equal(forced.result.entries, 2);
  assert.equal(existsSync(join(dir, "full")), false);

  const empty = await callLocalTool("fs.remove", { path: "empty" });
  assert.equal(empty.ok, true, empty.error);
  assert.equal(empty.result.entries, 0);
});

test("removing a link removes the link, not what it points at", async () => {
  const dir = workspace();
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "a.txt"), "x", "utf8");
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  const removed = await callLocalTool("fs.remove", { path: "linked", recursive: true });
  assert.equal(removed.ok, true, removed.error);
  assert.equal(removed.result.kind, "link", JSON.stringify(removed.result));
  assert.equal(existsSync(join(dir, "linked")), false, "the link is gone");
  assert.equal(existsSync(join(dir, "real", "a.txt")), true, "the target is untouched");
});

test("a link whose target is gone can still be removed", async () => {
  const dir = workspace();
  symlinkSync(join(dir, "missing-target"), join(dir, "dangling"), "junction");
  const removed = await callLocalTool("fs.remove", { path: "dangling" });
  assert.equal(removed.ok, true, removed.error);
  assert.equal(removed.result.kind, "link");
  assert.equal(removed.result.dangling, true, JSON.stringify(removed.result));
  assert.equal(existsSync(join(dir, "dangling")), false);
});
