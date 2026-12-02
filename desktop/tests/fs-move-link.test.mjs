import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A move renames the entry that was named.
 *
 * fs.move resolved both paths first, so moving a link renamed the folder behind it and
 * left the link dangling. The entry is the thing that moves; what it points at stays.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-move-link-"));
  configureTools(dir);
  return dir;
}

test("moving a link moves the link, not the folder", async () => {
  const dir = workspace();
  mkdirSync(join(dir, "real"), { recursive: true });
  writeFileSync(join(dir, "real", "a.txt"), "x", "utf8");
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  const moved = await callLocalTool("fs.move", { from: "linked", to: "moved" });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(moved.result.kind, "link", JSON.stringify(moved.result));
  assert.equal(existsSync(join(dir, "real", "a.txt")), true, "the folder stayed put");
  assert.equal(existsSync(join(dir, "moved")), true, "the link is at its new name");
  assert.equal(existsSync(join(dir, "linked")), false);
});

test("an ordinary move still works and still refuses a folder destination", async () => {
  const dir = workspace();
  writeFileSync(join(dir, "a.txt"), "a", "utf8");
  const moved = await callLocalTool("fs.move", { from: "a.txt", to: "b.txt" });
  assert.equal(moved.ok, true, moved.error);
  mkdirSync(join(dir, "folder"), { recursive: true });
  const refused = await callLocalTool("fs.move", { from: "b.txt", to: "folder", overwrite: true });
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), /not_a_file/);
});
