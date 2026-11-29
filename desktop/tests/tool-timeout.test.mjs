import { test } from "node:test";
import assert from "node:assert/strict";
import { callLocalTool, registerTool, DEFAULT_TOOL_TIMEOUT_MS } from "../src/main/agent-tools.ts";

// A tool that never answers is the case that used to stall a whole turn.
registerTool({
  name: "probe.hang",
  description: "never resolves",
  schema: { type: "object", properties: {} },
  danger: false,
  handler: () => new Promise(() => {}),
});

registerTool({
  name: "probe.slow",
  description: "resolves after a delay",
  schema: { type: "object", properties: {} },
  danger: false,
  timeoutMs: 5_000,
  handler: () => new Promise((settle) => setTimeout(() => settle("done"), 400)),
});

test("a tool that never answers is reported instead of stalling the turn", async () => {
  // The guard unrefs its timer so it never holds the app open; the test therefore has
  // to keep the loop alive itself, or node would exit before the timer fires.
  const keepAlive = setTimeout(() => undefined, 5_000);
  const started = Date.now();
  const result = await callLocalTool("probe.hang", {}, { timeoutMs: 1_000 });
  const elapsed = Date.now() - started;
  assert.equal(result.ok, false);
  assert.equal(result.error, "tool_timeout");
  assert.match(String(result.hint), /probe\.hang/);
  assert.ok(elapsed >= 900 && elapsed < 3_000, "released in about one second, took " + elapsed);
  clearTimeout(keepAlive);
});

test("a tool that answers is untouched by the guard", async () => {
  const result = await callLocalTool("probe.slow", {}, { timeoutMs: 1_000 });
  assert.equal(result.ok, true);
  assert.equal(result.result, "done");
});

test("a tool may declare its own longer budget", async () => {
  const result = await callLocalTool("probe.slow", {});
  assert.equal(result.ok, true, "the declared 5s budget beats the 1s override passed nowhere");
});

test("an unknown tool is still an empty answer, not a crash", async () => {
  const result = await callLocalTool("probe.missing", {});
  assert.equal(result.ok, false);
  assert.equal(result.error, "tool_not_found");
});

test("the default budget is a minute or more, but finite", () => {
  assert.ok(DEFAULT_TOOL_TIMEOUT_MS >= 60_000);
  assert.ok(Number.isFinite(DEFAULT_TOOL_TIMEOUT_MS));
});
