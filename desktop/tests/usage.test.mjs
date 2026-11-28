import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTokenCount, sessionUsage, usageTotals } from "../src/renderer/lib/usage.js";

const cjk = "夜".repeat(100);
const latin = "a".repeat(400);

test("a conversation counts what was asked and what was answered, separately", () => {
  const usage = sessionUsage([
    { role: "user", content: cjk },
    { role: "assistant", content: latin },
    { role: "assistant", content: cjk },
  ]);
  assert.deepEqual(usage, { prompts: 100, replies: 100 + 100, tokens: 300 });
});

test("messages that carry no text cost nothing, and junk is ignored", () => {
  assert.deepEqual(sessionUsage([]), { prompts: 0, replies: 0, tokens: 0 });
  assert.deepEqual(sessionUsage(null), { prompts: 0, replies: 0, tokens: 0 });
  assert.deepEqual(sessionUsage([null, 42, { role: "assistant" }, { role: "user", content: "" }]), { prompts: 0, replies: 0, tokens: 0 });
});

test("the totals across every conversation add up, and only real sessions count", () => {
  const totals = usageTotals([
    { messages: [{ role: "user", content: cjk }, { role: "assistant", content: cjk }] },
    { messages: [{ role: "assistant", content: latin }] },
    { name: "no messages" },
    null,
  ]);
  assert.deepEqual(totals, { count: 2, prompts: 100, replies: 200, tokens: 300 });
});

test("counts stay readable on a row", () => {
  assert.equal(formatTokenCount(0), "0");
  assert.equal(formatTokenCount(812), "812");
  assert.equal(formatTokenCount(1000), "1k");
  assert.equal(formatTokenCount(1234), "1.2k");
  assert.equal(formatTokenCount(34_200), "34k");
  assert.equal(formatTokenCount(1_100_000), "1.1M");
  assert.equal(formatTokenCount("nonsense"), "0");
  assert.equal(formatTokenCount(-5), "0");
});
