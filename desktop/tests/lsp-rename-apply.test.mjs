import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRangeEdits } from "../src/main/lsp.ts";

/** Positions are 1-based; the applier must not care whether it is one line or many. */
test("a single occurrence is replaced where it sits", () => {
  const source = "const add = 1;\n";
  const result = applyRangeEdits(source, [{ line: 1, character: 7, endLine: 1, endCharacter: 10, newText: "plus" }]);
  assert.equal(result.text, "const plus = 1;\n");
  assert.equal(result.applied, 1);
});

test("several edits on one line are applied from the end backwards", () => {
  const source = "add(1) + add(2)\n";
  const result = applyRangeEdits(source, [
    { line: 1, character: 1, endLine: 1, endCharacter: 4, newText: "plus" },
    { line: 1, character: 10, endLine: 1, endCharacter: 13, newText: "plus" },
  ]);
  assert.equal(result.text, "plus(1) + plus(2)\n", "the first edit must not move the second");
  assert.equal(result.applied, 2);
});

test("a multi-line range keeps the line ending of the file", () => {
  const source = "alpha\r\nbeta\r\ngamma\r\n";
  const result = applyRangeEdits(source, [{ line: 1, character: 1, endLine: 2, endCharacter: 5, newText: "ALPHA\r\nBETA" }]);
  assert.equal(result.text, "ALPHA\r\nBETA\r\ngamma\r\n");
});

test("overlapping rows are skipped instead of corrupting the text", () => {
  const source = "abcdef\n";
  const result = applyRangeEdits(source, [
    { line: 1, character: 1, endLine: 1, endCharacter: 4, newText: "X" }, // a-c
    { line: 1, character: 2, endLine: 1, endCharacter: 6, newText: "Y" }, // b-e overlaps
  ]);
  assert.equal(result.text, "aYf\n", "the row applied first (the right-most) survives; the overlapping one is dropped");
  assert.equal(result.applied, 1);
  assert.deepEqual(result.skipped, [{ line: 1, character: 1, reason: "overlap" }], "the dropped row is reported, not swallowed");
});

test("nothing to do is not an error", () => {
  assert.deepEqual(applyRangeEdits("same", []), { text: "same", applied: 0, skipped: [] });
  const beyond = applyRangeEdits("short", [{ line: 99, character: 1, endLine: 99, endCharacter: 2, newText: "x" }]);
  assert.deepEqual(beyond, { text: "short", applied: 0, skipped: [{ line: 99, character: 1, reason: "out_of_range" }] }, "a row past the end is skipped and reported");
});
