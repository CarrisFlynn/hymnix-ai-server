import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRrule, nextRrule } from "../src/shared/rrule.ts";

const at = (y, mo, d, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();

test("a weekly rule on weekdays skips the weekend", () => {
  const rule = parseRrule("DTSTART:20261204T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
  assert.ok(rule);
  // 2026-12-04 is a Friday; the next weekday occurrence is Monday the 7th.
  const next = nextRrule(rule, at(2026, 12, 4, 10));
  assert.equal(new Date(next).getDay(), 1);
  assert.equal(new Date(next).getDate(), 7);
});

test("interval is honoured", () => {
  const rule = parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=DAILY;INTERVAL=3");
  assert.ok(rule);
  const first = nextRrule(rule, at(2026, 12, 1, 8));
  assert.equal(new Date(first).getDate(), 1);
  const second = nextRrule(rule, first);
  assert.equal(new Date(second).getDate(), 4);
});

test("the last monday of a month is a supported ordinal", () => {
  const rule = parseRrule("DTSTART:20261101T090000\nRRULE:FREQ=MONTHLY;BYDAY=-1MO");
  assert.ok(rule);
  const next = nextRrule(rule, at(2026, 11, 1));
  const date = new Date(next);
  assert.equal(date.getDay(), 1);
  assert.equal(date.getMonth(), 10);
  assert.equal(date.getDate(), 30, "November 2026 ends on a Monday the 30th");
});

test("until stops the series", () => {
  const rule = parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=DAILY;UNTIL=20261203T235959");
  assert.ok(rule);
  assert.ok(nextRrule(rule, at(2026, 12, 1, 10)) !== null);
  assert.equal(nextRrule(rule, at(2026, 12, 4, 0)), null);
});

test("unsupported rules are refused instead of approximated", () => {
  assert.equal(parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=SECONDLY"), null);
  assert.equal(parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=WEEKLY;BYSETPOS=1"), null);
  assert.equal(parseRrule("RRULE:FREQ=DAILY"), null);
});

test("COUNT limits the series to the stated number of occurrences", () => {
  const rule = parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=DAILY;COUNT=3");
  assert.ok(rule);
  const first = nextRrule(rule, new Date(2026, 11, 1, 8).getTime());
  const second = nextRrule(rule, first);
  const third = nextRrule(rule, second);
  const fourth = nextRrule(rule, third);
  assert.ok(first !== null && second !== null && third !== null);
  assert.equal(fourth, null, "a three-occurrence rule stops after the third");
});

test("COUNT and UNTIL together are refused", () => {
  assert.equal(parseRrule("DTSTART:20261201T090000\nRRULE:FREQ=DAILY;COUNT=3;UNTIL=20261210T235959"), null);
});
