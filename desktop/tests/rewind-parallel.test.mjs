import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RewindStore } from "../src/main/rewind.ts";

test("main and side chat turns keep independent rewind checkpoints", () => {
  const base = mkdtempSync(join(tmpdir(), "hx-rewind-parallel-"));
  const ws = join(base, "ws"); mkdirSync(ws, { recursive: true });
  const store = new RewindStore({ root: join(base, "backups") });
  try {
    writeFileSync(join(ws, "a.txt"), "base");
    assert.equal(store.beginTurn("main", "m1", ws).ok, true);
    assert.equal(store.beginTurn("side-x", "s1", ws).ok, true);
    store.trackBeforeMutation("fs.write", { path: "a.txt" });
    writeFileSync(join(ws, "a.txt"), "main-change");
    store.endTurn("main");
    store.trackBeforeMutation("fs.write", { path: "b.txt" });
    writeFileSync(join(ws, "b.txt"), "new");
    store.trackBeforeMutation("fs.write", { path: "b.txt" });
    writeFileSync(join(ws, "b.txt"), "newer");
    store.endTurn("side-x");
    assert.deepEqual(store.preview("main", "m1", ws).changes, [{ path: "a.txt", change: "modified", will: "restore" }]);
    assert.deepEqual(store.preview("side-x", "s1", ws).changes, [
      { path: "a.txt", change: "modified", will: "restore" },
      { path: "b.txt", change: "created", will: "delete" },
    ]);
    const mainRestore = store.restore("main", "m1", ws);
    assert.equal(mainRestore.ok, true);
    assert.equal(readFileSync(join(ws, "a.txt"), "utf8"), "base");
    assert.equal(readFileSync(join(ws, "b.txt"), "utf8"), "newer");
    const sideRestore = store.restore("side-x", "s1", ws);
    assert.equal(sideRestore.ok, true);
    assert.equal(existsSync(join(ws, "b.txt")), false);
    store.endTurn("side-x");
    store.trackBeforeMutation("fs.write", { path: "a.txt" });
  } finally { rmSync(base, { recursive: true, force: true }); }
});