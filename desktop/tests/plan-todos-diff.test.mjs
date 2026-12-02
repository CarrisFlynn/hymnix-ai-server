import { test } from "node:test";
import assert from "node:assert/strict";
import { todosDiff } from "../src/renderer/lib/plan.js";

/**
 * The plan is normalised, and the answer now says how.
 *
 * applyTodos keeps 30 steps, merges duplicates and ignores blanks; the tool replied
 * with only the final count, so a model that sent 35 todos saw a smaller number and
 * no reason for it.
 */

test("a clean list is kept whole", () => {
  const diff = todosDiff({ todos: [{ content: "a", status: "pending" }, { content: "b" }] });
  assert.deepEqual(diff, { given: 2, kept: 2, blank: 0, duplicates: 0, over: 0 });
});

test("duplicates and blanks are counted", () => {
  const diff = todosDiff({ todos: ["a", "a", "  ", { content: "b" }] });
  assert.equal(diff.given, 4);
  assert.equal(diff.kept, 2);
  assert.equal(diff.duplicates, 1);
  assert.equal(diff.blank, 1);
});

test("the limit is reported, not silently applied", () => {
  const many = Array.from({ length: 35 }, (_, index) => "step " + index);
  const diff = todosDiff({ todos: many });
  assert.equal(diff.given, 35);
  assert.equal(diff.kept, 30);
  assert.equal(diff.over, 5);
});

test("a bare array is accepted like the tool payload", () => {
  assert.equal(todosDiff(["x", "y"]).kept, 2);
});
