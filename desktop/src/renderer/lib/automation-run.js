/**
 * What a fired scheduled task should record.
 *
 * The main process knows when a task was delivered to a window; only the renderer
 * knows whether a model existed and whether the prompt could be handed over. The
 * decision lives here so the wait and the outcome are testable without an app.
 *
 * "sent" means the prompt was handed to a model — not that the answer was good. A
 * history that claimed more than the app saw would be lying in the user's own record.
 */

/** How long a fire waits for a model before it is recorded as blocked. */
export const AUTOMATION_WAIT_MS = 60_000;

/**
 * One decision for the fire loop: what to report now, or null to keep waiting.
 * - an error is always reported, whether or not a model was present;
 * - a model means the prompt can be handed over;
 * - the wait expiring with no model leaves the prompt in the composer.
 */
export function automationRunDecision(input) {
  const source = input || {};
  const raw = source.error;
  const error = raw instanceof Error ? String(raw.message || "").trim() : raw ? String(raw).trim() : "";
  if (error) return { report: "failed", detail: error.slice(0, 160) };
  if (source.hasModel) return { report: "sent", detail: String(source.model || "").slice(0, 80) };
  const waited = Number(source.waitedMs) || 0;
  const waitMs = Number(source.waitMs) || AUTOMATION_WAIT_MS;
  if (waited >= waitMs) return { report: "blocked", detail: "" };
  return null;
}

/** The label a recorded run shows (the caller translates it). */
export function automationRunLabel(status) {
  const value = String(status || "");
  if (value === "sent") return "Sent";
  if (value === "blocked") return "No model";
  if (value === "failed") return "Failed";
  return "";
}

/** The newest rows, newest first, for the compact history line. */
export function recentRuns(runs, limit = 3) {
  if (!Array.isArray(runs)) return [];
  const keep = Math.max(0, Math.floor(Number(limit) || 0));
  if (!keep) return [];
  return runs.slice(-keep).reverse();
}
