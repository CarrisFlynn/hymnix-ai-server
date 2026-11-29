/**
 * How much a conversation has cost so far, in estimated tokens.
 *
 * The app never sees real token counts from every provider (some stream none, some
 * count differently), so this is the same estimate the Context tab already shows,
 * split into what was asked and what was answered. It is deliberately labelled with
 * "~" wherever it is displayed: a number that looks exact but is not would be worse
 * than no number.
 */
import { estimateTokens } from "./pure.js";

/** Estimated tokens for one conversation, split by who wrote what. */
export function sessionUsage(messages) {
  let prompts = 0;
  let replies = 0;
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || typeof message !== "object") continue;
    // A folded card stands in for turns that already cost tokens; they are added
    // back from the card so the total never falls when a conversation is folded.
    if (message.folded && message.foldedUsage) {
      prompts += Number(message.foldedUsage.prompts) || 0;
      replies += Number(message.foldedUsage.replies) || 0;
      continue;
    }
    const tokens = estimateTokens(String(message.content || ""));
    if (message.role === "user") prompts += tokens;
    else replies += tokens;
  }
  return { prompts, replies, tokens: prompts + replies };
}

/** The same sum across every conversation that still exists. */
export function usageTotals(sessions) {
  const total = { count: 0, prompts: 0, replies: 0, tokens: 0 };
  for (const session of Array.isArray(sessions) ? sessions : []) {
    if (!session || !Array.isArray(session.messages)) continue;
    const usage = sessionUsage(session.messages);
    total.count += 1;
    total.prompts += usage.prompts;
    total.replies += usage.replies;
    total.tokens += usage.tokens;
  }
  return total;
}

/** Compact enough for a row: 0, 812, 1.2k, 34k, 1.1M. */
export function formatTokenCount(value) {
  const number = Math.max(0, Math.round(Number(value) || 0));
  if (number < 1000) return String(number);
  if (number < 10_000) return (number / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  if (number < 1_000_000) return Math.round(number / 1000) + "k";
  return (number / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
}
