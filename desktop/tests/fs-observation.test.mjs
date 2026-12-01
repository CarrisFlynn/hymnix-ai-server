import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { clearObservations } from "../src/main/fs-observation.ts";
import { describeToolFailure } from "../src/main/tool-errors.ts";

/**
 * Read before write, and never write on a stale view.
 *
 * A whole-file write that never saw the file can erase whatever was in it; a write
 * built on a ten-minute-old read can erase what the user typed since. DSH refuses
 * both (dsh-fs-observation-policy: FS_NOT_OBSERVED, FS_STALE_VERSION) with an
 * instruction to read and retry; these tests hold the same contract here.
 */
function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-observe-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

test("overwriting a file that was never read is refused, and the file survives", async () => {
  const dir = workspace({ "notes.txt": "the user's text\n" });
  const result = await callLocalTool("fs.write", { path: "notes.txt", content: "mine\n" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "fs_not_observed");
  assert.match(String(describeToolFailure(result.error, result.hint).hint), /fs\.read/);
  assert.equal(readFileSync(join(dir, "notes.txt"), "utf8"), "the user's text\n");
});

test("after a read the same write is allowed", async () => {
  const dir = workspace({ "notes.txt": "old\n" });
  assert.equal((await callLocalTool("fs.read", { path: "notes.txt" })).ok, true);
  const result = await callLocalTool("fs.write", { path: "notes.txt", content: "new\n" });
  assert.equal(result.ok, true);
  assert.equal(readFileSync(join(dir, "notes.txt"), "utf8"), "new\n");
});

test("a change made after the read makes the write stale", async () => {
  const dir = workspace({ "notes.txt": "old\n" });
  await callLocalTool("fs.read", { path: "notes.txt" });
  writeFileSync(join(dir, "notes.txt"), "the user typed this while the model was thinking\n", "utf8");
  const result = await callLocalTool("fs.write", { path: "notes.txt", content: "mine\n" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "fs_stale_version");
  assert.match(String(describeToolFailure(result.error, result.hint).hint), /read/i);
  assert.match(readFileSync(join(dir, "notes.txt"), "utf8"), /the user typed this/);
});

test("an anchored edit is refused when the file moved on, even if the anchor survived", async () => {
  const dir = workspace({ "code.ts": "const a = 1;\nconst b = 2;\n" });
  await callLocalTool("fs.read", { path: "code.ts" });
  writeFileSync(join(dir, "code.ts"), "const a = 1;\nconst b = 2;\nconst c = 3;\n", "utf8");
  const result = await callLocalTool("fs.edit", { path: "code.ts", find: "const a = 1;", replace: "const a = 10;" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "fs_stale_version");
  assert.equal(readFileSync(join(dir, "code.ts"), "utf8"), "const a = 1;\nconst b = 2;\nconst c = 3;\n");
});

test("consecutive edits stay allowed: our own write is the new observation", async () => {
  const dir = workspace({ "code.ts": "const a = 1;\nconst b = 2;\n" });
  await callLocalTool("fs.read", { path: "code.ts" });
  const first = await callLocalTool("fs.edit", { path: "code.ts", find: "const a = 1;", replace: "const a = 10;" });
  assert.equal(first.ok, true);
  const second = await callLocalTool("fs.edit", { path: "code.ts", find: "const b = 2;", replace: "const b = 20;" });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(readFileSync(join(dir, "code.ts"), "utf8"), "const a = 10;\nconst b = 20;\n");
});

test("one stale target refuses the whole patch and nothing is written", async () => {
  const dir = workspace({ "a.txt": "one\n", "b.txt": "two\n" });
  await callLocalTool("fs.read", { path: "a.txt" });
  await callLocalTool("fs.read", { path: "b.txt" });
  writeFileSync(join(dir, "b.txt"), "two\nthree\n", "utf8");
  const result = await callLocalTool("patch.apply", { edits: [
    { path: "a.txt", find: "one", replace: "ONE" },
    { path: "b.txt", find: "two", replace: "TWO" },
  ] });
  assert.equal(result.ok, false);
  assert.equal(result.error, "fs_stale_version");
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "one\n");
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "two\nthree\n");
});

test("a file deleted after the read is not silently recreated", async () => {
  const dir = workspace({ "gone.txt": "was here\n" });
  await callLocalTool("fs.read", { path: "gone.txt" });
  unlinkSync(join(dir, "gone.txt"));
  const refused = await callLocalTool("fs.write", { path: "gone.txt", content: "back\n" });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "fs_stale_version");
  assert.match(String(refused.hint), /deleted since/i);
  // Reading the missing path records the absence, and the create is deliberate.
  assert.equal((await callLocalTool("fs.read", { path: "gone.txt" })).error, "not_found");
  const allowed = await callLocalTool("fs.write", { path: "gone.txt", content: "back\n" });
  assert.equal(allowed.ok, true, JSON.stringify(allowed));
  assert.equal(readFileSync(join(dir, "gone.txt"), "utf8"), "back\n");
});

test("a brand new file needs no read", async () => {
  const dir = workspace({});
  const result = await callLocalTool("fs.write", { path: "fresh.txt", content: "hello\n" });
  assert.equal(result.ok, true);
  assert.equal(readFileSync(join(dir, "fresh.txt"), "utf8"), "hello\n");
});

test("reading a missing file allows the create, but not over a concurrent one", async () => {
  const dir = workspace({});
  const missing = await callLocalTool("fs.read", { path: "new.txt" });
  assert.equal(missing.error, "not_found");
  writeFileSync(join(dir, "new.txt"), "someone else created this\n", "utf8");
  const blocked = await callLocalTool("fs.write", { path: "new.txt", content: "mine\n" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, "fs_stale_version");
  assert.match(String(blocked.hint), /missing when you looked/i);
  assert.match(readFileSync(join(dir, "new.txt"), "utf8"), /someone else/);
});

test("a new workspace forgets what the old one had read", async () => {
  const first = workspace({ "a.txt": "one\n" });
  await callLocalTool("fs.read", { path: "a.txt" });
  const second = mkdtempSync(join(tmpdir(), "hx-observe-"));
  writeFileSync(join(second, "a.txt"), "one\n", "utf8");
  configureTools(second);
  const result = await callLocalTool("fs.write", { path: "a.txt", content: "two\n" });
  assert.equal(result.error, "fs_not_observed");
  assert.equal(readFileSync(join(first, "a.txt"), "utf8"), "one\n");
});

test("clearObservations is exported for callers that swap a workspace by hand", () => {
  clearObservations();
  assert.equal(typeof clearObservations, "function");
});
