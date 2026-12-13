import { test } from "node:test";
import assert from "node:assert/strict";
import { clampFontSize, FONT_SIZE_RANGES } from "../src/shared/type-scale.ts";

/**
 * The three type sizes are free-form numbers in a JSON document that a user can also
 * edit by hand, so the boundary is the product: 99px of conversation text or "11px"
 * as a string must never reach the document.
 */
test("ranges are the ones DSH uses", () => {
  assert.deepEqual(FONT_SIZE_RANGES.content, { min: 10, max: 22, fallback: 14 });
  assert.deepEqual(FONT_SIZE_RANGES.code, { min: 10, max: 16, fallback: 11 });
  assert.deepEqual(FONT_SIZE_RANGES.terminal, { min: 10, max: 20, fallback: 13 });
});

test("values clamp to the role range", () => {
  assert.equal(clampFontSize("content", 99), 22);
  assert.equal(clampFontSize("content", 1), 10);
  assert.equal(clampFontSize("code", 18), 16);
  assert.equal(clampFontSize("terminal", 20), 20);
});

test("junk falls back to the default", () => {
  assert.equal(clampFontSize("content", undefined), 14);
  assert.equal(clampFontSize("content", "abc"), 14);
  assert.equal(clampFontSize("code", null), 11);
  assert.equal(clampFontSize("terminal", NaN), 13);
});

test("fractions round to whole pixels", () => {
  assert.equal(clampFontSize("content", 15.6), 16);
  assert.equal(clampFontSize("content", "17"), 17);
});
