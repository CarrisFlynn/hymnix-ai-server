import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTransferSession, toTransferSession, MAX_SESSION_BYTES } from "../src/shared/session-transfer.ts";

/**
 * A session file crosses machines, so the parser is a boundary: it has to refuse a
 * foreign file, a newer version and a session with no messages by name, and it must
 * not trust roles or sizes from the file itself.
 */
const sample = toTransferSession({
  name: "Untitled session",
  model: "gpt-6",
  createdAt: "2026-12-01T00:00:00.000Z",
  messages: [
    { role: "user", content: "hello" },
    { role: "assistant", content: "hi", reasoning: "greeting" },
    { role: "system", content: "ignored" },
  ],
});

test("export keeps the conversation and drops the machine-specific fields", () => {
  assert.equal(sample.format, "hymnix-session");
  assert.equal(sample.version, 1);
  assert.deepEqual(sample.messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(sample.messages[1].reasoning, "greeting");
  assert.ok(sample.exportedAt);
});

test("a round trip preserves the content", () => {
  const parsed = parseTransferSession(JSON.stringify(sample));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.session.messages, sample.messages);
  assert.equal(parsed.session.name, "Untitled session");
});

test("a foreign file is refused by name", () => {
  assert.deepEqual(parseTransferSession(JSON.stringify({ hello: "world" })), { ok: false, error: "not_a_session" });
  assert.deepEqual(parseTransferSession("not json"), { ok: false, error: "not_json" });
  assert.deepEqual(parseTransferSession(""), { ok: false, error: "empty_file" });
});

test("a newer version is refused instead of half-read", () => {
  const future = { ...sample, version: 99 };
  assert.deepEqual(parseTransferSession(JSON.stringify(future)), { ok: false, error: "newer_version" });
});

test("an empty conversation is refused", () => {
  assert.deepEqual(parseTransferSession(JSON.stringify({ ...sample, messages: [] })), { ok: false, error: "no_messages" });
});

test("a bad role is refused", () => {
  const broken = { ...sample, messages: [{ role: "system", content: "x" }] };
  assert.deepEqual(parseTransferSession(JSON.stringify(broken)), { ok: false, error: "not_a_session" });
});

test("a huge file is refused before parsing", () => {
  const big = "x".repeat(MAX_SESSION_BYTES + 1);
  assert.deepEqual(parseTransferSession(big), { ok: false, error: "file_too_large" });
});

test("imported text is capped and stringified", () => {
  const parsed = parseTransferSession(JSON.stringify({ ...sample, name: "n".repeat(500), messages: [{ role: "user", content: 42 }] }));
  assert.equal(parsed.ok, false);
  const good = parseTransferSession(JSON.stringify({ ...sample, name: "n".repeat(500), messages: [{ role: "user", content: "x" }] }));
  assert.equal(good.ok, true);
  assert.equal(good.session.name.length, 200);
});
