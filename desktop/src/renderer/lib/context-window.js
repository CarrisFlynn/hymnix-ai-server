/**
 * What a conversation may grow to before it is folded.
 *
 * A model's window has to cover the system prompt, this conversation and the reply.
 * Folding at about 60% leaves room for all three; the floor stops tiny test models
 * from folding every turn, and the ceiling stops a 1M-token window from meaning
 * "never fold" (the app's own list rendering is the other limit).
 */
export const CONTEXT_BUDGET_TOKENS = 8000;
export const CONTEXT_BUDGET_MIN = 4000;
export const CONTEXT_BUDGET_MAX = 60000;
/** Share of the window a conversation may use before it is folded. */
export const CONTEXT_BUDGET_SHARE = 0.6;

/** The fold budget for a model window, or the default when the window is unknown. */
export function contextBudgetFor(contextLength, options = {}) {
  const min = Number(options.min) || CONTEXT_BUDGET_MIN;
  const max = Number(options.max) || CONTEXT_BUDGET_MAX;
  const share = Number(options.share) || CONTEXT_BUDGET_SHARE;
  const length = Number(contextLength);
  if (!Number.isFinite(length) || length <= 0) return CONTEXT_BUDGET_TOKENS;
  const budget = Math.round(length * share);
  return Math.max(min, Math.min(max, budget));
}
