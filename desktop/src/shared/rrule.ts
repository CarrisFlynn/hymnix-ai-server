/**
 * A deliberately small RRULE engine.
 *
 * DSH accepts the fourth recurrence family as a DTSTART plus an RRULE. Reimplementing
 * RFC 5545 whole would be a library, so this covers what a schedule actually needs and
 * refuses the rest instead of guessing: DAILY, WEEKLY, MONTHLY and YEARLY, with
 * INTERVAL, COUNT, UNTIL, BYDAY (including ordinals such as -1MO), BYMONTHDAY,
 * BYMONTH, BYHOUR and BYMINUTE. Anything outside that set is rejected by parseRrule.
 *
 * Instants are local wall-clock: the schedule runs on the machine that owns the task.
 */

export type Rrule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count?: number;
  until?: number;
  byDay?: Array<{ ordinal: number | null; weekday: number }>;
  byMonthDay?: number[];
  byMonth?: number[];
  byHour?: number[];
  byMinute?: number[];
  dtstart: number;
};

const WEEKDAYS: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const MAX_HORIZON_MS = 5 * 365 * 24 * 60 * 60 * 1000;
const DAY_MS = 86400000;
const ALLOWED_PARTS = new Set(["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYHOUR", "BYMINUTE", "WKST"]);

function parseDtstart(value: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  // Reject a date that does not exist instead of letting Date roll it over: a
  // DTSTART of 30 February would otherwise silently become 2 March.
  const probe = new Date(year, month - 1, day, hour, minute, second, 0);
  if (Number.isNaN(probe.getTime())) return null;
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day
    || probe.getHours() !== hour || probe.getMinutes() !== minute || probe.getSeconds() !== second) return null;
  if (match[7]) return Date.UTC(year, month - 1, day, hour, minute, second);
  return probe.getTime();
}

function numberList(source: string, min: number, max: number, allowNegative: boolean): number[] | null {
  const out: number[] = [];
  for (const part of source.split(",")) {
    const value = Number(part);
    if (!Number.isInteger(value)) return null;
    const ok = allowNegative ? (value !== 0 && value >= -max && value <= max) : (value >= min && value <= max);
    if (!ok) return null;
    out.push(value);
  }
  return out;
}

/** Parse "DTSTART:...\nRRULE:FREQ=..." (DTSTART may carry a TZID parameter). */
export function parseRrule(text: unknown): Rrule | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let dtstart: number | null = null;
  let ruleLine = "";
  for (const line of lines) {
    if (/^DTSTART/i.test(line)) {
      dtstart = parseDtstart(line.slice(line.indexOf(":") + 1));
      if (dtstart == null) return null;
    } else if (/^RRULE/i.test(line)) {
      ruleLine = line.slice(line.indexOf(":") + 1).toUpperCase();
    }
  }
  if (!ruleLine || dtstart == null) return null;
  const parts = new Map<string, string>();
  for (const piece of ruleLine.split(";")) {
    const key = piece.slice(0, piece.indexOf("="));
    const value = piece.slice(piece.indexOf("=") + 1);
    if (!key || !value || piece.indexOf("=") < 0) return null;
    // Unknown parts are refused rather than ignored: BYSETPOS or BYWEEKNO would
    // change which days fire, and silently dropping them would fire on the wrong days.
    if (!ALLOWED_PARTS.has(key)) return null;
    parts.set(key, value);
  }
  const wkst = parts.get("WKST");
  if (wkst !== undefined && wkst !== "MO") return null;
  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return null;
  const interval = Number(parts.get("INTERVAL") ?? 1);
  if (!Number.isInteger(interval) || interval < 1) return null;
  const countRaw = parts.get("COUNT");
  const count = countRaw === undefined ? undefined : Number(countRaw);
  if (count !== undefined && (!Number.isInteger(count) || count < 1)) return null;
  const untilRaw = parts.get("UNTIL");
  let until: number | undefined;
  if (untilRaw !== undefined) {
    const parsed = parseDtstart(untilRaw.length === 8 ? untilRaw + "T235959" : untilRaw);
    if (parsed == null) return null;
    until = parsed;
  }
  if (parts.has("COUNT") && parts.has("UNTIL")) return null;
  let byDay: Rrule["byDay"];
  const byDayRaw = parts.get("BYDAY");
  if (byDayRaw) {
    byDay = [];
    for (const token of byDayRaw.split(",")) {
      const match = /^([+-]?\d{1,2})?([A-Z]{2})$/.exec(token);
      if (!match) return null;
      const weekday = WEEKDAYS[match[2]];
      if (weekday === undefined) return null;
      const ordinal = match[1] ? Number(match[1]) : null;
      if (ordinal !== null && (ordinal === 0 || Math.abs(ordinal) > 5)) return null;
      byDay.push({ ordinal, weekday });
    }
  }
  const byMonthDay = parts.has("BYMONTHDAY") ? numberList(parts.get("BYMONTHDAY")!, 1, 31, true) : undefined;
  if (parts.has("BYMONTHDAY") && !byMonthDay) return null;
  const byMonth = parts.has("BYMONTH") ? numberList(parts.get("BYMONTH")!, 1, 12, false) : undefined;
  if (parts.has("BYMONTH") && !byMonth) return null;
  const byHour = parts.has("BYHOUR") ? numberList(parts.get("BYHOUR")!, 0, 23, false) : undefined;
  if (parts.has("BYHOUR") && !byHour) return null;
  const byMinute = parts.has("BYMINUTE") ? numberList(parts.get("BYMINUTE")!, 0, 59, false) : undefined;
  if (parts.has("BYMINUTE") && !byMinute) return null;
  return {
    freq, interval, count, until, dtstart,
    byDay: byDay ?? undefined,
    byMonthDay: byMonthDay ?? undefined,
    byMonth: byMonth ?? undefined,
    byHour: byHour ?? undefined,
    byMinute: byMinute ?? undefined,
  };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function nthWeekdayOfMonth(year: number, month: number, weekday: number, ordinal: number): number {
  if (ordinal > 0) {
    const first = new Date(year, month, 1);
    return 1 + ((weekday - first.getDay() + 7) % 7) + (ordinal - 1) * 7;
  }
  const last = lastDayOfMonth(year, month);
  const weekdayOfLast = new Date(year, month, last).getDay();
  return last - ((weekdayOfLast - weekday + 7) % 7) + (ordinal + 1) * 7;
}

function dayMatches(rule: Rrule, date: Date): boolean {
  if (rule.byMonth && !rule.byMonth.includes(date.getMonth() + 1)) return false;
  const day = date.getDate();
  const last = lastDayOfMonth(date.getFullYear(), date.getMonth());
  if (rule.byMonthDay && !rule.byMonthDay.some((value) => (value > 0 ? value === day : day === last + value + 1))) return false;
  if (rule.byDay && rule.byDay.length) {
    const hit = rule.byDay.some((entry) => entry.weekday === date.getDay()
      && (entry.ordinal === null || nthWeekdayOfMonth(date.getFullYear(), date.getMonth(), entry.weekday, entry.ordinal) === day));
    if (!hit) return false;
  }
  return true;
}

function timesFor(rule: Rrule): Array<{ hour: number; minute: number }> {
  const start = new Date(rule.dtstart);
  const hours = rule.byHour ?? [start.getHours()];
  const minutes = rule.byMinute ?? [start.getMinutes()];
  const out: Array<{ hour: number; minute: number }> = [];
  for (const hour of hours) for (const minute of minutes) out.push({ hour, minute });
  return out.sort((a, b) => a.hour - b.hour || a.minute - b.minute);
}

/** The first occurrence strictly after `after`, or null when the rule is spent. */
function occurrenceCount(rule: Rrule, until: number, limit = 10000): number {
  // Walk the series from DTSTART up to (and including) `until` so COUNT can be
  // enforced: RFC 5545 counts occurrences of the whole series, not from "now".
  let count = 0;
  let cursor = rule.dtstart - 1;
  for (let step = 0; step < limit; step += 1) {
    const next = nextRruleUncapped(rule, cursor);
    if (next == null || next > until) return count;
    count += 1;
    cursor = next;
  }
  return count;
}

export function nextRrule(rule: Rrule, after: number = Date.now()): number | null {
  if (rule.count === 0) return null;
  if (rule.count != null) {
    const used = occurrenceCount(rule, after);
    if (used >= rule.count) return null;
  }
  return nextRruleUncapped(rule, after);
}

function nextRruleUncapped(rule: Rrule, after: number = Date.now()): number | null {
  if (rule.until != null && after >= rule.until) return null;
  const times = timesFor(rule);
  const start = new Date(rule.dtstart);
  const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const limit = Math.min(after + MAX_HORIZON_MS, rule.until ?? Number.MAX_SAFE_INTEGER);
  let cursor = new Date(after + 1000);
  cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
  for (let guard = 0; guard < 2000; guard += 1) {
    const day = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    if (day.getTime() > limit) return null;
    const elapsedDays = Math.round((day.getTime() - startDay) / DAY_MS);
    let periodOk: boolean;
    if (rule.freq === "DAILY") {
      periodOk = elapsedDays % rule.interval === 0;
    } else if (rule.freq === "WEEKLY") {
      periodOk = Math.floor(elapsedDays / 7) % rule.interval === 0;
    } else if (rule.freq === "MONTHLY") {
      const months = (day.getFullYear() - start.getFullYear()) * 12 + (day.getMonth() - start.getMonth());
      periodOk = months % rule.interval === 0;
    } else {
      periodOk = (day.getFullYear() - start.getFullYear()) % rule.interval === 0;
    }
    if (periodOk && dayMatches(rule, day)) {
      for (const time of times) {
        const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.hour, time.minute, 0, 0).getTime();
        if (candidate <= after || candidate < rule.dtstart) continue;
        if (rule.until != null && candidate > rule.until) return null;
        return candidate;
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return null;
}

/** "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", for display. */
export function describeRrule(rule: Rrule): string {
  const names = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const bits = ["FREQ=" + rule.freq];
  if (rule.interval > 1) bits.push("INTERVAL=" + rule.interval);
  if (rule.byDay && rule.byDay.length) bits.push("BYDAY=" + rule.byDay.map((entry) => String(entry.ordinal ?? "") + names[entry.weekday]).join(","));
  if (rule.byMonthDay && rule.byMonthDay.length) bits.push("BYMONTHDAY=" + rule.byMonthDay.join(","));
  if (rule.byMonth && rule.byMonth.length) bits.push("BYMONTH=" + rule.byMonth.join(","));
  if (rule.byHour && rule.byHour.length) bits.push("BYHOUR=" + rule.byHour.join(","));
  if (rule.byMinute && rule.byMinute.length) bits.push("BYMINUTE=" + rule.byMinute.join(","));
  if (rule.count != null) bits.push("COUNT=" + rule.count);
  if (rule.until != null) bits.push("UNTIL=" + new Date(rule.until).toISOString().slice(0, 15).replace(/[-:T]/g, ""));
  return bits.join(";");
}
