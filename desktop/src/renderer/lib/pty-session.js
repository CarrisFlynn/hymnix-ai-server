/**
 * Which PTY this pane should attach to.
 *
 * The pane is unmounted whenever the user leaves the terminal page or switches to
 * COMMAND; the session keeps running in the main process. The id is remembered in
 * storage so a fresh pane can ask for that same session instead of starting a new
 * process. Framework-free and storage-injected so the rules are testable.
 */

export const PTY_SESSION_KEY = "hymnix.pty.session.v1";
/** The same shape the main process accepts for a session id. */
export const PTY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** What a previous pane recorded, or null when it is missing or unreadable. */
export function readPtySession(storage) {
  try {
    const raw = storage.getItem(PTY_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const id = typeof parsed.id === "string" ? parsed.id : "";
    const profile = typeof parsed.profile === "string" ? parsed.profile : "";
    if (!PTY_ID_PATTERN.test(id)) return null;
    return { id, profile };
  } catch {
    // Storage that cannot be read is an empty memory, never a crash on mount.
    return null;
  }
}

/** Remember the live session so the next pane can attach to it. */
export function writePtySession(storage, session) {
  const id = session && typeof session.id === "string" ? session.id : "";
  if (!PTY_ID_PATTERN.test(id)) return false;
  const profile = session && typeof session.profile === "string" ? session.profile : "";
  try {
    storage.setItem(PTY_SESSION_KEY, JSON.stringify({ id, profile }));
    return true;
  } catch {
    return false;
  }
}

/** Forget the session (it stopped, exited, or is gone). */
export function clearPtySession(storage) {
  try {
    storage.removeItem(PTY_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * The live session a fresh pane may attach to: the recorded id must still be in
 * the main process's list. A stale id is not reused, because replaying it would
 * promise a process that no longer exists.
 */
export function reattachable(liveSessions, stored) {
  if (!stored || !PTY_ID_PATTERN.test(String(stored.id || ""))) return null;
  if (!Array.isArray(liveSessions)) return null;
  const row = liveSessions.find((item) => item && item.id === stored.id);
  if (!row) return null;
  return { id: String(row.id), profile: String(row.profile || stored.profile || "") };
}
