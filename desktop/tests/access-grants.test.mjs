import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { clearGrants, grantAccess, grantFor, listGrants } from "../src/main/access-grants.ts";

/**
 * access.request: the model asks, the user approves, the folder is reachable.
 *
 * Codex has the same seam (its request_permissions tool takes file-system paths and
 * a reason, and this project's own history shows it being used to reach a second
 * project folder). The handler runs only after the renderer's approval card, so what
 * these tests can pin is the granted side: what a grant covers, what it does not,
 * and that a new workspace forgets it.
 */

function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hx-access-ws-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("a grant covers its folder and everything under it, and nothing beside it", () => {
  clearGrants();
  const root = join(tmpdir(), "hx-grant-root");
  grantAccess(root, "read");
  assert.equal(grantFor(root, "read")?.mode, "read");
  assert.equal(grantFor(join(root, "deep", "file.ts"), "read")?.mode, "read");
  assert.equal(grantFor(root + "-other", "read"), null, "a prefix is not a folder");
  assert.equal(grantFor(join(tmpdir(), "elsewhere"), "read"), null);
  clearGrants();
});

test("a read grant never satisfies a write, and a write grant satisfies a read", () => {
  clearGrants();
  const root = join(tmpdir(), "hx-grant-mode");
  grantAccess(root, "read");
  assert.equal(grantFor(join(root, "a.txt"), "read")?.mode, "read");
  assert.equal(grantFor(join(root, "a.txt"), "write"), null);
  grantAccess(root, "write");
  assert.equal(grantFor(join(root, "a.txt"), "write")?.mode, "write");
  assert.equal(grantFor(join(root, "a.txt"), "read")?.mode, "write");
  clearGrants();
});

test("asking again for a folder already granted records nothing new", () => {
  clearGrants();
  const root = join(tmpdir(), "hx-grant-again");
  grantAccess(root, "read");
  grantAccess(join(root, "sub"), "read");
  assert.equal(listGrants().length, 1, "the broader grant already covers it");
  clearGrants();
  assert.deepEqual(listGrants(), []);
});

test("a path outside the workspace is refused until the user approves it", async () => {
  const ws = workspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-access-out-"));
  writeFileSync(join(outside, "note.txt"), "outside the workspace\n", "utf8");

  const refused = await callLocalTool("fs.read", { path: join(outside, "note.txt") });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "out_of_scope");

  const granted = await callLocalTool("access.request", { paths: [outside], mode: "read", reason: "The task needs the release folder next to the project." });
  assert.equal(granted.ok, true, granted.error);
  assert.equal(granted.result.granted.length, 1);
  assert.equal(granted.result.granted[0].mode, "read");

  const read = await callLocalTool("fs.read", { path: join(outside, "note.txt") });
  assert.equal(read.ok, true, read.error);
  assert.equal(read.result.text, "outside the workspace\n");

  const listing = await callLocalTool("fs.list", { path: outside });
  assert.equal(listing.ok, true, listing.error);
  assert.deepEqual(listing.result.entries, ["note.txt"]);
  configureTools(ws);
});

test("read access is not write access", async () => {
  const ws = workspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-access-rw-"));
  await callLocalTool("access.request", { paths: [outside], mode: "read", reason: "Read the generated report." });

  const writeRefused = await callLocalTool("fs.write", { path: join(outside, "new.txt"), content: "x" });
  assert.equal(writeRefused.ok, false);
  assert.equal(writeRefused.error, "out_of_scope");

  await callLocalTool("access.request", { paths: [outside], mode: "write", reason: "Fix the generated report in place." });
  const write = await callLocalTool("fs.write", { path: join(outside, "new.txt"), content: "x" });
  assert.equal(write.ok, true, write.error);
  assert.equal(readFileSync(join(outside, "new.txt"), "utf8"), "x");
  configureTools(ws);
});

test("a relative path, a file and a missing reason are refused before anything is granted", async () => {
  const ws = workspace({ "inside.txt": "x" });
  const outside = mkdtempSync(join(tmpdir(), "hx-access-bad-"));
  const file = join(outside, "f.txt");
  writeFileSync(file, "x", "utf8");

  const relative = await callLocalTool("access.request", { paths: ["..\\elsewhere"], reason: "why" });
  assert.equal(relative.ok, false);
  assert.equal(relative.error, "access_path_absolute");

  const aFile = await callLocalTool("access.request", { paths: [file], reason: "why" });
  assert.equal(aFile.ok, false);
  assert.equal(aFile.error, "not_a_directory");

  const noReason = await callLocalTool("access.request", { paths: [outside], reason: "   " });
  assert.equal(noReason.ok, false);
  assert.equal(noReason.error, "access_reason_required");

  const none = await callLocalTool("access.request", { paths: [], reason: "why" });
  assert.equal(none.ok, false);
  assert.equal(none.error, "access_paths_required");

  assert.deepEqual(listGrants(), [], "a failed request records nothing");
  configureTools(ws);
});

test("a folder inside the workspace needs no grant and is reported as inside", async () => {
  const ws = workspace({ "src/app.ts": "x" });
  const result = await callLocalTool("access.request", { paths: [join(ws, "src")], mode: "read", reason: "Just checking." });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.granted.length, 0);
  assert.deepEqual(result.result.inside, [join(ws, "src")]);
  assert.deepEqual(listGrants(), []);
});

test("a new workspace forgets the approvals of the old one", async () => {
  const first = workspace();
  const outside = mkdtempSync(join(tmpdir(), "hx-access-reset-"));
  writeFileSync(join(outside, "a.txt"), "a", "utf8");
  await callLocalTool("access.request", { paths: [outside], mode: "read", reason: "Read it." });
  assert.equal((await callLocalTool("fs.read", { path: join(outside, "a.txt") })).ok, true);

  configureTools(mkdtempSync(join(tmpdir(), "hx-access-next-")));
  assert.deepEqual(listGrants(), []);
  const after = await callLocalTool("fs.read", { path: join(outside, "a.txt") });
  assert.equal(after.ok, false);
  assert.equal(after.error, "out_of_scope");
  configureTools(first);
});
