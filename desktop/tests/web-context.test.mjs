import { test } from "node:test";
import assert from "node:assert/strict";
import { formatWebContext, MAX_CONTEXT_CHARS } from "../src/shared/web-context.ts";

/**
 * The quoted block is what the model reads as context, so the source line, the
 * quoting and the truncation notice are all part of the contract.
 */
test("a short page is quoted with its source", () => {
  const { body, truncated } = formatWebContext("https://example.com/a", "第一行\n第二行");
  assert.equal(truncated, false);
  assert.ok(body.startsWith("> 来源：https://example.com/a"));
  assert.ok(body.includes("> 第一行"));
  assert.ok(body.includes("> 第二行"));
});

test("the title is carried when the page has one", () => {
  const { body } = formatWebContext("https://example.com", "text", "Example Domain");
  assert.ok(body.includes("https://example.com — Example Domain"));
});

test("an empty page says so instead of quoting nothing", () => {
  const { body } = formatWebContext("https://example.com", "   ");
  assert.ok(body.includes("页面没有可读文本"));
});

test("a long page is cut near a sentence and counts what it kept", () => {
  const paragraph = "这是一个句子。";
  const long = paragraph.repeat(Math.ceil(MAX_CONTEXT_CHARS / paragraph.length) + 200);
  const { body, truncated } = formatWebContext("https://example.com/long", long);
  assert.equal(truncated, true);
  assert.ok(body.length < long.length);
  assert.ok(/已截取前 \d+ 字，共 \d+ 字/.test(body));
  const kept = Number(/已截取前 (\d+) 字/.exec(body)[1]);
  assert.ok(kept <= MAX_CONTEXT_CHARS);
  assert.ok(kept > MAX_CONTEXT_CHARS * 0.6);
});

test("blank runs are collapsed so the quote stays readable", () => {
  const { body } = formatWebContext("https://example.com", "a\n\n\n\n\nb");
  assert.ok(body.includes("> a\n>\n> b"));
});
