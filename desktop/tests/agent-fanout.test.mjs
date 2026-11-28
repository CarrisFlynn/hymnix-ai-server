import { test } from "node:test";
import assert from "node:assert/strict";
import { FANOUT_LIMIT, FANOUT_PARALLEL, mapWithLimit, normalizeFanout, summarizeFanout } from "../src/renderer/lib/agents.js";

test("a fan-out list is trimmed, named and bounded", () => {
  const planned = normalizeFanout([
    { name: "alpha", task: "  look at the parser  " },
    { task: "look at the lexer" },
  ]);
  assert.deepEqual(planned.tasks, [
    { name: "alpha", task: "look at the parser" },
    { name: "agent-2", task: "look at the lexer" },
  ]);
});

test("an unusable list is refused with a reason, not run half-way", () => {
  assert.equal(normalizeFanout([]).error, "tasks_required");
  assert.equal(normalizeFanout([{ task: "   " }]).error, "tasks_required");
  assert.equal(normalizeFanout(null).error, "tasks_required");
  const duplicate = normalizeFanout([{ name: "a", task: "one" }, { name: "a", task: "two" }]);
  assert.equal(duplicate.error, "duplicate_name");
  assert.equal(duplicate.name, "a");
  const many = Array.from({ length: FANOUT_LIMIT + 1 }, (_, index) => ({ task: "t" + index }));
  assert.equal(normalizeFanout(many).error, "too_many_tasks");
  assert.equal(normalizeFanout(many).limit, FANOUT_LIMIT);
});

test("the summary says how many answered, and keeps every answer", () => {
  const summary = summarizeFanout([
    { name: "alpha", status: "done", text: "first" },
    { name: "beta", status: "done", text: "second" },
  ]);
  assert.equal(summary.ok, true);
  assert.equal(summary.answered, 2);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.results.map((row) => row.text), ["first", "second"]);
});

test("one slow agent makes the whole call report what is still running", () => {
  const summary = summarizeFanout([
    { name: "alpha", status: "done", text: "first" },
    { name: "beta", status: "still_running", error: "wait_timeout" },
  ]);
  assert.equal(summary.ok, false);
  assert.equal(summary.answered, 1);
  assert.equal(summary.total, 2);
  assert.equal(summary.results[1].error, "wait_timeout");
  assert.equal(summarizeFanout([]).ok, false, "an empty fan-out did not succeed");
});

test("the fan-out window is capped, and says so", async () => {
  const planned = normalizeFanout([{ task: "a" }, { task: "b" }, { task: "c" }, { task: "d" }]);
  assert.equal(planned.maxParallel, FANOUT_PARALLEL, "a burst of eight at one model is not parallelism");
  assert.equal(normalizeFanout([{ task: "a" }], { maxParallel: 99 }).maxParallel, FANOUT_LIMIT);
  assert.equal(normalizeFanout([{ task: "a" }], { maxParallel: 1 }).maxParallel, 1);
  assert.equal(normalizeFanout([{ task: "a" }], { maxParallel: 0 }).maxParallel, FANOUT_PARALLEL, "zero means the default, not zero concurrency");
});

test("a bounded map keeps the caller's order while running only so many at once", async () => {
  const items = ["a", "b", "c", "d", "e"];
  let inFlight = 0;
  let peak = 0;
  const seen = [];
  const results = await mapWithLimit(items, 2, async (item) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    seen.push(item);
    await new Promise((done) => setTimeout(done, 20));
    inFlight -= 1;
    return item.toUpperCase();
  });
  assert.deepEqual(results, ["A", "B", "C", "D", "E"], "answers stay attached to their task");
  assert.equal(peak, 2, "never more than the window in flight");
  assert.deepEqual(seen.slice().sort(), items.slice().sort(), "every task ran exactly once");
});

test("a window wider than the work does not invent concurrency", async () => {
  let peak = 0;
  let inFlight = 0;
  await mapWithLimit(["only"], 8, async () => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    inFlight -= 1;
    return 1;
  });
  assert.equal(peak, 1);
  assert.deepEqual(await mapWithLimit([], 3, async () => 1), []);
});
