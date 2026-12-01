/**
 * The current time, as a line the model reads before it answers.
 *
 * A model has no clock: asked to write a changelog entry, a report header or a dated
 * filename, it guesses the date from its training window, and the guess is confidently
 * wrong. DSH samples the time before preparing each turn and puts it in front of the
 * model (`dsh-time-context`), which is cheaper than making the model call a tool to
 * ask — and a model that does not know it has tools guesses instead of asking.
 *
 * The line is a fact with a scope: it says when it was sampled and that it is the
 * "now" to use when a date matters. It carries the IANA zone as well as the offset,
 * because an offset alone cannot tell a reader whether daylight saving will move it.
 */

/** The zone this process thinks it runs in, or UTC when it cannot say. */
export function localTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

/** "+08:00" for a zone at that instant; "Z" when the zone is GMT/UTC. */
export function zoneOffset(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(date);
    const name = (parts.find((part) => part.type === "timeZoneName") || {}).value || "";
    const offset = name.replace(/^GMT/, "");
    // A bare "GMT" (no "+00:00" part) still means UTC; an empty string would read as
    // "no offset at all", which is not the same claim.
    return offset || (name === "GMT" ? "Z" : "");
  } catch { return ""; }
}

/** The exact text the model receives. Pure: same date and zone, same line. */
export function timeContextText(input = {}) {
  const now = input.now instanceof Date ? input.now : new Date(input.now === undefined ? Date.now() : input.now);
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return "";
  const timeZone = input.timeZone || localTimeZone();
  let stamp = "";
  try {
    // sv-SE formats as "YYYY-MM-DD HH:mm:ss", which is the ISO shape without the Z.
    stamp = new Intl.DateTimeFormat("sv-SE", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    }).format(now).replace(" ", "T");
  } catch { return ""; }
  const offset = zoneOffset(now, timeZone);
  return "Time sampled at the start of this turn: " + stamp + offset + " (" + timeZone + "). Treat it as now when a date matters.";
}
