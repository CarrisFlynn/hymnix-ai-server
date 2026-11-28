/**
 * Coming back to a conversation the app did not get to finish.
 *
 * A crash or a forced quit leaves two traces: the app forgot which conversation was
 * open, and the last reply may be an empty bubble that was being streamed. Opening
 * the wrong conversation loses the thread the user was in, and showing an empty
 * reply as if it were complete makes a cut-off answer look like a real one.
 *
 * Both rules are pure so they can be tested without a window.
 */

export const LAST_SESSION_KEY = "hymnix.session.last.v1";

/** Remember which conversation is open, so the next launch opens it too. */
export function rememberSession(storage, id) {
  const value = typeof id === "string" ? id.trim() : "";
  try {
    if (!value) { storage.removeItem(LAST_SESSION_KEY); return false; }
    storage.setItem(LAST_SESSION_KEY, value);
    return true;
  } catch {
    return false;
  }
}

/** The conversation that was open last, or null when nothing usable is stored. */
export function lastSessionId(storage, sessions) {
  let stored = "";
  try { stored = String(storage.getItem(LAST_SESSION_KEY) || ""); } catch { stored = ""; }
  if (!stored) return null;
  const rows = Array.isArray(sessions) ? sessions : [];
  return rows.some((row) => row && row.id === stored) ? stored : null;
}

/**
 * Mark a reply that was cut off by the app going away. Only a trailing assistant
 * message with nothing in it qualifies: anything with text is worth keeping as it is,
 * and a message that already carries an error or a stop is already honest.
 */
export function recoverInterrupted(messages) {
  const rows = Array.isArray(messages) ? messages : [];
  const last = rows[rows.length - 1];
  if (!last || last.role !== "assistant") return { messages: rows, recovered: false };
  if (String(last.content || "").trim() || last.error || last.stopped) return { messages: rows, recovered: false };
  const next = rows.slice(0, -1).concat([{ ...last, stopped: true }]);
  return { messages: next, recovered: true };
}
