/**
 * Output journal for a live PTY.
 *
 * The terminal pane is unmounted whenever the user leaves the page or switches to
 * COMMAND, but the process itself keeps running — that is what a terminal is for.
 * Without a journal the screen comes back empty and everything printed while the
 * pane was closed is lost, so the main process keeps the tail of each session and
 * replays it when a pane attaches again.
 *
 * The tail is cut at a line boundary: replaying from the middle of a line is what
 * makes a resumed screen look broken instead of continued.
 */

/** How much of one session's output is kept for replay. */
export const PTY_OUTPUT_LIMIT = 200_000;

/**
 * The newest `limit` characters, starting at a line boundary when there is one.
 * A single line longer than the whole budget has no boundary to start from, so it
 * is kept as-is rather than returned as an empty screen.
 */
export function tail(text: string, limit = PTY_OUTPUT_LIMIT): string {
  if (!text) return "";
  const budget = Math.max(0, Math.floor(limit));
  if (text.length <= budget) return text;
  const cut = text.slice(text.length - budget);
  const newline = cut.indexOf("\n");
  if (newline < 0 || newline >= cut.length - 1) return cut;
  return cut.slice(newline + 1);
}

/** Append what a session just printed, keeping only the newest output. */
export function appendOutput(buffer: string, chunk: string, limit = PTY_OUTPUT_LIMIT): string {
  if (!chunk) return buffer;
  const next = (buffer || "") + chunk;
  if (next.length <= limit) return next;
  return tail(next, limit);
}

/** What a reattaching pane prints: the recorded tail, and nothing invented. */
export function replayOf(buffer: string, maxChars = PTY_OUTPUT_LIMIT): string {
  if (!buffer) return "";
  return tail(buffer, maxChars);
}
