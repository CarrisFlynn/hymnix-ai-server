/**
 * Turning a fetched page into something the composer can carry.
 *
 * The text is quoted rather than pasted raw: a reader has to see that it came from a
 * page and from which one, and a model should be able to tell the user's words from a
 * page's. Long pages are cut at a sentence boundary and say how much was kept.
 */
export const MAX_CONTEXT_CHARS = 4000;

function normalize(text: string): string {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function cutAtSentence(text: string): string {
  const slice = text.slice(0, MAX_CONTEXT_CHARS);
  const marks = [slice.lastIndexOf("。"), slice.lastIndexOf(". "), slice.lastIndexOf("\n")];
  const best = Math.max(...marks);
  return (best > MAX_CONTEXT_CHARS * 0.6 ? slice.slice(0, best + 1) : slice).trimEnd();
}

export function formatWebContext(url: string, text: string, title?: string): { body: string; truncated: boolean } {
  const clean = normalize(text);
  const source = String(url || "").trim();
  const heading = title ? `来源：${source} — ${title}` : `来源：${source}`;
  if (!clean) return { body: `> ${heading}\n> （页面没有可读文本）`, truncated: false };
  const truncated = clean.length > MAX_CONTEXT_CHARS;
  const kept = truncated ? cutAtSentence(clean) : clean;
  const quoted = kept.split("\n").map((line) => (line ? "> " + line : ">")).join("\n");
  const notice = truncated ? `\n> （已截取前 ${kept.length} 字，共 ${clean.length} 字）` : "";
  return { body: `> ${heading}\n${quoted}${notice}`, truncated };
}
