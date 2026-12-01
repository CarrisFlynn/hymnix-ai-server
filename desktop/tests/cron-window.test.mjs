import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence } from "../src/shared/schedule.ts";

test("an impossible date returns null quickly instead of scanning five years of minutes", () => {
  const started = Date.now();
  const next = nextOccurrence({ kind: "cron", expression: "0 0 31 2 *" }, new Date(2026, 0, 1).getTime());
  const ms = Date.now() - started;
  assert.equal(next, null);
  assert.ok(ms < 200, "took " + ms + "ms");
});

test("a weekday cron still lands on a weekday", () => {
  const next = nextOccurrence({ kind: "cron", expression: "0 9 * * 1-5" }, new Date(2026, 11, 4, 12).getTime());
  assert.ok(next !== null);
  const day = new Date(next).getDay();
  assert.ok(day >= 1 && day <= 5);
});
