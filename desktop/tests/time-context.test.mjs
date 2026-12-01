import { test } from "node:test";
import assert from "node:assert/strict";
import { localTimeZone, timeContextText, zoneOffset } from "../src/renderer/lib/time-context.js";

// A model has no clock. Without a time line it guesses the date from its training data,
// and that guess lands in changelogs, report headers and dated filenames. DSH samples
// the time before preparing each turn (dsh-time-context); this is the same fact with the
// zone attached, and it is pure so the wording can be tested.

test("the line states the local time, its offset and the zone", () => {
  const text = timeContextText({ now: new Date("2026-12-01T04:03:00Z"), timeZone: "Asia/Shanghai" });
  assert.equal(text, "Time sampled at the start of this turn: 2026-12-01T12:03:00+08:00 (Asia/Shanghai). Treat it as now when a date matters.");
});

test("the offset follows the zone, including daylight saving", () => {
  const winter = timeContextText({ now: new Date("2026-01-15T12:00:00Z"), timeZone: "America/New_York" });
  const summer = timeContextText({ now: new Date("2026-07-15T12:00:00Z"), timeZone: "America/New_York" });
  assert.ok(winter.includes("07:00:00-05:00"), winter);
  assert.ok(summer.includes("08:00:00-04:00"), summer);
  assert.equal(zoneOffset(new Date("2026-07-15T12:00:00Z"), "America/New_York"), "-04:00");
});

test("utc is named as utc, not as a missing offset", () => {
  const text = timeContextText({ now: new Date("2026-12-01T04:03:00Z"), timeZone: "UTC" });
  assert.match(text, /2026-12-01T04:03:00(\+00:00|Z) \(UTC\)/);
  assert.match(zoneOffset(new Date("2026-12-01T04:03:00Z"), "UTC"), /^(\+00:00|Z)$/);
});

test("midnight is 00, not 12", () => {
  const text = timeContextText({ now: new Date("2026-12-01T16:07:00Z"), timeZone: "Asia/Shanghai" });
  assert.ok(text.includes("2026-12-02T00:07:00+08:00"), text);
});

test("a date it cannot format is left out instead of printed wrong", () => {
  assert.equal(timeContextText({ now: "not a date", timeZone: "UTC" }), "");
  assert.equal(timeContextText({ now: new Date("2026-12-01T04:03:00Z"), timeZone: "Nowhere/Special" }), "");
});

test("the process zone is always something usable", () => {
  const zone = localTimeZone();
  assert.equal(typeof zone, "string");
  assert.ok(zone.length > 0);
  const text = timeContextText({ now: new Date("2026-12-01T04:03:00Z") });
  assert.match(text, /Time sampled at the start of this turn: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  assert.ok(text.includes("(" + zone + ")"), "the line names the zone it used");
});
