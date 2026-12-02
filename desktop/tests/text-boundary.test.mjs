import { test } from "node:test";
import assert from "node:assert/strict";
import { cutAtCharBoundary } from "../src/main/text-boundary.ts";

/**
 * One cut, used by every text-producing tool.
 *
 * The search preview, the file window, a fetched page and a terminal read all cap
 * their text. Each used slice(0, cap), which counts UTF-16 units and can split an
 * emoji in half or orphan a combining mark. They share this function now.
 */

const loneSurrogate = (text) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      const previous = text.charCodeAt(index - 1);
      if (!(previous >= 0xd800 && previous <= 0xdbff)) return true;
    }
  }
  return false;
};

test("a text shorter than the cap is untouched", () => {
  assert.equal(cutAtCharBoundary("hello", 10), 5);
  assert.equal(cutAtCharBoundary("hello", 5), 5);
});

test("an odd cap inside an emoji steps back one unit", () => {
  const text = "ab😀cd";
  // "ab" + high surrogate is at index 2; a cap of 3 would split it.
  assert.equal(cutAtCharBoundary(text, 3), 2);
  assert.equal(loneSurrogate(text.slice(0, cutAtCharBoundary(text, 3))), false);
  assert.equal(cutAtCharBoundary(text, 4), 4, "a cap after the pair keeps it");
});

test("a combining mark is never left without its base", () => {
  const text = "cafe\u0301 and more";
  const cut = cutAtCharBoundary(text, 5);
  const kept = text.slice(0, cut);
  assert.equal(/\u0301$/.test(kept), false, JSON.stringify(kept));
  assert.equal(cut, 4);
});

test("a cap inside the first emoji keeps nothing rather than half", () => {
  const cut = cutAtCharBoundary("😀😀", 1);
  assert.equal(cut, 0);
  assert.equal(loneSurrogate("😀😀".slice(0, cut)), false);
});

test("a long run of emoji stays whole", () => {
  const text = "😀".repeat(1000);
  for (const cap of [1, 999, 1000, 1001, 1500, 1999]) {
    const kept = text.slice(0, cutAtCharBoundary(text, cap));
    assert.equal(loneSurrogate(kept), false, "cap " + cap);
  }
});
