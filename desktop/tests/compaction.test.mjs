import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTEXT_BUDGET_TOKENS, CONTEXT_KEEP_RECENT, buildWire, compactConversation, conversationTokens, shouldCompact } from "../src/renderer/lib/compaction.js";

// CJK text is about one token per character, so these are honest token counts.
function turn(role, chars, marker = "") {
  return { role, content: marker + "夜".repeat(chars), at: "2026-11-29T00:00:00.000Z" };
}

function conversation(turns, size = 400) {
  const messages = [];
  for (let index = 0; index < turns; index += 1) {
    messages.push(turn("user", size, "请求" + index + "："));
    messages.push(turn("assistant", size, "回答" + index + "："));
  }
  return messages;
}

test("a short conversation is left exactly as it is", () => {
  const messages = conversation(2);
  const result = compactConversation(messages);
  assert.equal(result.folded, 0);
  assert.equal(result.messages, messages, "the same array comes back, so an effect does not re-render");
  assert.equal(shouldCompact(messages), false);
});

test("a long conversation folds its old turns and keeps the newest ones verbatim", () => {
  const messages = conversation(12);
  assert.equal(shouldCompact(messages), true);
  const before = conversationTokens(messages);
  const result = compactConversation(messages, { now: 1_700_000_000_000 });

  assert.ok(result.folded > 0);
  assert.equal(result.messages.length, CONTEXT_KEEP_RECENT + 1);
  const card = result.messages[0];
  assert.equal(card.folded, true);
  assert.equal(card.role, "assistant");
  assert.equal(card.at, new Date(1_700_000_000_000).toISOString());
  assert.deepEqual(result.messages.slice(1), messages.slice(-CONTEXT_KEEP_RECENT), "the newest turns are untouched");
  assert.ok(result.tokensAfter < before, "the conversation really got smaller");
  assert.ok(card.content.includes("请求0"), "the first request is still visible in the summary");
});

test("every request in the folded span is listed, and a long one is shortened", () => {
  const messages = [turn("user", 3000, "很长的请求："), turn("assistant", 10, "答："), turn("user", 10, "次要请求：")];
  for (let index = 0; index < 6; index += 1) messages.push(turn(index % 2 ? "assistant" : "user", 10, "后续" + index + "："));
  const card = compactConversation(messages, { budget: 100 }).messages[0];
  assert.ok(card.content.includes("很长的请求"), "the folded request is quoted");
  assert.ok(card.content.includes("…"), "and shortened instead of pasted whole");
  assert.ok(card.content.length < 2200, "the card stays smaller than the conversation it replaced");
});

test("folding twice is a no-op the second time", () => {
  const messages = conversation(12);
  const once = compactConversation(messages);
  const twice = compactConversation(once.messages);
  assert.equal(twice.folded, 0);
  assert.equal(twice.messages, once.messages);
});

test("a second fold merges the older card instead of losing what it said", () => {
  const first = compactConversation(conversation(12));
  const longer = first.messages.concat(conversation(10));
  const second = compactConversation(longer, { budget: 500 });
  const card = second.messages[0];
  assert.ok(card.content.includes("请求0"), "the first card's summary survives inside the new one");
  assert.ok(second.folded > first.folded, "the count accumulates across folds");
  assert.equal(second.messages.filter((message) => message.folded).length, 1, "there is still exactly one card");
});

test("the newest turns are never folded, even when they are the largest", () => {
  const huge = turn("assistant", 40_000, "巨：");
  const messages = conversation(3).concat([huge]);
  const result = compactConversation(messages, { budget: 100 });
  assert.ok(result.messages.includes(huge), "the newest message is kept whole");
});

test("budget and window are configurable", () => {
  const messages = conversation(4);
  assert.equal(shouldCompact(messages, { budget: 10_000 }), false);
  assert.equal(shouldCompact(messages, { budget: 100 }), true);
  const result = compactConversation(messages, { budget: 100, keepRecent: 2 });
  assert.equal(result.messages.length, 3);
  assert.equal(shouldCompact(result.messages, { budget: 100, keepRecent: 2 }), false, "what was folded is small enough now");
});

test("the default budget is a real number of tokens, not a character count", () => {
  assert.ok(CONTEXT_BUDGET_TOKENS >= 4000 && CONTEXT_BUDGET_TOKENS <= 32000);
  assert.equal(conversationTokens([turn("user", 100)]), 100, "one CJK glyph is about one token");
  assert.equal(conversationTokens([turn("user", 100, "请求")]), 102, "and the words in front of them count too");
  assert.equal(conversationTokens(null), 0);
});

test("the summary is on the wire exactly once, where it sits on screen", () => {
  const folded = compactConversation(conversation(12));
  const wire = buildWire(folded.messages.slice(0, -1), "you are a coding agent");
  assert.equal(wire[0].role, "system");
  assert.equal(wire[1].role, "assistant", "the card is a normal turn for the model");
  assert.equal(wire.filter((row) => row.content.includes("Earlier context")).length, 1);
  assert.equal(wire.length, folded.messages.length, "system prompt plus every kept message");
  assert.deepEqual(buildWire([{ role: "assistant", content: "   " }]), [], "an empty placeholder is not sent");
});


test("wire keeps user images for model rounds and never assigns them to assistant turns", () => {
  const pixels = [{ mime: "image/png", data: "iVBORw0KGgo=", name: "shot.png" }];
  const rows = buildWire([
    { role: "user", content: "[Image: shot.png]", images: pixels },
    { role: "assistant", content: "I see it" },
    { role: "assistant", content: "not mine", images: pixels },
  ], "system");
  assert.deepEqual(rows[1].images, pixels);
  assert.equal(rows[2].images, undefined);
  assert.equal(rows[3].images, undefined);
});

test("an image-only user turn is not dropped by the wire builder", () => {
  const rows = buildWire([{ role: "user", content: "", images: [{ mime: "image/png", data: "iVBORw0KGgo=" }] }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, "user");
  assert.equal(rows[0].images.length, 1);
});
