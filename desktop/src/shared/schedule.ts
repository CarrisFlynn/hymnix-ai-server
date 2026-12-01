/**
 * Automation rules and their next occurrence.
 *
 * Mirrors the DSH schedule model: a one-off instant, a fixed interval, a daily
 * wall-clock time, or a weekly time on chosen weekdays. Everything is computed
 * in the local zone and strictly after the reference instant, so a task that
 * just fired cannot fire twice in the same second.
 */
import type { ScheduleRule } from "./protocol";
import { nextRrule, parseRrule } from "./rrule.ts";

export const RULE_KINDS: string[] = ["at", "after", "every", "daily", "weekly", "cron", "rrule"];

const WEEKDAYS: number[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * A five-field cron expression, evaluated in the local zone.
 *
 * Fields: minute hour day-of-month month day-of-week. Each accepts a star, a number,
 * a range, a step over either, and comma-separated lists. Day-of-week accepts 0-7
 * with 0 and 7 both Sunday. This is the subset people actually type; anything else
 * is rejected rather than silently misread.
 */
export type CronField = { values: number[] };

function parseCronField(source: string, min: number, max: number): number[] | null {
  const out = new Set<number>();
  for (const part of source.split(",")) {
    const piece = part.trim();
    if (!piece) return null;
    const stepMatch = /^(.*)\/(\d+)$/.exec(piece);
    const step = stepMatch ? Number(stepMatch[2]) : 1;
    if (!step || step < 1) return null;
    const range = stepMatch ? stepMatch[1] : piece;
    let from = min;
    let to = max;
    if (range !== "*") {
      const bounds = /^(\d+)(?:-(\d+))?$/.exec(range);
      if (!bounds) return null;
      from = Number(bounds[1]);
      to = bounds[2] === undefined ? from : Number(bounds[2]);
    }
    if (from < min || to > max || from > to) return null;
    for (let value = from; value <= to; value += step) out.add(value);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

export function parseCron(expression: unknown): { minute: number[]; hour: number[]; day: number[]; month: number[]; weekday: number[] } | null {
  const parts = String(expression ?? "").trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minute = parseCronField(parts[0], 0, 59);
  const hour = parseCronField(parts[1], 0, 23);
  const day = parseCronField(parts[2], 1, 31);
  const month = parseCronField(parts[3], 1, 12);
  const weekday = parseCronField(parts[4], 0, 7);
  if (!minute || !hour || !day || !month || !weekday) return null;
  return { minute, hour, day, month, weekday: [...new Set(weekday.map((value) => value % 7))].sort((a, b) => a - b) };
}

/** "HH:MM" -> { hours, minutes }, or null. */
export function parseClock(value: unknown): { hours: number; minutes: number } | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? "").trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function formatClock(hours: number, minutes: number): string {
  return String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
}

/** Validate a rule and return it in canonical form. */
export function normalizeRule(rule: unknown, now: number = Date.now()): { rule: ScheduleRule } | { error: string } {
  if (!rule || typeof rule !== "object") return { error: "invalid_rule" };
  const source = rule as Record<string, unknown>;
  const kind = String(source.kind ?? "");
  if (!RULE_KINDS.includes(kind)) return { error: "invalid_rule" };
  if (kind === "at") {
    const at = Number(source.at);
    if (!Number.isFinite(at) || at <= 0) return { error: "invalid_rule" };
    return { rule: { kind: "at", at } };
  }
  if (kind === "after") {
    // A relative delay is a one-off instant: folded into "at" at creation so the
    // scheduler keeps a single code path and a restart cannot re-add the delay.
    const seconds = Math.round(Number(source.seconds));
    if (!Number.isFinite(seconds) || seconds < 60) return { error: "frequency_too_high" };
    return { rule: { kind: "at", at: now + seconds * 1000 } };
  }
  if (kind === "rrule") {
    const parsed = parseRrule(source.rrule);
    if (!parsed) return { error: "invalid_rule" };
    return { rule: { kind: "rrule", rrule: String(source.rrule).trim() } };
  }
  if (kind === "cron") {
    const expression = String(source.expression ?? "").trim().replace(/\s+/g, " ");
    if (!parseCron(expression)) return { error: "invalid_rule" };
    return { rule: { kind: "cron", expression } };
  }
  if (kind === "every") {
    const seconds = Math.round(Number(source.seconds));
    if (!Number.isFinite(seconds) || seconds < 60) return { error: "frequency_too_high" };
    return { rule: { kind: "every", seconds } };
  }
  const clock = parseClock(source.time);
  if (!clock) return { error: "invalid_rule" };
  if (kind === "daily") return { rule: { kind: "daily", time: formatClock(clock.hours, clock.minutes) } };
  const rawDays = Array.isArray(source.weekdays) ? source.weekdays : [];
  const weekdays = rawDays.map((day) => Number(day)).filter((day) => WEEKDAYS.includes(day));
  if (!weekdays.length) return { error: "invalid_rule" };
  return { rule: { kind: "weekly", time: formatClock(clock.hours, clock.minutes), weekdays: [...new Set(weekdays)].sort() } };
}

export function isValidRule(rule: unknown): boolean {
  return !("error" in normalizeRule(rule));
}

/**
 * The first instant strictly after `after` (epoch ms) that the rule fires.
 * Returns null for a one-off rule whose instant has already passed.
 */
export function nextOccurrence(rule: unknown, after: number = Date.now()): number | null {
  const normalized = normalizeRule(rule);
  if ("error" in normalized) return null;
  const value = normalized.rule;
  if (value.kind === "at") return value.at > after ? value.at : null;
  if (value.kind === "every") return after + value.seconds * 1000;
  if (value.kind === "rrule") {
    const parsed = parseRrule(value.rrule);
    return parsed ? nextRrule(parsed, after) : null;
  }
  if (value.kind === "cron") {
    const cron = parseCron(value.expression);
    if (!cron) return null;
    // Walk days, not minutes: 31 February used to cost a minute-by-minute scan of
    // the whole five-year window (~240 ms) before proving there is no match. Five
    // years is the horizon so a rare but valid expression such as 29 February fires.
    const limit = after + 5 * 365 * 24 * 60 * 60 * 1000;
    // Start at today 00:00, not tomorrow: "every day at 18:00" created at noon has
    // to fire this evening, and the candidate > after check below already skips the
    // hours that have passed.
    const day = new Date(after);
    day.setHours(0, 0, 0, 0);
    while (day.getTime() <= limit) {
      const month = day.getMonth() + 1;
      // Skip a whole month when neither its date nor its month can match, and skip a
      // whole day when either field rules it out.
      if (cron.month.includes(month) && cron.day.includes(day.getDate()) && cron.weekday.includes(day.getDay())) {
        for (const hour of cron.hour) {
          for (const minute of cron.minute) {
            const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0).getTime();
            if (candidate > after) return candidate;
          }
        }
      }
      day.setDate(day.getDate() + 1);
    }
    return null;
  }
  const clock = parseClock(value.time);
  if (!clock) return null;
  const base = new Date(after);
  if (value.kind === "daily") {
    const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), clock.hours, clock.minutes, 0, 0);
    if (candidate.getTime() > after) return candidate.getTime();
    candidate.setDate(candidate.getDate() + 1);
    return candidate.getTime();
  }
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, clock.hours, clock.minutes, 0, 0);
    if (candidate.getTime() <= after) continue;
    if (value.weekdays.includes(candidate.getDay())) return candidate.getTime();
  }
  return null;
}

/**
 * The next instant after a run that was due at `scheduled`.
 *
 * Rescheduling from "now" drifts: a 20 s tick turns a 60 s interval into 60-80 s,
 * and a daily 09:00 task that fired at 09:00:20 would move to tomorrow. Walking
 * forward from the planned instant keeps the cadence; when the app was closed for
 * longer than the walk allows, it jumps to the next slot after now.
 */
export function advanceOccurrence(rule: unknown, scheduled: number, now: number = Date.now()): number | null {
  let next = nextOccurrence(rule, scheduled);
  for (let step = 0; step < 2000 && next != null && next <= now; step += 1) {
    next = nextOccurrence(rule, next);
  }
  if (next == null || next <= now) next = nextOccurrence(rule, now);
  return next;
}

/** Human parts for the UI; the caller localizes them. */
export function describeRule(rule: unknown): { kind: string; parts: string[] } {
  const normalized = normalizeRule(rule);
  if ("error" in normalized) return { kind: "invalid", parts: [] };
  const value = normalized.rule;
  if (value.kind === "at") return { kind: "at", parts: [String(value.at)] };
  if (value.kind === "rrule") return { kind: "rrule", parts: [value.rrule.split("\n")[1] || value.rrule] };
  if (value.kind === "cron") return { kind: "cron", parts: [value.expression] };
  if (value.kind === "every") return { kind: "every", parts: [String(value.seconds)] };
  if (value.kind === "daily") return { kind: "daily", parts: [value.time] };
  return { kind: "weekly", parts: [value.time, value.weekdays.join(",")] };
}

/** Milliseconds until the next run, or null when nothing is scheduled. */
export function msUntilNext(rule: unknown, now: number = Date.now()): number | null {
  const next = nextOccurrence(rule, now);
  return next == null ? null : Math.max(0, next - now);
}
