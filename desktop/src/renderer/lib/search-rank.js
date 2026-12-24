/**
 * Fuzzy ranking for command-palette entries and settings navigation.
 *
 * The palette used to keep a row when the whole query appeared as a substring.
 * That missed reordered words ("video image"), folded case, diacritics
 * ("resume" vs "résumé"), NFKC/full-width text, and loose subsequence matches.
 * This module is framework-free so the node test runner can pin its ranking.
 *
 * Rules:
 * - Normalize with NFKC, lowercase, strip combining marks, collapse whitespace.
 * - Split the query on whitespace into terms; every term must match (AND).
 * - Each term scores on the ladder exact > prefix > word start > substring >
 *   subsequence. Title ("label") matches weigh more than subtitle ("detail").
 * - Equal scores keep the caller's order (stable sort).
 * - An empty query keeps every item, in its original order, with score 0.
 */

/** Score ladder for match tiers: 0 none, 1 subsequence, 2 substring, 3 word start, 4 prefix, 5 exact. */
const TIER_SCORE = [0, 20, 40, 60, 80, 100];
const DETAIL_WEIGHT = 0.7;
const PHRASE_BONUS = 0.3;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** NFKC, lowercase, remove diacritics, squash runs of whitespace. */
function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when needle occurs at a word boundary after the first character (index 0 is the prefix tier). */
function hasWordStart(haystack, needle) {
  let from = 1;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return false;
    if (!WORD_CHAR.test(haystack[at - 1] || "")) return true;
    from = at + 1;
  }
}

function isSubsequence(haystack, needle) {
  let from = 0;
  for (const char of needle) {
    const at = haystack.indexOf(char, from);
    if (at < 0) return false;
    from = at + char.length;
  }
  return true;
}

/** Best tier at which a single normalized needle matches a normalized haystack. */
function matchTier(haystack, needle) {
  if (!haystack || !needle) return 0;
  if (haystack === needle) return 5;
  if (haystack.startsWith(needle)) return 4;
  if (hasWordStart(haystack, needle)) return 3;
  if (haystack.includes(needle)) return 2;
  return isSubsequence(haystack, needle) ? 1 : 0;
}

function readField(item, selector) {
  if (typeof selector === "function") {
    const value = selector(item);
    return value === null || value === undefined ? "" : String(value);
  }
  if (item === null || item === undefined) return "";
  // Bare strings rank on their own text when the default ("label") selector is used.
  if (typeof item === "string" || typeof item === "number") return selector === "label" ? item : "";
  if (typeof selector !== "string") return "";
  const value = item[selector];
  return value === null || value === undefined ? "" : String(value);
}

/**
 * Rank items by a fuzzy, tokenized match against their title and subtitle.
 *
 * @param {string} query raw user input
 * @param {readonly any[]} items candidates; never mutated
 * @param {{ labelField?: string | ((item: any) => any), detailField?: string | ((item: any) => any) | null | false, detailWeight?: number, limit?: number }} [options]
 * @returns {Array<{ item: any, score: number, index: number }>} hits sorted by score desc, then input order
 */
export function rankSearch(query, items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  const opts = options || {};
  const labelField = opts.labelField === undefined ? "label" : opts.labelField;
  const detailField = opts.detailField === null || opts.detailField === false
    ? null
    : opts.detailField === undefined ? "detail" : opts.detailField;
  const detailWeight = typeof opts.detailWeight === "number" && Number.isFinite(opts.detailWeight) && opts.detailWeight >= 0
    ? opts.detailWeight
    : DETAIL_WEIGHT;
  const limit = typeof opts.limit === "number" && Number.isFinite(opts.limit)
    ? Math.max(0, Math.floor(opts.limit))
    : Infinity;
  if (!list.length || limit === 0) return [];

  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) {
    return list.slice(0, limit).map((item, index) => ({ item, score: 0, index }));
  }

  const terms = normalizedQuery.split(" ");
  const phrase = normalizedQuery;
  const hits = [];
  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    const label = normalizeText(readField(item, labelField));
    const detail = detailField === null ? "" : normalizeText(readField(item, detailField));
    let score = 0;
    let matched = true;
    for (const term of terms) {
      const labelScore = TIER_SCORE[matchTier(label, term)];
      const detailScore = TIER_SCORE[matchTier(detail, term)] * detailWeight;
      if (labelScore <= 0 && detailScore <= 0) {
        matched = false;
        break;
      }
      score += Math.max(labelScore, detailScore);
    }
    if (!matched) continue;
    // A multi-word query that stays contiguous in one field beats the same words scattered.
    if (terms.length > 1) {
      const labelPhrase = TIER_SCORE[matchTier(label, phrase)];
      const detailPhrase = TIER_SCORE[matchTier(detail, phrase)] * detailWeight;
      score += Math.max(labelPhrase, detailPhrase) * PHRASE_BONUS;
    }
    hits.push({ item, score, index });
  }
  hits.sort((left, right) => right.score - left.score || left.index - right.index);
  return limit === Infinity ? hits : hits.slice(0, limit);
}
