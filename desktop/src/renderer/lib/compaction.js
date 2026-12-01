/**
 * Context compaction: long conversations are folded, not cut off.
 *
 * A local model has a fixed window; once a conversation passes it the oldest turns
 * are silently dropped by the server and the assistant starts contradicting work it
 * can no longer see. DSH solves this by summarising older turns. Hymnix cannot ask
 * a model to summarise while it is already the model being crowded out, so the fold
 * is deterministic: the user's actual requests stay verbatim, the assistant's prose
 * and tool chatter collapse to a count, and the newest turns are untouched.
 *
 * Folding is idempotent: a conversation that is already small is returned as-is, so
 * an effect may call this on every message change without looping.
 */
import { estimateTokens } from "./pure.js";

/** Tokens that may stay before the oldest turns are folded. Conservative until a
 *  model's real window is known: every provider here is safe under it. */
export const CONTEXT_BUDGET_TOKENS = 8000;
/** Turns kept verbatim: enough to continue the thread without re-reading the summary. */
export const CONTEXT_KEEP_RECENT = 6;
/** One request is quoted up to this many characters in the summary card. */
const INTENT_CHARS = 160;
/** The card itself never becomes the next problem. */
const CARD_CHARS = 2200;

export function conversationTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    total += estimateTokens(String(message.content || ""));
  }
  return total;
}

/** True when this conversation is large enough that folding would help. */
export function shouldCompact(messages, options = {}) {
  const keep = Math.max(1, Math.floor(Number(options.keepRecent) || CONTEXT_KEEP_RECENT));
  const budget = Math.max(1, Math.floor(Number(options.budget) || CONTEXT_BUDGET_TOKENS));
  if (!Array.isArray(messages)) return false;
  if (messages.length <= keep + 1) return false;
  return conversationTokens(messages) > budget;
}

function oneLine(text, limit) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length > limit ? flat.slice(0, limit - 1) + "…" : flat;
}

/** The English card, used by tests and by any caller that does not localise it. */
function defaultFormat(info) {
  const lines = [info.heading];
  if (info.previous) lines.push("", info.previous);
  if (info.requests.length) {
    lines.push("", info.requestsLabel);
    for (const [index, request] of info.requests.entries()) lines.push(index + 1 + ". " + request);
  }
  lines.push("", info.dropped);
  return lines.join("\n").slice(0, CARD_CHARS);
}

/**
 * Fold everything before the newest turns into one summary message.
 * Returns the original array (and folded: 0) when there is nothing worth folding.
 */
export function compactConversation(messages, options = {}) {
  const keep = Math.max(1, Math.floor(Number(options.keepRecent) || CONTEXT_KEEP_RECENT));
  const now = Number(options.now) || Date.now();
  if (!Array.isArray(messages)) return { messages: [], folded: 0, tokensBefore: 0, tokensAfter: 0 };
  if (!shouldCompact(messages, { keepRecent: keep, budget: options.budget })) {
    return { messages, folded: 0, tokensBefore: conversationTokens(messages), tokensAfter: conversationTokens(messages) };
  }
  const cut = messages.length - keep;
  if (cut < 1) return { messages, folded: 0, tokensBefore: conversationTokens(messages), tokensAfter: conversationTokens(messages) };

  const older = messages.slice(0, cut);
  const recent = messages.slice(cut);
  const previous = older.find((message) => message && message.folded);
  const requests = [];
  let assistants = 0;
  for (const message of older) {
    if (!message || message.folded) continue;
    if (message.role === "user") {
      const request = oneLine(message.content, INTENT_CHARS);
      if (request) requests.push(request);
    } else {
      assistants += 1;
    }
  }
  // A very long conversation keeps its first and last asks, so the shape of the
  // work survives even when 60 requests were made.
  const MAX_REQUESTS = 10;
  const kept = requests.length > MAX_REQUESTS
    ? requests.slice(0, 4).concat(["(" + (requests.length - 7) + " more requests were folded)"], requests.slice(-3))
    : requests;

  const format = typeof options.format === "function" ? options.format : defaultFormat;
  const content = format({
    requests: kept,
    assistants,
    keptRecent: recent.length,
    previous: previous && previous.content ? oneLine(previous.content, 900) : "",
    heading: options.heading || "Earlier context (folded to stay inside the model window)",
    requestsLabel: options.requestsLabel || "What you asked for:",
    dropped: options.dropped || assistants + " earlier assistant replies were dropped; the newest " + recent.length + " messages are unchanged.",
  }).slice(0, CARD_CHARS);

  // The previous card is one of the messages being folded again; it is a note, not
  // a turn, so it is not counted as one.
  const previousCount = previous && previous.foldedCount ? Number(previous.foldedCount) || 0 : 0;
  const foldedTotal = older.length - (previous ? 1 : 0) + previousCount;
  // The card must carry the cost of what it replaced, otherwise the session usage
  // drops every time a conversation is folded and the total stops being monotonic.
  const foldedUsage = { prompts: 0, replies: 0 };
  for (const message of older) {
    if (!message || typeof message !== "object") continue;
    const tokens = message.folded && message.foldedUsage
      ? { prompts: Number(message.foldedUsage.prompts) || 0, replies: Number(message.foldedUsage.replies) || 0 }
      : (message.role === "user"
        ? { prompts: estimateTokens(String(message.content || "")), replies: 0 }
        : { prompts: 0, replies: estimateTokens(String(message.content || "")) });
    foldedUsage.prompts += tokens.prompts;
    foldedUsage.replies += tokens.replies;
  }
  const card = { role: "assistant", content, at: new Date(now).toISOString(), folded: true, foldedCount: foldedTotal, foldedUsage };
  const next = [card].concat(recent);
  return { messages: next, folded: foldedTotal, tokensBefore: conversationTokens(messages), tokensAfter: conversationTokens(next) };
}

/**
 * Fold now, whatever the size: this is /compact, not the automatic trigger.
 *
 * The automatic path folds only when the conversation is already over budget, so a
 * user who wants to free room before a long task has no way to ask for it. Passing
 * the smallest budget the fold accepts makes the same deterministic fold happen on
 * demand; a conversation with nothing to fold comes back unchanged with `folded: 0`.
 */
export function forceCompact(messages, options = {}) {
  return compactConversation(messages, { ...options, budget: 1 });
}

/**
 * The exact list the model receives. A folded card is a normal assistant turn on
 * the wire, which is what lets the summary stand in for the turns it replaced.
 */
export function buildWire(messages, systemPrompt = "") {
  const rows = [];
  const system = String(systemPrompt || "").trim();
  if (system) rows.push({ role: "system", content: system });
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || typeof message !== "object") continue;
    const content = String(message.content || "");
    if (!content.trim()) continue;
    rows.push({ role: message.role === "user" ? "user" : "assistant", content });
  }
  return rows;
}
