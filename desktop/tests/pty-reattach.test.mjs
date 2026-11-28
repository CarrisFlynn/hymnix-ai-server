import { test } from "node:test";
import assert from "node:assert/strict";
import { PTY_OUTPUT_LIMIT, appendOutput, replayOf, tail } from "../src/main/pty-buffer.ts";
import { clearPtySession, readPtySession, reattachable, writePtySession } from "../src/renderer/lib/pty-session.js";

// What the main process does with a session's output while no pane is watching.
function journal(chunks, limit = PTY_OUTPUT_LIMIT) {
  let buffer = "";
  for (const chunk of chunks) buffer = appendOutput(buffer, chunk, limit);
  return buffer;
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

test("everything a session printed comes back in order", () => {
  const buffer = journal(["$ echo hi\r\n", "hi\r\n", "$ "]);
  assert.equal(replayOf(buffer), "$ echo hi\r\nhi\r\n$ ");
});

test("an empty journal replays nothing", () => {
  assert.equal(replayOf(""), "");
  assert.equal(replayOf(null), "");
});

test("the journal keeps the newest output and drops the oldest", () => {
  const buffer = journal(["old-".repeat(40) + "\n", "middle-".repeat(40) + "\n", "newest-marker"]);
  assert.ok(buffer.length <= PTY_OUTPUT_LIMIT);
  assert.ok(buffer.endsWith("newest-marker"), "the newest output is what survives");
});

test("a replay starts at a line boundary, not in the middle of a line", () => {
  const buffer = journal(["first line\r\n", "second line\r\n", "third line\r\n"], 26);
  const replay = replayOf(buffer, 26);
  assert.ok(replay.length <= 26);
  assert.ok(replay.startsWith("second"), "starts on a whole line, got " + JSON.stringify(replay));
  assert.ok(replay.includes("third"));
});

test("one line longer than the budget is kept whole rather than emptied", () => {
  const long = "x".repeat(50);
  assert.equal(tail(long, 10), long.slice(-10));
  assert.equal(replayOf(long, 10), long.slice(-10));
});

test("nothing is replayed for a session that is gone", () => {
  assert.equal(reattachable([], { id: "pty-1", profile: "pwsh" }), null);
  assert.equal(reattachable([{ id: "pty-2", profile: "pwsh" }], { id: "pty-1", profile: "pwsh" }), null);
});

test("the recorded session is the one a new pane attaches to", () => {
  const live = [{ id: "pty-1", profile: "pwsh", cwd: "C:/work", startedAt: 1 }, { id: "pty-2", profile: "codex", cwd: "C:/work", startedAt: 2 }];
  assert.deepEqual(reattachable(live, { id: "pty-2", profile: "codex" }), { id: "pty-2", profile: "codex" });
  assert.equal(reattachable(live, { id: "pty-9", profile: "codex" }), null, "a stale id is not promised back");
});

test("a session id that could not be a session id is ignored", () => {
  const storage = fakeStorage();
  assert.equal(writePtySession(storage, { id: "../../escape", profile: "pwsh" }), false);
  assert.equal(storage.map.size, 0);
  assert.equal(readPtySession(fakeStorage({ "hymnix.pty.session.v1": JSON.stringify({ id: "bad id!" }) })), null);
});

test("the remembered session survives a remount and is forgotten on STOP", () => {
  const storage = fakeStorage();
  assert.equal(writePtySession(storage, { id: "pty-abc", profile: "pwsh" }), true);
  assert.deepEqual(readPtySession(storage), { id: "pty-abc", profile: "pwsh" });
  assert.equal(clearPtySession(storage), true);
  assert.equal(readPtySession(storage), null);
});

test("unreadable or refusing storage is an empty memory, never a crash", () => {
  const broken = fakeStorage({ "hymnix.pty.session.v1": "{not json" });
  assert.equal(readPtySession(broken), null);
  const throwing = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); }, removeItem() { throw new Error("SecurityError"); } };
  assert.equal(readPtySession(throwing), null);
  assert.equal(writePtySession(throwing, { id: "pty-1", profile: "pwsh" }), false);
  assert.equal(clearPtySession(throwing), false);
});
