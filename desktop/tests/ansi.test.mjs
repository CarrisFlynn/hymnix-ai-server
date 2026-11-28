import { test } from "node:test";
import assert from "node:assert/strict";
import { stripControl } from "../src/renderer/lib/pure.js";

test("colour codes and control characters do not reach a one-line row", () => {
  assert.equal(stripControl("\u001b[31mred\u001b[0m ok"), "red ok");
  assert.equal(stripControl("\u001b]0;title\u0007body"), "body");
  assert.equal(stripControl("bell\u0007 tab\there"), "bell tab\there", "a tab is indentation, not noise");
  assert.equal(stripControl("plain text"), "plain text");
  assert.equal(stripControl(null), "");
  assert.equal(stripControl("\u001b[2Kclear"), "clear");
});
