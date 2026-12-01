/**
 * One shape for a failed tool call, whatever the caller sent.
 *
 * Gateway failures arrive as { code, message }. Local tools used to arrive as a bare
 * code string, which this loop read as {message} — undefined — and reported "Tool
 * failed" no matter what actually happened. Both shapes are accepted here, and the
 * code and the recovery hint travel to the model so it can tell a missing file from
 * a non-unique edit.
 */
export function toolFailurePayload(error, fallback = "Tool failed") {
  if (typeof error === "string" && error.trim()) return { ok: false, error: error.trim() };
  if (!error || typeof error !== "object") return { ok: false, error: fallback };
  const code = typeof error.code === "string" ? error.code.trim() : "";
  const message = typeof error.message === "string" && error.message.trim() ? error.message.trim() : code || fallback;
  const hint = typeof error.hint === "string" ? error.hint.trim() : "";
  return { ok: false, error: message, ...(code ? { code } : {}), ...(hint ? { hint } : {}) };
}
