import { test } from "node:test";
import assert from "node:assert/strict";
import { compactConversation } from "../src/renderer/lib/compaction.js";
import { sessionUsage } from "../src/renderer/lib/usage.js";

function longConversation(turns) {
  const messages = [];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: "user", content: "请求 " + i + " " + "x".repeat(400) });
    messages.push({ role: "assistant", content: "回答 " + i + " " + "y".repeat(900) });
  }
  return messages;
}

test("folding a conversation does not lower its reported usage", () => {
  const messages = longConversation(20);
  const before = sessionUsage(messages);
  const folded = compactConversation(messages, { budget: 3000, keepRecent: 4 });
  assert.ok(folded.folded > 0, "the fixture must actually fold");
  const after = sessionUsage(folded.messages);
  assert.ok(after.tokens >= before.tokens * 0.98, "usage kept: before " + before.tokens + ", after " + after.tokens);
});

test("folding twice does not double count", () => {
  const messages = longConversation(20);
  const once = compactConversation(messages, { budget: 3000, keepRecent: 6 });
  const twice = compactConversation(once.messages, { budget: 3000, keepRecent: 4 });
  const first = sessionUsage(once.messages);
  const second = sessionUsage(twice.messages);
  assert.ok(second.tokens <= first.tokens * 1.02 && second.tokens >= first.tokens * 0.98,
    "a second fold keeps the same total: first " + first.tokens + ", second " + second.tokens);
});

test("a card without a usage record still contributes its own text", () => {
  const usage = sessionUsage([{ role: "assistant", folded: true, content: "summary text" }]);
  assert.ok(usage.tokens > 0);
});
