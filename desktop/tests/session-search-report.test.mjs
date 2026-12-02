import { test } from "node:test";
import assert from "node:assert/strict";
import { searchSessions } from "../src/renderer/lib/session-view.js";

/**
 * "Not found" with no saved conversations is not the same answer as a miss.
 *
 * session_search returned {total, sessions} and nothing about what it looked at, so a
 * model could not tell an empty store from a search that covered 40 conversations.
 */

const session = (id, messages) => ({ id, name: id, updatedAt: "2026-12-02T00:00:00.000Z", messages });

test("an empty store says so", () => {
  const found = searchSessions([], { query: "cors" });
  assert.equal(found.total, 0);
  assert.equal(found.searched, 0);
  assert.match(found.note, /no saved conversations/i);
});

test("a miss says how much was searched", () => {
  const found = searchSessions([session("a", [{ role: "user", content: "hello" }]), session("b", [])], { query: "cors" });
  assert.equal(found.total, 0);
  assert.equal(found.searched, 2);
  assert.match(found.note, /2 searched/);
});

test("a match carries no note, and a cut list says how many are left", () => {
  const many = Array.from({ length: 4 }, (_, index) => session("s" + index, [{ role: "user", content: "cors " + index }]));
  const one = searchSessions(many, { query: "cors", limit: 1 });
  assert.equal(one.total, 4);
  assert.equal(one.searched, 4);
  assert.equal(one.sessions.length, 1);
  assert.equal(one.omitted, 3);
  assert.match(one.note, /3 more conversations/);
  const all = searchSessions(many, { query: "cors", limit: 10 });
  assert.equal(all.omitted, undefined);
  assert.equal(all.note, undefined, "a complete answer needs no note");
});
