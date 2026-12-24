import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync, symlinkSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RewindStore } from "../src/main/rewind.ts";

function fixture() {
  const base = mkdtempSync(join(tmpdir(), "hx-rewind-"));
  const ws = join(base, "ws"); const backups = join(base, "backups");
  mkdirSync(ws, { recursive: true });
  return { base, ws, backups, store: new RewindStore({ root: backups }), cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

test("checkpoint tracks first touch, snapshots every turn, and restores conversation-scoped files", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.ws, "a.txt"), "one");
    writeFileSync(join(f.ws, "keep.txt"), "keep");
    assert.equal(f.store.beginTurn("s1", "m1", f.ws).ok, true);
    f.store.trackBeforeMutation("fs.write", { path: "a.txt" });
    writeFileSync(join(f.ws, "a.txt"), "two");
    f.store.endTurn();
    assert.equal(f.store.beginTurn("s1", "m2", f.ws).ok, true);
    f.store.trackBeforeMutation("fs.write", { path: "b.txt" });
    writeFileSync(join(f.ws, "b.txt"), "new");
    writeFileSync(join(f.ws, "a.txt"), "three");
    f.store.endTurn();
    assert.deepEqual(f.store.preview("s1", "m2", f.ws).changes, [
      { path: "a.txt", change: "modified", will: "restore" },
      { path: "b.txt", change: "created", will: "delete" },
    ]);
    const restored2 = f.store.restore("s1", "m2", f.ws);
    assert.equal(restored2.ok, true);
    assert.deepEqual(restored2.restored, ["a.txt"]);
    assert.deepEqual(restored2.deleted, ["b.txt"]);
    assert.equal(readFileSync(join(f.ws, "a.txt"), "utf8"), "two");
    assert.equal(existsSync(join(f.ws, "b.txt")), false);
    assert.equal(readFileSync(join(f.ws, "keep.txt"), "utf8"), "keep");
    assert.deepEqual(f.store.preview("s1", "m1", f.ws).changes, [{ path: "a.txt", change: "modified", will: "restore" }]);
    const restored1 = f.store.restore("s1", "m1", f.ws);
    assert.equal(restored1.ok, true);
    assert.equal(readFileSync(join(f.ws, "a.txt"), "utf8"), "one");
    // A file first touched after m1 was never part of m1's checkpoint.
    assert.equal(existsSync(join(f.ws, "b.txt")), false);
  } finally { f.cleanup(); }
});

test("checkpoints survive a new store instance", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.ws, "a.txt"), "before");
    f.store.beginTurn("s1", "m1", f.ws);
    f.store.trackBeforeMutation("fs.write", { path: "a.txt" });
    writeFileSync(join(f.ws, "a.txt"), "after");
    f.store.endTurn();
    const again = new RewindStore({ root: f.backups });
    assert.deepEqual(again.preview("s1", "m1", f.ws).changes, [{ path: "a.txt", change: "modified", will: "restore" }]);
    again.restore("s1", "m1", f.ws);
    assert.equal(readFileSync(join(f.ws, "a.txt"), "utf8"), "before");
  } finally { f.cleanup(); }
});

test("patch.apply and file moves/removals are restored as a set", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.ws, "x.txt"), "x0"); writeFileSync(join(f.ws, "y.txt"), "y0");
    mkdirSync(join(f.ws, "dir", "sub"), { recursive: true });
    writeFileSync(join(f.ws, "dir", "sub", "f1.txt"), "f1"); writeFileSync(join(f.ws, "dir", "f2.txt"), "f2");
    writeFileSync(join(f.ws, "move-me.txt"), "moved");
    assert.equal(f.store.beginTurn("s1", "m1", f.ws).ok, true);
    f.store.trackBeforeMutation("patch.apply", { edits: [{ path: "x.txt" }, { path: "y.txt" }] });
    f.store.trackBeforeMutation("fs.remove", { path: "dir" });
    f.store.trackBeforeMutation("fs.move", { from: "move-me.txt", to: "moved.txt" });
    writeFileSync(join(f.ws, "x.txt"), "x1"); writeFileSync(join(f.ws, "y.txt"), "y1");
    rmSync(join(f.ws, "dir"), { recursive: true, force: true });
    renameSync(join(f.ws, "move-me.txt"), join(f.ws, "moved.txt"));
    f.store.endTurn();
    const result = f.store.restore("s1", "m1", f.ws);
    assert.equal(result.ok, true);
    assert.equal(readFileSync(join(f.ws, "x.txt"), "utf8"), "x0");
    assert.equal(readFileSync(join(f.ws, "y.txt"), "utf8"), "y0");
    assert.equal(readFileSync(join(f.ws, "dir", "sub", "f1.txt"), "utf8"), "f1");
    assert.equal(readFileSync(join(f.ws, "dir", "f2.txt"), "utf8"), "f2");
    assert.equal(readFileSync(join(f.ws, "move-me.txt"), "utf8"), "moved");
    assert.equal(existsSync(join(f.ws, "moved.txt")), false);
  } finally { f.cleanup(); }
});

test("outside-workspace paths and symlinks are never tracked or restored", () => {
  const f = fixture();
  try {
    const outside = join(f.base, "outside.txt"); writeFileSync(outside, "safe");
    let linked = false;
    try { symlinkSync(outside, join(f.ws, "link.txt"), "file"); linked = true; } catch { /* Windows may need privileges */ }
    writeFileSync(join(f.ws, "inside.txt"), "v0");
    assert.equal(f.store.beginTurn("s1", "m1", f.ws).ok, true);
    f.store.trackBeforeMutation("fs.write", { path: "../outside.txt" });
    f.store.trackBeforeMutation("fs.write", { path: outside });
    if (linked) f.store.trackBeforeMutation("fs.write", { path: "link.txt" });
    f.store.trackBeforeMutation("fs.write", { path: "inside.txt" });
    writeFileSync(outside, "changed"); writeFileSync(join(f.ws, "inside.txt"), "v1");
    f.store.endTurn();
    const preview = f.store.preview("s1", "m1", f.ws);
    assert.deepEqual(preview.changes.map((row) => row.path), ["inside.txt"]);
    f.store.restore("s1", "m1", f.ws);
    assert.equal(readFileSync(outside, "utf8"), "changed");
    assert.equal(readFileSync(join(f.ws, "inside.txt"), "utf8"), "v0");
  } finally { f.cleanup(); }
});

test("malformed state paths cannot escape the workspace", () => {
  const f = fixture();
  try {
    const outside = join(f.base, "escape.txt"); writeFileSync(outside, "outside");
    writeFileSync(join(f.ws, "a.txt"), "before");
    assert.equal(f.store.beginTurn("s1", "m1", f.ws).ok, true);
    f.store.trackBeforeMutation("fs.write", { path: "a.txt" });
    writeFileSync(join(f.ws, "a.txt"), "after");
    f.store.endTurn();
    const dir = readdirSync(f.backups).find((name) => existsSync(join(f.backups, name, "state.json")));
    const stateFile = join(f.backups, dir, "state.json");
    const state = JSON.parse(readFileSync(stateFile, "utf8"));
    const hash = state.checkpoints[0].files["a.txt"].hash;
    state.checkpoints[0].files["../escape.txt"] = { hash, mode: 420 };
    writeFileSync(stateFile, JSON.stringify(state));
    const restored = f.store.restore("s1", "m1", f.ws);
    assert.equal(restored.ok, true);
    assert.equal(readFileSync(outside, "utf8"), "outside");
    assert.ok((restored.skipped || []).some((row) => row.path === "../escape.txt"));
  } finally { f.cleanup(); }
});

test("old checkpoints are trimmed and no longer previewable", () => {
  const f = fixture();
  try {
    const store = new RewindStore({ root: f.backups, maxCheckpoints: 2 });
    writeFileSync(join(f.ws, "a.txt"), "0");
    for (const id of ["m1", "m2", "m3"]) {
      store.beginTurn("s1", id, f.ws);
      store.trackBeforeMutation("fs.write", { path: "a.txt" });
      writeFileSync(join(f.ws, "a.txt"), id);
      store.endTurn();
    }
    assert.equal(store.preview("s1", "m1", f.ws).available, false);
    assert.equal(store.preview("s1", "m2", f.ws).available, true);
    assert.equal(store.preview("s1", "m3", f.ws).available, true);
  } finally { f.cleanup(); }
});

test("tracking after endTurn is inert", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.ws, "a.txt"), "0");
    f.store.beginTurn("s1", "m1", f.ws);
    f.store.endTurn("s1");
    f.store.trackBeforeMutation("fs.write", { path: "a.txt" });
    writeFileSync(join(f.ws, "a.txt"), "1");
    const restored = f.store.restore("s1", "m1", f.ws);
    assert.equal(restored.ok, true);
    assert.equal((restored.restored || []).length, 0);
    assert.equal(readFileSync(join(f.ws, "a.txt"), "utf8"), "1");
  } finally { f.cleanup(); }
});
