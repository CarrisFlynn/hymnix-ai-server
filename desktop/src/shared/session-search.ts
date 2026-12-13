/**
 * Conversation search that ranks instead of filtering.
 *
 * The History page used to keep a conversation only when the raw query appeared in
 * the joined text, which missed word order, ignored the title, and told a reader
 * nothing about why a row matched. This scores: an exact phrase in the title beats
 * the same phrase in a reply, every term must appear somewhere (an AND over terms),
 * and the result carries the sentence around the first hit.
 */
export type SearchableSession = { id: string; name: string; updatedAt?: string; messages: Array<{ role: string; content: string }> };
export type SearchHit = { id: string; score: number; snippet: string; matched: number };
export const SNIPPET_RADIUS = 42;

/** Terms are lowercased; CJK runs are split per character so 中文 queries match. */
export function tokenize(query: string): string[] {
  const raw = String(query || "").toLowerCase().trim();
  if (!raw) return [];
  const terms: string[] = [];
  const latin = /[a-z0-9_]+/g;
  let match: RegExpExecArray | null;
  while ((match = latin.exec(raw))) terms.push(match[0]);
  const cjk = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g;
  while ((match = cjk.exec(raw))) terms.push(match[0]);
  return [...new Set(terms)];
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    count += 1;
    from = at + needle.length;
  }
  return count;
}

function snippetAround(text: string, term: string): string {
  const at = text.toLowerCase().indexOf(term);
  if (at < 0) return text.slice(0, SNIPPET_RADIUS * 2).trim();
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(text.length, at + term.length + SNIPPET_RADIUS);
  const lead = start > 0 ? "…" : "";
  const tail = end < text.length ? "…" : "";
  return (lead + text.slice(start, end).replace(/\s+/g, " ").trim() + tail);
}

/** Empty query returns nothing; the caller decides whether that means "show all". */
export function searchSessions(sessions: SearchableSession[], query: string, limit = 50): SearchHit[] {
  const terms = tokenize(query);
  if (!terms.length) return [];
  const phrase = String(query).toLowerCase().trim();
  const hits: SearchHit[] = [];
  for (const session of sessions) {
    const name = String(session.name || "").toLowerCase();
    const text = session.messages.map((message) => String(message.content || "")).join("\n");
    const lower = text.toLowerCase();
    const present = terms.filter((term) => name.includes(term) || lower.includes(term));
    // Every term has to appear: a search for two words should not return rows that
    // only matched the common one.
    if (present.length !== terms.length) continue;
    let score = 0;
    if (name.includes(phrase)) score += 40;
    for (const term of terms) {
      score += Math.min(12, countOccurrences(name, term) * 6);
      score += Math.min(18, countOccurrences(lower, term) * 2);
    }
    if (lower.includes(phrase)) score += 10;
    const first = terms.find((term) => lower.includes(term)) || terms[0];
    hits.push({ id: session.id, score, snippet: snippetAround(text, first), matched: present.length });
  }
  hits.sort((left, right) => right.score - left.score || right.matched - left.matched);
  return hits.slice(0, limit);
}
