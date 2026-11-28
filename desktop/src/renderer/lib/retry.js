/**
 * Whether a failed model call is worth trying again.
 *
 * A fan-out of three agents against a shared endpoint can be rate limited by the
 * provider; failing all three on the first 429 wastes the work that already
 * succeeded elsewhere. The opposite mistake is worse: retrying a 400 or a denied
 * request just repeats a request the server already rejected on purpose.
 *
 * The decision is pure and deterministic (exponential delay, no jitter) so the
 * retry path can be tested without waiting on a network.
 */

export const RETRY_MAX = 2;
export const RETRY_BASE_MS = 400;
export const RETRY_CAP_MS = 4000;

/** Statuses and messages that mean "the same request may work later". */
const RETRYABLE_STATUS = /(?:HTTP|status|code)[\s"':=_-]*(429|5\d\d)\b/i;
const RETRYABLE_TEXT = /(timeout|timed out|econnreset|econnrefused|econnaborted|fetch failed|socket hang up|network|temporar|rate limit|too many requests|overloaded)/i;
/** A rejected request is a decision, not a hiccup. */
const FINAL_STATUS = /(?:HTTP|status|code)[\s"':=_-]*(400|401|403|404|413|422)\b/i;

/** The server's own wait, in milliseconds, when the error carries one. */
export function retryAfterFromError(error) {
  const text = error instanceof Error ? error.message : String(error || "");
  const match = /"retryAfter"\s*:\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (!match) return 0;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(30_000, Math.round(seconds * 1000));
}

/** One retry decision: retry now after delayMs, or give up. */
export function retryPlan(input = {}) {
  const error = input.error instanceof Error ? input.error.message : String(input.error || "");
  const attempt = Math.max(0, Math.floor(Number(input.attempt) || 0));
  const rawRetries = input.maxRetries;
  // NaN is not "unset": a missing value must fall back, a zero must stay zero.
  const maxRetries = rawRetries === undefined || rawRetries === null || rawRetries === "" ? RETRY_MAX : Math.max(0, Math.floor(Number(rawRetries) || 0));
  const baseDelay = Math.max(1, Math.floor(Number(input.baseDelayMs) || RETRY_BASE_MS));
  const cap = Math.max(baseDelay, Math.floor(Number(input.capMs) || RETRY_CAP_MS));
  const suggested = retryAfterFromError(error) || Math.max(0, Number(input.retryAfterMs) || 0);
  if (attempt >= maxRetries) return { retry: false, delayMs: 0, reason: "attempts_exhausted" };
  if (!error.trim() && !suggested) return { retry: false, delayMs: 0, reason: "no_error" };
  if (FINAL_STATUS.test(error)) return { retry: false, delayMs: 0, reason: "rejected" };
  // "Wait this long" from the server is itself the signal that it is worth retrying.
  if (!suggested && !RETRYABLE_STATUS.test(error) && !RETRYABLE_TEXT.test(error)) {
    return { retry: false, delayMs: 0, reason: "not_transient" };
  }
  const delayMs = suggested > 0 ? Math.min(suggested, cap * 4) : Math.min(cap, baseDelay * Math.pow(2, attempt));
  return { retry: true, delayMs, reason: suggested > 0 ? "server_retry_after" : "transient" };
}

/**
 * A streaming turn may only be retried while nothing has been shown: replaying a
 * stream that already painted half an answer would duplicate it on screen.
 */
export function shouldRetryStream(input = {}) {
  if (input.produced) return { retry: false, delayMs: 0, reason: "already_streaming" };
  return retryPlan(input);
}

/** Sleep helper, kept here so callers share the same shape. */
export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.floor(Number(ms) || 0))));
}
