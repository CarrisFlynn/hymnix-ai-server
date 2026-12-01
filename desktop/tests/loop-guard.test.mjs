import { test } from "node:test";
import assert from "node:assert/strict";
import { ARGUMENTS_PREVIEW_CHARS, RepeatGuard, canonicalArguments, repeatReminder } from "../src/renderer/lib/loop-guard.js";

// A model stuck on one failing command sends the same call again and again: the third
// attempt cannot behave differently from the second, so the loop needs a nudge. The
// nudge is advisory (the call still runs) and belongs to one turn (it is never saved).

test("the same arguments in a different order are the same call", () => {
  const left = canonicalArguments(JSON.stringify({ command: "pnpm test", cwd: "." }));
  const right = canonicalArguments(JSON.stringify({ cwd: ".", command: "pnpm test" }));
  assert.equal(left, right);
  assert.equal(canonicalArguments("{ \"cwd\": \".\", \"command\": \"pnpm test\" }"), left, "whitespace is not part of a call");
  assert.equal(canonicalArguments(JSON.stringify({ a: { z: 1, y: 2 } })), JSON.stringify({ a: { y: 2, z: 1 } }), "nested objects sort too");
  assert.equal(canonicalArguments("not json"), "not json", "an unparsable blob is compared as text, not dropped");
  assert.equal(canonicalArguments(""), "{}");
  assert.equal(canonicalArguments(undefined), "{}");
});

test("reminders land at the third, fifth and eighth identical call", () => {
  const guard = new RepeatGuard();
  const fired = [];
  for (let index = 1; index <= 9; index += 1) {
    const verdict = guard.observe("shell.run", JSON.stringify({ command: "pnpm test", cwd: "." }));
    assert.equal(verdict.repeats, index);
    if (verdict.reminder) fired.push(index);
  }
  assert.deepEqual(fired, [3, 5, 8], "each threshold fires once, not on every call after it");
});

test("a different call starts a new streak", () => {
  const guard = new RepeatGuard();
  guard.observe("shell.run", JSON.stringify({ command: "a" }));
  guard.observe("shell.run", JSON.stringify({ command: "a" }));
  const switched = guard.observe("shell.run", JSON.stringify({ command: "b" }));
  assert.equal(switched.repeats, 1);
  assert.equal(switched.reminder, null);
  assert.equal(guard.observe("shell.run", JSON.stringify({ command: "b" })).reminder, null);
  const third = guard.observe("shell.run", JSON.stringify({ command: "b" }));
  assert.ok(third.reminder, "the new streak earns its own third-call reminder");
});

test("a tool whose repeats are legitimate does not count and does not interrupt", () => {
  const guard = new RepeatGuard();
  guard.observe("shell.run", JSON.stringify({ command: "pnpm test" }));
  const skipped = guard.observe("todo_write", JSON.stringify({ todos: [] }));
  assert.equal(skipped.repeats, 0);
  assert.equal(skipped.reminder, null);
  guard.observe("shell.run", JSON.stringify({ command: "pnpm test" }));
  const third = guard.observe("shell.run", JSON.stringify({ command: "pnpm test" }));
  assert.ok(third.reminder, "updating a todo list between calls is not a change of approach");
});

test("the reminder names the tool, counts the repeats and caps the arguments", () => {
  const long = "x".repeat(ARGUMENTS_PREVIEW_CHARS + 200);
  const text = repeatReminder({ tool: "fs.read", repeats: 5, arguments: JSON.stringify({ path: "a.ts", pad: long }) });
  assert.match(text, /same fs\.read call has now run 5 times/);
  assert.ok(text.length <= ARGUMENTS_PREVIEW_CHARS + 400, "one long argument blob cannot make the nudge huge");
  assert.ok(text.includes("…"), "the cut is visible rather than implied");
  const empty = repeatReminder({ tool: "time.now", repeats: 3, arguments: "{}" });
  assert.ok(!empty.includes("Arguments:"), "no arguments to show, no empty label");
});

test("reset starts a new turn", () => {
  const guard = new RepeatGuard();
  guard.observe("shell.run", JSON.stringify({ command: "a" }));
  guard.observe("shell.run", JSON.stringify({ command: "a" }));
  guard.reset();
  const after = guard.observe("shell.run", JSON.stringify({ command: "a" }));
  assert.equal(after.repeats, 1, "a new user message does not inherit the previous turn's streak");
});
