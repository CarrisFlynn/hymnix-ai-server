import { test } from "node:test";
import assert from "node:assert/strict";
import { transcriptFingerprint } from "../src/renderer/lib/fingerprint.ts";

const turn = (user, assistant) => [{ role: "user", content: user }, { role: "assistant", content: assistant }];

test("the same transcript always hashes the same", () => {
  assert.equal(transcriptFingerprint(turn("a", "b")), transcriptFingerprint(turn("a", "b")));
});

test("a regenerated reply changes the signature without changing the count", () => {
  const before = transcriptFingerprint(turn("a", "old reply"));
  const after = transcriptFingerprint(turn("a", "new reply"));
  assert.notEqual(before, after, "replacing a reply is a change");
  assert.equal(before.split(":")[0], after.split(":")[0], "the count did not move");
});

test("deleting a turn changes the signature even though it shrinks", () => {
  const before = transcriptFingerprint([...turn("a", "b"), ...turn("c", "d")]);
  const after = transcriptFingerprint(turn("a", "b"));
  assert.notEqual(before, after);
});

test("role matters, so moving text between roles is a change", () => {
  assert.notEqual(transcriptFingerprint([{ role: "user", content: "x" }]), transcriptFingerprint([{ role: "assistant", content: "x" }]));
});
