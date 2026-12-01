/**
 * HTML to the text a reader would see.
 *
 * A fetched docs page is mostly markup: navigation, scripts, styles, tracking pixels.
 * Handing that to a model spends the context on tags and leaves the part worth reading
 * buried, which is why DSH's web_fetch renders HTML to markdown before it returns it
 * (dsh-tool-web: "HTML bodies are filtered and rendered to markdown; text bodies pass
 * through"). This does the same job without pulling in a DOM: scripts and styles are
 * dropped whole, block ends become line breaks, headings become "#", links keep their
 * href, and entities are decoded.
 *
 * It is deliberately not a full HTML parser. Malformed markup degrades to text instead
 * of throwing, and anything it cannot convert is left visible rather than silently lost.
 */

const COMMENT = /<!--[\s\S]*?-->/g;
/** Elements whose contents are never readable text. */
const SKIP = /<(script|style|noscript|template|svg|iframe|canvas|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const HEAD = /<head\b[^>]*>[\s\S]*?<\/head\s*>/gi;
const LINK = /<a\b[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a\s*>/gi;
const HEADING = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
const BREAK = /<(?:br|hr)\b[^>]*>/gi;
const LIST_ITEM = /<li\b[^>]*>/gi;
const CELL_END = /<\/(?:td|th)\s*>/gi;
const BLOCK_END = /<\/(?:p|div|section|article|header|footer|main|nav|aside|li|tr|h[1-6]|blockquote|pre|table|ul|ol|dl|dd|dt|figure|figcaption|form|fieldset)\s*>/gi;
const ANY_TAG = /<[^>]*>/g;

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®",
  hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  times: "×", middot: "·", bull: "•", deg: "°", euro: "€", pound: "£", yen: "¥",
};

/** Named and numeric entities, left alone when they are not recognised. */
export function decodeEntities(text: string): string {
  return String(text || "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1] === "x" || body[1] === "X";
      const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try { return String.fromCodePoint(code); } catch { return match; }
    }
    const named = NAMED[body.toLowerCase()];
    return named === undefined ? match : named;
  });
}

/** The document title, or "" when there is none. */
export function htmlTitle(html: string): string {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(String(html || ""));
  if (!match) return "";
  return decodeEntities(match[1].replace(ANY_TAG, "")).replace(/\s+/g, " ").trim();
}

/** Does this response need converting before it is shown to a model? */
export function looksLikeHtml(contentType: string, body: Buffer | string): boolean {
  const type = String(contentType || "").toLowerCase();
  // "application/xhtml+xml" is a word character before "html", so a bare \bhtml\b would
  // miss it; xhtml is HTML for this purpose.
  if (type) return /\bx?html\b/.test(type);
  const head = typeof body === "string" ? body.slice(0, 512) : body.subarray(0, 512).toString("latin1");
  return /^\s*(?:<!doctype\s+html|<html\b)/i.test(head);
}

/** Readable text: blocks on their own lines, headings as "#", links with their target. */
export function htmlToText(html: string): string {
  let text = String(html || "");
  text = text.replace(COMMENT, " ");
  text = text.replace(SKIP, " ");
  text = text.replace(HEAD, " ");
  // Links and headings first: after the generic tag strip there is nothing left to read.
  text = text.replace(LINK, (_match: string, href: string, label: string) => {
    const clean = decodeEntities(label.replace(ANY_TAG, "")).replace(/\s+/g, " ").trim();
    const target = decodeEntities(href).trim();
    if (!clean) return "";
    if (!target || target.startsWith("#") || /^javascript:/i.test(target)) return clean;
    return clean + " (" + target + ")";
  });
  text = text.replace(HEADING, (_match: string, level: string, inner: string) => {
    const clean = decodeEntities(inner.replace(ANY_TAG, "")).replace(/\s+/g, " ").trim();
    return clean ? "\n" + "#".repeat(Math.min(6, Math.max(1, Number(level) || 1))) + " " + clean + "\n" : "\n";
  });
  text = text.replace(BREAK, "\n");
  text = text.replace(LIST_ITEM, "\n- ");
  text = text.replace(CELL_END, " | ");
  text = text.replace(BLOCK_END, "\n");
  text = text.replace(ANY_TAG, "");
  text = decodeEntities(text);
  text = text.replace(/[ \t\f\v\u00a0]+/g, " ");
  text = text.replace(/ ?\n ?/g, "\n");
  text = text.replace(/\n{3,}/g, "\n\n");
  return text.trim();
}
