import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence } from "../src/shared/schedule.ts";

test("an impossible date returns null quickly instead of scanning five years of minutes", () => {
  const started = process.cpuUsage();
  const wall = Date.now();
  const next = nextOccurrence({ kind: "cron", expression: "0 0 31 2 *" }, new Date(2026, 0, 1).getTime());
  const used = process.cpuUsage(started);
  const cpuMs = (used.user + used.system) / 1000;
  const ms = Date.now() - wall;
  assert.equal(next, null);
  assert.ok(cpuMs < 180, "CPU took " + cpuMs.toFixed(1) + "ms");
  assert.ok(ms < 5000, "wall time took " + ms + "ms");
});

test("a weekday cron still lands on a weekday", () => {
  const next = nextOccurrence({ kind: "cron", expression: "0 9 * * 1-5" }, new Date(2026, 11, 4, 12).getTime());
  assert.ok(next !== null);
  const day = new Date(next).getDay();
  assert.ok(day >= 1 && day <= 5);
});

test("a daily time later today still fires today", () => {
  const noon = new Date(2026, 11, 4, 12, 0, 0).getTime();
  const evening = nextOccurrence({ kind: "cron", expression: "0 18 * * *" }, noon);
  const date = new Date(evening);
  assert.equal(date.getDate(), 4, "same day, not tomorrow");
  assert.equal(date.getHours(), 18);
  const afternoon = nextOccurrence({ kind: "cron", expression: "30 14 * * *" }, noon);
  assert.equal(new Date(afternoon).getHours(), 14);
  assert.equal(new Date(afternoon).getDate(), 4);
});

test("a weekday morning still fires on the same weekday", () => {
  // 2026-12-04 is a Friday; 06:00 is before 09:00.
  const friday = new Date(2026, 11, 4, 6, 0, 0).getTime();
  const next = nextOccurrence({ kind: "cron", expression: "0 9 * * 1-5" }, friday);
  assert.equal(new Date(next).getDay(), 5, "Friday");
  assert.equal(new Date(next).getDate(), 4);
});
