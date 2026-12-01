import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTEXT_BUDGET_TOKENS, buildWire, compactConversation, conversationTokens, forceCompact } from "../src/renderer/lib/compaction.js";

// /compact folds on demand, before the automatic budget would: a long task should not
// have to start with whatever room is left. This is the same deterministic fold, so
// the asks stay verbatim and the assistant's prose collapses to a count.

const turn = (role, text) => ({ role, content: text, at: "2026-12-01T00:00:00.000Z" });

// Real turns are long enough that the fold is a saving; three-word messages are not a
// conversation, they are a card that costs more than what it replaces.
function conversation(count) {
  const rows = [];
  for (let index = 0; index < count; index += 1) rows.push(turn(index % 2 === 0 ? "user" : "assistant", "message " + index + " about the build " + "detail ".repeat(80)));
  return rows;
}

test("a conversation with nothing to fold comes back untouched", () => {
  const short = conversation(3);
  const result = forceCompact(short);
  assert.equal(result.folded, 0);
  assert.equal(result.messages, short, "the same array, so a caller can skip its update");
});

test("a conversation under budget still folds when asked", () => {
  const rows = conversation(12);
  const before = conversationTokens(rows);
  assert.ok(before < CONTEXT_BUDGET_TOKENS, "the automatic trigger would not fire here");
  const result = forceCompact(rows);
  assert.ok(result.folded > 0, "on demand means on demand");
  assert.ok(result.messages.length < rows.length);
  assert.ok(result.tokensAfter < result.tokensBefore);
  assert.equal(result.tokensBefore, before);
});

test("the card keeps every ask and stands in for the folded turns", () => {
  const rows = conversation(12);
  const result = forceCompact(rows, {
    format: (info) => "CARD|" + info.requests.join("|") + "|dropped=" + info.assistants + "|kept=" + info.keptRecent,
  });
  const card = result.messages[0];
  assert.equal(card.folded, true);
  assert.equal(card.foldedCount, result.folded);
  const text = String(card.content);
  assert.ok(text.startsWith("CARD|"), text.slice(0, 40));
  for (const row of rows.slice(0, 6)) if (row.role === "user") assert.ok(text.includes(row.content.slice(0, 100)), "every folded ask is quoted (long ones are cut at 160 characters, not paraphrased)");
  assert.equal(result.messages.length, 7, "one card plus the six newest turns");
  assert.deepEqual(result.messages.slice(1), rows.slice(6), "the recent turns are not rewritten");
  const wire = buildWire(result.messages, "sys");
  assert.equal(wire[0].role, "system");
  assert.equal(wire[1].role, "assistant", "the card reaches the model as the assistant turn it replaced");
});

test("the automatic path is unchanged and still waits for the budget", () => {
  const rows = conversation(12);
  const result = compactConversation(rows, { budget: CONTEXT_BUDGET_TOKENS });
  assert.equal(result.folded, 0, "an under-budget conversation is not folded behind the user's back");
});

test("asking twice does nothing when there is nothing left to fold", () => {
  const once = forceCompact(conversation(20));
  const again = forceCompact(once.messages);
  assert.equal(again.folded, 0, "one card plus the newest turns is already the smallest honest history");
  assert.equal(again.messages, once.messages);
});

test("a later fold carries the cost of the card it replaces", () => {
  const first = forceCompact(conversation(20));
  const grown = first.messages.concat(conversation(10));
  const second = forceCompact(grown);
  assert.ok(second.folded > first.folded, "the second card counts the turns the first one stood in for");
  const card = second.messages[0];
  assert.equal(card.foldedCount, second.folded);
  assert.ok(String(card.content).includes(String(first.messages[0].content).slice(0, 40)), "the new card quotes the old summary instead of forgetting it");
  assert.ok(card.foldedUsage.prompts + card.foldedUsage.replies >= first.messages[0].foldedUsage.prompts + first.messages[0].foldedUsage.replies, "usage stays monotonic across folds");
});
