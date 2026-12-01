import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence } from "../src/shared/schedule.ts";

test("the three cases the audit measured now land on the same day", () => {
  const cases = [
    { at: new Date(2026, 11, 4, 12, 0).getTime(), expr: "0 18 * * *", expect: [12, 4, 18, 0] },
    { at: new Date(2026, 11, 4, 12, 0).getTime(), expr: "30 14 * * *", expect: [12, 4, 14, 30] },
    { at: new Date(2026, 11, 4, 6, 0).getTime(), expr: "0 9 * * 1-5", expect: [12, 4, 9, 0] },
  ];
  for (const item of cases) {
    const next = nextOccurrence({ kind: "cron", expression: item.expr }, item.at);
    assert.ok(next !== null, item.expr);
    const d = new Date(next);
    assert.deepEqual([d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()], item.expect, item.expr);
  }
});

test("an impossible date is still cheap after the same-day fix", () => {
  const started = Date.now();
  assert.equal(nextOccurrence({ kind: "cron", expression: "0 0 31 2 *" }, new Date(2026, 0, 1).getTime()), null);
  assert.ok(Date.now() - started < 200);
});
