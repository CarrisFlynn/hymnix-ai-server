/**
 * Context compaction: long conversations are folded, not cut off.
 *
 * A local model has a fixed window; once a conversation passes it the oldest turns
 * are silently dropped by the server and the assistant starts contradicting work it
 * can no longer see. DSH solves this by summarising older turns. Hymnix cannot ask
 * a model to summarise while it is already the model being crowded out, so the fold
 * is deterministic: the user's actual requests stay verbatim, each segment keeps its
 * last assistant conclusion plus bounded tool-activity evidence, and the newest turns
 * are untouched.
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
/** Previous card text carried into a re-fold. */
const PREVIOUS_CHARS = 900;
/** Per-item and section limits for the new evidence sections. */
const CONCLUSION_CHARS = 140;
const EVIDENCE_TITLE_CHARS = 48;
const EVIDENCE_DETAIL_CHARS = 100;
const MAX_CONCLUSIONS = 6;
const MAX_EVIDENCE = 6;
/** Structured history kept on the card so a second fold does not forget it. */
const MAX_FOLDED_CONCLUSIONS = 24;
const MAX_FOLDED_EVIDENCE = 24;
const DEFAULT_CONCLUSIONS_LABEL = "Assistant conclusions:";
const DEFAULT_EVIDENCE_LABEL = "Tool activity evidence:";
/** Optional shapes a caller may attach to a message or pass in options. */
const EVIDENCE_FIELDS = ["evidence", "toolEvidence", "tool_evidence", "toolActivity", "tool_activity", "activity", "activities", "activityLog", "toolLog"];
const TOOL_CALL_FIELDS = ["toolCalls", "tool_calls", "toolCall", "tool_call"];
const OPTION_EVIDENCE_FIELDS = ["evidence", "activity", "activities", "toolActivity", "toolEvidence"];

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
  const cap = Math.max(1, Math.floor(Number(limit) || 1));
  return flat.length > cap ? flat.slice(0, cap - 1) + "…" : flat;
}

function shorten(text, limit) {
  return oneLine(text, limit);
}

function shortenList(items, limit) {
  return items.map((item) => shorten(item, limit));
}

function shortenEvidence(items, titleLimit, detailLimit) {
  return items.map((item) => ({
    ...item,
    title: shorten(item.title, titleLimit),
    detail: shorten(item.detail, detailLimit),
  }));
}

function selectBounded(items, max) {
  if (items.length <= max) return { items, omitted: 0 };
  const head = Math.min(Math.max(1, Math.floor(max / 3)), Math.max(1, max - 1));
  return { items: items.slice(0, head).concat(items.slice(-(max - head))), omitted: items.length - max };
}

function limitList(items, max) {
  return selectBounded(items, max).items;
}

/** Normalize one Evidence/Activity-like row; non-tool records are ignored. */
function normalizeEvidenceItem(raw, fallbackTitle = "tool") {
  if (typeof raw === "string") {
    const detail = oneLine(raw, EVIDENCE_DETAIL_CHARS);
    return detail ? { title: fallbackTitle, detail } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.kind === "string" && raw.kind && raw.kind !== "tool") return null;
  const fn = raw.function && typeof raw.function === "object" ? raw.function : null;
  const rawTitle = raw.title ?? raw.name ?? raw.tool ?? raw.toolName ?? raw.tool_name ?? (fn && fn.name) ?? "";
  let rawDetail = raw.detail ?? raw.message ?? raw.summary ?? raw.error ?? raw.result ?? raw.arguments ?? (fn && fn.arguments) ?? "";
  if (rawDetail && typeof rawDetail === "object") {
    try { rawDetail = JSON.stringify(rawDetail); } catch { rawDetail = String(rawDetail); }
  }
  const title = oneLine(rawTitle, EVIDENCE_TITLE_CHARS);
  const detail = oneLine(rawDetail, EVIDENCE_DETAIL_CHARS);
  if (!title && !detail) return null;
  let status = typeof raw.status === "string" ? raw.status.trim().toLowerCase() : "";
  if (status === "ok" || status === "success") status = "";
  return { title: title || fallbackTitle, detail, ...(status ? { status: oneLine(status, 20) } : {}) };
}

function collectMessageEvidence(message) {
  const found = [];
  if (!message || typeof message !== "object") return found;
  for (const key of EVIDENCE_FIELDS) {
    const value = message[key];
    if (value == null) continue;
    const list = Array.isArray(value) ? value : [value];
    for (const item of list) {
      const row = normalizeEvidenceItem(item, "tool");
      if (row) found.push(row);
    }
  }
  for (const key of TOOL_CALL_FIELDS) {
    const value = message[key];
    if (!Array.isArray(value)) continue;
    for (const call of value) {
      if (!call || typeof call !== "object") continue;
      const fn = call.function && typeof call.function === "object" ? call.function : null;
      const row = normalizeEvidenceItem({
        title: call.title ?? call.name ?? call.tool ?? (fn && fn.name),
        detail: call.detail ?? call.arguments ?? (fn && fn.arguments) ?? call.message,
      }, "tool");
      if (row) found.push(row);
    }
  }
  if (message.role === "tool" || message.kind === "tool") {
    const row = normalizeEvidenceItem({
      title: message.title ?? message.name ?? message.tool ?? message.toolName,
      detail: message.detail ?? message.content,
      status: message.status,
    }, "tool");
    if (row) found.push(row);
  }
  return found;
}

function collectOptionEvidence(options) {
  const found = [];
  if (!options || typeof options !== "object") return found;
  for (const key of OPTION_EVIDENCE_FIELDS) {
    const value = options[key];
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const row = normalizeEvidenceItem(item, "tool");
      if (row) found.push(row);
    }
  }
  return found;
}

function uniqueEvidence(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = item.title + "\u0000" + item.detail + "\u0000" + (item.status || "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function formatEvidenceLine(item) {
  return "- " + item.title + (item.detail ? " — " + item.detail : "") + (item.status ? " [" + item.status + "]" : "");
}

function conclusionsSection(info) {
  if (!info.conclusions.length) return "";
  const lines = [info.conclusionsLabel || DEFAULT_CONCLUSIONS_LABEL];
  for (const conclusion of info.conclusions) lines.push("- " + conclusion);
  const omitted = Math.max(0, Number(info.conclusionCount ?? info.conclusions.length) - info.conclusions.length);
  if (omitted) lines.push("(" + omitted + " more conclusions omitted)");
  return lines.join("\n");
}

function evidenceSection(info) {
  if (!info.evidence.length) return "";
  const lines = [info.evidenceLabel || DEFAULT_EVIDENCE_LABEL];
  for (const item of info.evidence) lines.push(formatEvidenceLine(item));
  const omitted = Math.max(0, Number(info.evidenceCount ?? info.evidence.length) - info.evidence.length);
  if (omitted) lines.push("(" + omitted + " more tool activities omitted)");
  return lines.join("\n");
}

/** The English card, used by tests and by any caller that does not localise it. */
function defaultFormat(info) {
  const sections = [info.heading];
  if (info.previous) sections.push(info.previous);
  if (info.requests.length) {
    const lines = [info.requestsLabel];
    for (const [index, request] of info.requests.entries()) lines.push(index + 1 + ". " + request);
    sections.push(lines.join("\n"));
  }
  const conclusions = conclusionsSection(info);
  if (conclusions) sections.push(conclusions);
  const evidence = evidenceSection(info);
  if (evidence) sections.push(evidence);
  sections.push(info.dropped);
  return sections.join("\n\n");
}

function fitDefaultFormat(info) {
  let state = info;
  let content = defaultFormat(state);
  if (content.length <= CARD_CHARS) return content;
  const stages = [
    (s) => s.previous ? { ...s, previous: shorten(s.previous, 360) } : s,
    (s) => ({ ...s, requests: shortenList(s.requests, 120) }),
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 110) }),
    (s) => ({ ...s, requests: shortenList(s.requests, 100) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, EVIDENCE_TITLE_CHARS, 70) }),
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 90) }),
    (s) => ({ ...s, requests: shortenList(s.requests, 80) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, 34, 50) }),
    (s) => ({ ...s, requests: shortenList(s.requests, 60) }),
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 70) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, 26, 30) }),
    (s) => ({ ...s, conclusions: limitList(s.conclusions, 4) }),
    (s) => ({ ...s, evidence: limitList(s.evidence, 4) }),
    (s) => s.previous ? { ...s, previous: shorten(s.previous, 140) } : s,
    (s) => ({ ...s, conclusions: limitList(s.conclusions, 2) }),
    (s) => ({ ...s, evidence: limitList(s.evidence, 2) }),
  ];
  for (const stage of stages) {
    state = stage(state);
    content = defaultFormat(state);
    if (content.length <= CARD_CHARS) return content;
  }
  return content.slice(0, CARD_CHARS);
}

function sectionRendered(text, kind, info) {
  const items = kind === "conclusions" ? info.conclusions : info.evidence;
  if (!items.length) return true;
  const label = kind === "conclusions" ? info.conclusionsLabel : info.evidenceLabel;
  if (label && text.includes(label)) return true;
  if (kind === "conclusions") return items.every((item) => item && text.includes(item));
  return items.every((item) => item.title && text.includes(item.title) && (!item.detail || text.includes(item.detail)));
}

/** Append conclusions/evidence if a custom formatter did not render them. */
function appendExtras(base, info, needConclusions, needEvidence) {
  const build = (state) => {
    const parts = [];
    if (needConclusions && state.conclusions.length) parts.push(conclusionsSection(state));
    if (needEvidence && state.evidence.length) parts.push(evidenceSection(state));
    return parts.length ? "\n\n" + parts.join("\n\n") : "";
  };
  const full = build(info);
  if (base.length + full.length <= CARD_CHARS) return { text: base + full, complete: true };
  if (!full) return { text: base.slice(0, CARD_CHARS), complete: base.length <= CARD_CHARS };
  const stages = [
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 110) }),
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 90) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, EVIDENCE_TITLE_CHARS, 70) }),
    (s) => ({ ...s, conclusions: shortenList(s.conclusions, 70) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, 34, 50) }),
    (s) => ({ ...s, evidence: shortenEvidence(s.evidence, 26, 30) }),
    (s) => ({ ...s, conclusions: limitList(s.conclusions, 4) }),
    (s) => ({ ...s, evidence: limitList(s.evidence, 4) }),
    (s) => ({ ...s, conclusions: limitList(s.conclusions, 2) }),
    (s) => ({ ...s, evidence: limitList(s.evidence, 2) }),
    (s) => ({ ...s, conclusions: s.conclusions.slice(0, 1), evidence: s.evidence.slice(0, 1) }),
  ];
  let state = info;
  let extra = full;
  for (const stage of stages) {
    state = stage(state);
    extra = build(state);
    if (base.length + extra.length <= CARD_CHARS) return { text: base + extra, complete: true };
  }
  const room = CARD_CHARS - base.length;
  if (room <= 20) return { text: base.slice(0, CARD_CHARS), complete: false };
  return { text: (base + extra.slice(0, room - 1) + "…").slice(0, CARD_CHARS), complete: false };
}

function formatWithCustom(format, info) {
  const base = String(format(info) || "");
  const needConclusions = !sectionRendered(base, "conclusions", info);
  const needEvidence = !sectionRendered(base, "evidence", info);
  if (!needConclusions && !needEvidence) return base.slice(0, CARD_CHARS);
  let output = appendExtras(base, info, needConclusions, needEvidence);
  if (output.complete) return output.text;
  if (info.previous) {
    for (const limit of [360, 180]) {
      const previous = shorten(info.previous, limit);
      if (previous === info.previous) continue;
      const retryInfo = { ...info, previous };
      const retryBase = String(format(retryInfo) || "");
      const retryNeedConclusions = !sectionRendered(retryBase, "conclusions", retryInfo);
      const retryNeedEvidence = !sectionRendered(retryBase, "evidence", retryInfo);
      if (!retryNeedConclusions && !retryNeedEvidence) return retryBase.slice(0, CARD_CHARS);
      output = appendExtras(retryBase, retryInfo, retryNeedConclusions, retryNeedEvidence);
      if (output.complete) return output.text;
    }
  }
  return output.text.slice(0, CARD_CHARS);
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
  const conclusions = [];
  const messageEvidence = [];
  const priorConclusions = [];
  const priorEvidence = [];
  let assistants = 0;
  let currentConclusion = "";
  let inSegment = false;
  const flushConclusion = () => {
    if (inSegment && currentConclusion) conclusions.push(currentConclusion);
    currentConclusion = "";
  };
  for (const message of older) {
    if (!message || typeof message !== "object") continue;
    if (message.folded) {
      if (Array.isArray(message.foldedConclusions)) {
        for (const item of message.foldedConclusions) {
          const line = oneLine(item, CONCLUSION_CHARS);
          if (line) priorConclusions.push(line);
        }
      }
      if (Array.isArray(message.foldedEvidence)) {
        for (const item of message.foldedEvidence) {
          const row = normalizeEvidenceItem(item, "tool");
          if (row) priorEvidence.push(row);
        }
      }
      continue;
    }
    messageEvidence.push(...collectMessageEvidence(message));
    if (message.role === "user") {
      flushConclusion();
      inSegment = true;
      const request = oneLine(message.content, INTENT_CHARS);
      if (request) requests.push(request);
    } else {
      assistants += 1;
      if (message.role === "assistant") {
        const conclusion = oneLine(message.content, CONCLUSION_CHARS);
        if (conclusion) currentConclusion = conclusion;
      }
    }
  }
  flushConclusion();
  const rawConclusions = priorConclusions.concat(conclusions);
  const rawEvidence = uniqueEvidence(priorEvidence.concat(messageEvidence, collectOptionEvidence(options)));
  // A very long conversation keeps its first and last asks, so the shape of the
  // work survives even when 60 requests were made.
  const MAX_REQUESTS = 10;
  const kept = requests.length > MAX_REQUESTS
    ? requests.slice(0, 4).concat(["(" + (requests.length - 7) + " more requests were folded)"], requests.slice(-3))
    : requests;
  const conclusionPick = selectBounded(rawConclusions, MAX_CONCLUSIONS);
  const evidencePick = selectBounded(rawEvidence, MAX_EVIDENCE);

  const info = {
    requests: kept,
    assistants,
    keptRecent: recent.length,
    previous: previous && previous.content ? oneLine(previous.content, PREVIOUS_CHARS) : "",
    heading: options.heading || "Earlier context (folded to stay inside the model window)",
    requestsLabel: options.requestsLabel || "What you asked for:",
    conclusions: conclusionPick.items,
    conclusionCount: rawConclusions.length,
    conclusionsLabel: options.conclusionsLabel || DEFAULT_CONCLUSIONS_LABEL,
    evidence: evidencePick.items,
    evidenceCount: rawEvidence.length,
    evidenceLabel: options.evidenceLabel || DEFAULT_EVIDENCE_LABEL,
    dropped: options.dropped || assistants + " earlier assistant replies were dropped; the newest " + recent.length + " messages are unchanged.",
  };
  const format = typeof options.format === "function" ? options.format : null;
  const content = (format ? formatWithCustom(format, info) : fitDefaultFormat(info)).slice(0, CARD_CHARS);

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
  const card = {
    role: "assistant",
    content,
    at: new Date(now).toISOString(),
    folded: true,
    foldedCount: foldedTotal,
    foldedUsage,
    ...(rawConclusions.length ? { foldedConclusions: rawConclusions.slice(-MAX_FOLDED_CONCLUSIONS) } : {}),
    ...(rawEvidence.length ? { foldedEvidence: rawEvidence.slice(-MAX_FOLDED_EVIDENCE) } : {}),
  };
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
    const images = message.role === "user" && Array.isArray(message.images)
      ? message.images.filter((image) => image && typeof image.mime === "string" && typeof image.data === "string" && image.data)
      : [];
    if (!content.trim() && !images.length) continue;
    rows.push({ role: message.role === "user" ? "user" : "assistant", content, ...(images.length ? { images } : {}) });
  }
  return rows;
}
