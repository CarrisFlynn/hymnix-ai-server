import { test } from "node:test";
import assert from "node:assert/strict";
import { sliceJobOutput } from "../src/renderer/lib/jobs.js";

/**
 * A long job log has a middle, and the tool could only hand over the end.
 *
 * job.output returned the tail: right for "how did it fail", useless for a log whose
 * explanation sits at line 40. The answer now says which characters it covers, so the
 * caller can page instead of guessing.
 */

const log = Array.from({ length: 200 }, (_, index) => "line " + index).join("\n");

test("the default is still the tail", () => {
  const slice = sliceJobOutput(log, { maxChars: 200 });
  assert.equal(slice.text, log.slice(-200));
  assert.equal(slice.truncated, true);
  assert.equal(slice.end, log.length);
  assert.equal(slice.total, log.length);
  assert.ok(slice.start > 0);
});

test("an offset reads the middle", () => {
  // The window has a floor of 200 characters: a window smaller than that is not worth
  // a round trip.
  const slice = sliceJobOutput(log, { offset: 100, maxChars: 200 });
  assert.equal(slice.start, 100);
  assert.equal(slice.end, 300);
  assert.equal(slice.text, log.slice(100, 300));
  assert.equal(slice.truncated, true);
});

test("a short log is one window with nothing left out", () => {
  const slice = sliceJobOutput("boom\n", { maxChars: 8000 });
  assert.equal(slice.text, "boom\n");
  assert.equal(slice.truncated, false);
  assert.deepEqual([slice.start, slice.end, slice.total], [0, 5, 5]);
});

test("an offset past the end is an empty window, not an error", () => {
  const slice = sliceJobOutput("short", { offset: 500 });
  assert.equal(slice.text, "");
  assert.equal(slice.start, 5);
  assert.equal(slice.end, 5);
});
