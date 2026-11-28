import { test } from "node:test";
import assert from "node:assert/strict";
import { LAST_SESSION_KEY, lastSessionId, recoverInterrupted, rememberSession } from "../src/renderer/lib/session-resume.js";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

test("the open conversation is remembered and forgettable", () => {
  const storage = fakeStorage();
  assert.equal(rememberSession(storage, "chat-1"), true);
  assert.equal(storage.map.get(LAST_SESSION_KEY), "chat-1");
  assert.equal(rememberSession(storage, "  "), false);
  assert.equal(storage.map.has(LAST_SESSION_KEY), false);
  const throwing = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("quota"); }, removeItem() { throw new Error("denied"); } };
  assert.equal(rememberSession(throwing, "chat-1"), false);
});

test("the app boots on the conversation that was open, if it still exists", () => {
  const sessions = [{ id: "a" }, { id: "b" }];
  assert.equal(lastSessionId(fakeStorage({ [LAST_SESSION_KEY]: "b" }), sessions), "b");
  assert.equal(lastSessionId(fakeStorage({ [LAST_SESSION_KEY]: "gone" }), sessions), null, "a deleted conversation is not reopened");
  assert.equal(lastSessionId(fakeStorage(), sessions), null);
  assert.equal(lastSessionId({ getItem() { throw new Error("denied"); }, setItem() {}, removeItem() {} }, sessions), null);
});

test("a reply cut off by the app going away is marked, not shown as an answer", () => {
  const messages = [
    { role: "user", content: "do the thing" },
    { role: "assistant", content: "" },
  ];
  const result = recoverInterrupted(messages);
  assert.equal(result.recovered, true);
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[1].stopped, true);
  assert.equal(messages[1].stopped, undefined, "the caller's array is not mutated");
});

test("nothing is marked when there is nothing cut off", () => {
  assert.equal(recoverInterrupted([]).recovered, false);
  assert.equal(recoverInterrupted(null).recovered, false);
  assert.equal(recoverInterrupted([{ role: "user", content: "hi" }]).recovered, false, "the last turn is not a reply");
  assert.equal(recoverInterrupted([{ role: "user", content: "hi" }, { role: "assistant", content: "done" }]).recovered, false);
  assert.equal(recoverInterrupted([{ role: "assistant", content: "", error: "socket closed" }]).recovered, false, "an error is already honest");
  assert.equal(recoverInterrupted([{ role: "assistant", content: "", stopped: true }]).recovered, false, "already marked");
  const withReasoning = recoverInterrupted([{ role: "assistant", content: "", reasoning: "thinking..." }]);
  assert.equal(withReasoning.recovered, true);
  assert.equal(withReasoning.messages[0].reasoning, "thinking...", "what did arrive is kept");
});
