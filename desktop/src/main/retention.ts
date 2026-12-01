/**
 * Bounded answers that say exactly what was left out.
 *
 * Every listing tool has to stop somewhere, and the failure mode that matters is
 * silent: a folder with 1,200 entries answered with 1,000 looks complete, so the
 * model concludes the other 200 do not exist and reports a file as missing. DSH
 * builds this into every capped tool (dsh-output-retention: ItemRetainer keeps a
 * head window and can report an exact omitted count, and formatRetentionNotice adds
 * a consistent omission clause) instead of leaving each tool to invent its own.
 *
 * The notice is one sentence appended to the answer, and it always carries the
 * recovery step: how many were left out and what the caller can do about it.
 */

export type Retention = {
  /** Items inside the window. */
  kept: number;
  /** Items outside it. Exact when the caller drained the source, otherwise the count it managed to see. */
  omitted: number;
  /** False when the source was not read to its end, so `omitted` is a lower bound. */
  exact: boolean;
};

/** Keep the head of a list and report what did not fit. */
export function retainItems<T>(items: T[], maxItems: number): { kept: T[]; retention: Retention } {
  const limit = Math.max(0, Math.floor(Number(maxItems) || 0));
  const kept = items.slice(0, limit);
  return { kept, retention: { kept: kept.length, omitted: Math.max(0, items.length - kept.length), exact: true } };
}

/**
 * One sentence for an answer that had to be cut, or "" when nothing was left out.
 *
 * `what` names the items ("entries", "files"), `hint` says how to see the rest. A
 * bound that is not exact says "at least", because an undercount presented as a
 * precise number is the same lie as no number at all.
 */
export function retentionNotice(input: { what: string; retention: Retention; hint: string }): string {
  const { retention } = input;
  if (retention.omitted <= 0) return "";
  const total = retention.kept + retention.omitted;
  const head = retention.exact
    ? "Showing " + retention.kept + " of " + total + " " + input.what + "; " + retention.omitted + " more were left out."
    : "Showing the first " + retention.kept + " " + input.what + "; at least " + retention.omitted + " more were left out.";
  return head + " " + input.hint;
}
