import { test } from "node:test";
import assert from "node:assert/strict";
import { compileLinearRegex, LinearRegexError } from "../src/main/regex-linear.ts";

/**
 * The linear-time matcher behind repo.search's regex mode.
 *
 * The point of this engine is not that it supports every pattern — it is that a
 * pattern may be wrong, hostile, or both, and the app must still answer in
 * bounded time. So the tests cover the grammar a code search actually needs, the
 * constructs that are refused by name, and one pattern that would freeze a
 * backtracking engine.
 */

const matches = (pattern, line) => compileLinearRegex(pattern).test(line);

test("alternation and anchors answer the query literal search could not express", () => {
  const pattern = "^(async )?function |^class ";
  assert.equal(matches(pattern, "async function load() {}"), true);
  assert.equal(matches(pattern, "function plain() {}"), true);
  assert.equal(matches(pattern, "class Store {}"), true);
  assert.equal(matches(pattern, "  async function nested() {}"), false, "^ is a line start, not a word start");
  assert.equal(matches(pattern, "const x = 1; class Later {}"), false);
});

test("classes, ranges and quantifiers read like a grep pattern", () => {
  assert.equal(matches("[A-Z][a-z]+\\(\\d{2}\\)", "call ParseTo(12);"), true);
  assert.equal(matches("[A-Z][a-z]+\\(\\d{2}\\)", "call parse(12);"), false);
  assert.equal(matches("[A-Z][a-z]+\\(\\d{2}\\)", "call parseTo(12);"), true, "To(12) is a capitalised name");
  assert.equal(matches("a{2,3}", "baaa"), true);
  assert.equal(matches("a{2,3}", "baaaa"), true, "a longer run still contains a{2,3}");
  assert.equal(matches("a{3}", "baa"), false);
  assert.equal(matches("(?:ab)+c", "xxababc"), true);
  assert.equal(matches("[^a]+$", "bbb"), true);
  assert.equal(matches("[^a]+$", "bbb a"), false, "the negated class cannot cross the space");
});

test("word boundaries are boundaries, not letters", () => {
  assert.equal(matches("\\bTODO\\b", "// TODO: fix"), true);
  assert.equal(matches("\\bTODO\\b", "// TODOS here"), false);
  assert.equal(matches("\\bTODO\\b", "TODO"), true);
  assert.equal(matches("\\BODO", "TODO"), true);
});

test("dots, escapes and literal text behave", () => {
  assert.equal(matches("k\\.v", "k.v"), true);
  assert.equal(matches("k\\.v", "kxv"), false);
  assert.equal(matches("a.c", "abc"), true);
  assert.equal(matches("a.c", "a\nc"), false, "one line at a time: a dot never crosses the row");
  assert.equal(matches("中文", "这是中文行"), true);
  assert.equal(matches("\\s+$", "trailing   "), true);
  assert.equal(matches("^$", ""), true);
  assert.equal(matches("^$", "x"), false);
});

test("an empty-matching pattern still answers, and says it is not a literal", () => {
  const empty = compileLinearRegex("x*");
  assert.equal(empty.literal, false);
  assert.equal(empty.test("nothing here"), true);
  assert.equal(empty.test(""), true);
});

test("a plain string is matched as a substring, without the machine", () => {
  const plain = compileLinearRegex("needle");
  assert.equal(plain.literal, true);
  assert.equal(plain.test("hay needle hay"), true);
  assert.equal(plain.test("Needle"), false, "no implicit case folding");
  assert.equal(compileLinearRegex("a.b").literal, false);
  assert.equal(compileLinearRegex("async function").literal, true, "a phrase with a space is still plain");
});

test("backreferences, lookaround, named groups and properties are refused by name", () => {
  for (const pattern of ["(a)\\1", "(?=x)", "(?!x)", "(?<=x)y", "(?<!x)y", "(?<name>a)", "\\p{L}"]) {
    assert.throws(
      () => compileLinearRegex(pattern),
      (error) => error instanceof LinearRegexError && error.code === "regex_unsupported",
      pattern + " must be refused, not run",
    );
  }
});

test("a malformed pattern names what is wrong instead of matching nothing", () => {
  const broken = [
    ["[a-", /never closed/],
    ["(a", /never closed/],
    ["a**", /nothing for the quantifier/],
    ["a{3,1}", /out of order/],
    ["*x", /nothing for the quantifier/],
    ["abc\\", /lone backslash/],
    ["\\x4", /hexadecimal/],
  ];
  for (const [pattern, message] of broken) {
    assert.throws(
      () => compileLinearRegex(pattern),
      (error) => error instanceof LinearRegexError && error.code === "regex_invalid" && message.test(error.message),
      pattern,
    );
  }
});

test("a pattern too large to sweep is refused before the sweep", () => {
  assert.throws(() => compileLinearRegex("a{0,900}"), (error) => error.code === "regex_too_complex");
  assert.throws(() => compileLinearRegex("(abcdefghij){500}"), (error) => error.code === "regex_too_complex");
  assert.throws(() => compileLinearRegex("x".repeat(2100)), (error) => error.code === "regex_too_complex");
});

test("the pattern that would freeze a backtracking engine returns in milliseconds", () => {
  const hostile = compileLinearRegex("(a+)+$");
  const line = "a".repeat(60) + "b";
  const started = performance.now();
  const answer = hostile.test(line);
  const elapsed = performance.now() - started;
  assert.equal(answer, false);
  assert.ok(elapsed < 1000, "60 a's and a b must not take a second: took " + elapsed.toFixed(1) + "ms");
  // The same program still answers yes when it should.
  assert.equal(hostile.test("aaa"), true);
});

test("an alternation of two quantified branches is linear too", () => {
  const pattern = compileLinearRegex("(a|aa)+$");
  const started = performance.now();
  assert.equal(pattern.test("a".repeat(200) + "b"), false);
  assert.equal(pattern.test("a".repeat(200)), true);
  assert.ok(performance.now() - started < 1000, "200 characters must stay fast");
});
