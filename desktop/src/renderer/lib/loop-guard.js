/**
 * Advisory loop hygiene: notice when a model calls the same tool with the same
 * arguments over and over.
 *
 * Independent of DSH's shipped guard, the failure this exists for is common to every
 * agent: a command fails, the model runs the identical command again, reads the same
 * failure and runs it a third time. Nothing about the third attempt can differ from
 * the second, so the useful move is a nudge after the repeated call — never a block,
 * because repeating a call can be legitimate (polling a job, waiting on a file).
 *
 * The reminder is advisory and ephemeral: the caller drops it into the request it is
 * about to send and never persists it, so a resumed session has no half-messages and
 * the transcript stays exactly what the user saw.
 */

/** Repeat counts that earn a reminder, following DSH's shipped defaults. */
export const REPEAT_THRESHOLDS = [3, 5, 8];
/** Tools whose identical repeats are expected, so a nudge would be noise. */
export const REPEAT_EXCLUDE = ["todo_write"];
/** One call's arguments are shown to the model only up to this many characters. */
export const ARGUMENTS_PREVIEW_CHARS = 500;

/**
 * The same call whatever the property order was.
 *
 * A model that re-emits {"path":"a.ts","start":2} as {"start":2,"path":"a.ts"}
 * has repeated itself even though the bytes differ. Anything that is not JSON falls
 * back to the trimmed text so a broken argument blob still gets compared honestly.
 */
export function canonicalArguments(raw) {
  const text = typeof raw === "string" ? raw.trim() : raw === undefined || raw === null ? "" : JSON.stringify(raw);
  if (!text) return "{}";
  let parsed;
  try { parsed = JSON.parse(text); } catch { return text; }
  const stable = (value) => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(stable);
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stable(value[key]);
    return out;
  };
  try { return JSON.stringify(stable(parsed)); } catch { return text; }
}

/** What the model is told after an identical call repeats. */
export function repeatReminder(input = {}) {
  const tool = String(input.tool || "tool");
  const repeats = Math.max(2, Math.floor(Number(input.repeats) || 0));
  const limit = Math.max(0, Math.floor(Number(input.previewChars) || ARGUMENTS_PREVIEW_CHARS));
  const raw = typeof input.arguments === "string" ? input.arguments.trim() : "";
  const preview = limit > 0 && raw && raw !== "{}" ? (raw.length > limit ? raw.slice(0, limit) + "…" : raw) : "";
  return "The same " + tool + " call has now run " + repeats + " times in a row with identical arguments. "
    + "Read the result you already have instead of sending it again: if it answered the question, use it and move on; "
    + "if it failed, change the arguments or the approach — repeating the call cannot change the answer."
    + (preview ? " Arguments: " + preview : "");
}

/**
 * Tracks one conversation turn's repeated calls.
 *
 * A different call breaks the streak; excluded tools are invisible (they neither
 * count nor break it, so a model that keeps updating its todo list while looping on
 * one command is still caught). Each threshold fires once per streak.
 */
export class RepeatGuard {
  constructor(options = {}) {
    const thresholds = Array.isArray(options.thresholds) && options.thresholds.length ? options.thresholds : REPEAT_THRESHOLDS;
    this.thresholds = thresholds.map((value) => Math.max(2, Math.floor(Number(value) || 0))).sort((left, right) => left - right);
    this.exclude = new Set((options.exclude || REPEAT_EXCLUDE).map((name) => String(name)));
    this.previewChars = options.previewChars === undefined ? ARGUMENTS_PREVIEW_CHARS : Number(options.previewChars);
    this.lastKey = "";
    this.repeats = 0;
    this.nextThreshold = 0;
  }

  /** Record one tool call and say whether it has become a loop. */
  observe(tool, rawArguments) {
    const name = String(tool || "");
    if (!name || this.exclude.has(name)) return { repeats: 0, reminder: null };
    const key = name + "\u0000" + canonicalArguments(rawArguments);
    if (key === this.lastKey) this.repeats += 1;
    else { this.lastKey = key; this.repeats = 1; this.nextThreshold = 0; }
    const threshold = this.thresholds[this.nextThreshold];
    if (threshold === undefined || this.repeats < threshold) return { repeats: this.repeats, reminder: null };
    this.nextThreshold += 1;
    return {
      repeats: this.repeats,
      reminder: repeatReminder({ tool: name, repeats: this.repeats, arguments: typeof rawArguments === "string" ? rawArguments : JSON.stringify(rawArguments || {}), previewChars: this.previewChars }),
    };
  }

  /** A new user message starts a fresh turn; nothing is remembered across turns. */
  reset() {
    this.lastKey = "";
    this.repeats = 0;
    this.nextThreshold = 0;
  }
}
