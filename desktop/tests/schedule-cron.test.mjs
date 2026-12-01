import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCron, normalizeRule, nextOccurrence } from "../src/shared/schedule.ts";

test("cron accepts the shapes people actually type", () => {
  assert.ok(parseCron("0 9 * * 1-5"));
  assert.ok(parseCron("*/15 9-17 * * 1-5"));
  assert.ok(parseCron("0,30 8,20 * * *"));
  assert.equal(parseCron("* * *"), null);
  assert.equal(parseCron("61 * * * *"), null);
  assert.equal(parseCron("0 9 * * mon"), null);
});

test("day-of-week treats 7 as Sunday", () => {
  const sunday = parseCron("0 0 * * 7");
  assert.deepEqual(sunday.weekday, [0]);
});

test("the next cron occurrence is strictly after the reference", () => {
  const base = new Date(2026, 11, 1, 9, 0, 30).getTime(); // Tuesday 09:00:30
  const rule = { kind: "cron", expression: "0 9 * * *" };
  const next = nextOccurrence(rule, base);
  assert.ok(next !== null);
  const at = new Date(next);
  assert.equal(at.getHours(), 9);
  assert.equal(at.getMinutes(), 0);
  assert.equal(at.getSeconds(), 0);
  assert.equal(at.getDate(), 2, "fired at 09:00:30, so it is tomorrow");
});

test("weekday filters are honoured", () => {
  const monday = new Date(2026, 10, 30, 8, 0, 0).getTime();
  const rule = { kind: "cron", expression: "0 9 * * 1-5" };
  const at = new Date(nextOccurrence(rule, monday));
  assert.ok([1, 2, 3, 4, 5].includes(at.getDay()));
});

test("after folds into a one-off instant at least a minute out", () => {
  const before = Date.now();
  const normalized = normalizeRule({ kind: "after", seconds: 300 });
  assert.ok(!("error" in normalized));
  assert.equal(normalized.rule.kind, "at");
  assert.ok(normalized.rule.at >= before + 299_000);
  assert.equal(normalizeRule({ kind: "after", seconds: 5 }).error, "frequency_too_high");
});

test("an invalid cron is refused instead of guessed at", () => {
  assert.equal(normalizeRule({ kind: "cron", expression: "every morning" }).error, "invalid_rule");
});

test("a leap-day expression reaches the next 29 February", () => {
  const rule = { kind: "cron", expression: "0 0 29 2 *" };
  const next = nextOccurrence(rule, new Date(2026, 0, 1).getTime());
  assert.ok(next !== null, "29 February must not be treated as impossible");
  const date = new Date(next);
  assert.equal(date.getMonth(), 1);
  assert.equal(date.getDate(), 29);
  assert.equal(date.getFullYear(), 2028);
});
