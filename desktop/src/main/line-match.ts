/**
 * "The text I read is not byte-for-byte what I asked you to replace."
 *
 * fs.edit already tolerates line endings and a missing final newline, because a model
 * that saw a file on screen cannot see either. The same is true of the characters it
 * cannot see at all: trailing spaces that the display trimmed, indentation that a
 * copy turned into tabs or spaces, and the typographic quotes and dashes a document
 * really uses where the model typed "straight" ones. Those edits used to come back
 * find_not_present even when the intent was unambiguous.
 *
 * DSH's patch applier is the reference here (dsh-fs-patch, adapted from Codex
 * rust-v0.158.0 seek_sequence.rs): a line block is compared under four passes —
 * exact, trailing whitespace trimmed, both ends trimmed, then trimmed Unicode
 * punctuation mapped to ASCII — each pass searching every candidate before the next
 * one starts. This module does the same over lines, and splices whole lines, so a
 * match that ignored indentation replaces the indentation too instead of injecting
 * the replacement inside it.
 *
 * What it will not do: match part of a line. A find string that is a fragment of a
 * line either matches exactly (the caller's other passes) or does not match at all;
 * guessing where a fragment ends is how an editor corrupts a file.
 */

export type LineMatchPass = "trailing_whitespace" | "trimmed" | "punctuation";

export type LineMatch =
  | { ok: true; text: string; replaced: number; pass: LineMatchPass }
  | { ok: false; code: "find_not_present" | "find_not_unique" };

const WHITE_SPACE = /\p{White_Space}/u;

/** Trim the end of a line, and optionally its start, using Unicode White_Space. */
function trimLine(value: string, leading: boolean): string {
  let start = 0;
  let end = value.length;
  if (leading) {
    while (start < end && WHITE_SPACE.test(value.charAt(start))) start += 1;
  }
  while (end > start && WHITE_SPACE.test(value.charAt(end - 1))) end -= 1;
  return value.slice(start, end);
}

/** Trailing whitespace trimmed, then the punctuation a copy usually flattens. */
function flattenPunctuation(value: string): string {
  return trimLine(value, true)
    .replace(/[\u2010-\u2015\u2212]/gu, "-")
    .replace(/[\u2018-\u201B]/gu, "'")
    .replace(/[\u201C-\u201F]/gu, '"')
    .replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/gu, " ");
}

const PASSES: Array<{ pass: LineMatchPass; normalize: (line: string) => string }> = [
  { pass: "trailing_whitespace", normalize: (line) => trimLine(line, false) },
  { pass: "trimmed", normalize: (line) => trimLine(line, true) },
  { pass: "punctuation", normalize: flattenPunctuation },
];

/** Lines of a text, without the line terminators; CRLF is carried by the join. */
function splitLines(text: string): string[] {
  return text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

/** The lines a block should occupy, without the empty tail a final newline leaves. */
function blockLines(text: string): string[] {
  const lines = splitLines(text);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

type Hit = { start: number; count: number; pass: LineMatchPass };

/** Every line block matching the find text, under the first pass that matches at all. */
export function findLineBlocks(fileText: string, findText: string): { hits: Hit[]; pass: LineMatchPass | null } {
  const lines = splitLines(fileText);
  const wanted = blockLines(findText);
  if (!wanted.length) return { hits: [], pass: null };
  for (const candidate of PASSES) {
    const normalizedFile = lines.map(candidate.normalize);
    const normalizedFind = wanted.map(candidate.normalize);
    // An all-blank pattern would match every blank line in the file; it is not a
    // usable anchor under a pass that trimmed it away.
    if (normalizedFind.every((line) => line === "")) continue;
    const hits: Hit[] = [];
    for (let start = 0; start + normalizedFind.length <= normalizedFile.length; start += 1) {
      // Overlapping windows are one piece of text, not several: a block that starts
      // inside the previous match is the same place read from a different offset.
      if (hits.length && start < hits[hits.length - 1].start + hits[hits.length - 1].count) continue;
      let same = true;
      for (let offset = 0; offset < normalizedFind.length; offset += 1) {
        if (normalizedFile[start + offset] !== normalizedFind[offset]) { same = false; break; }
      }
      if (same) hits.push({ start, count: normalizedFind.length, pass: candidate.pass });
    }
    if (hits.length) return { hits, pass: candidate.pass };
  }
  return { hits: [], pass: null };
}

/**
 * Replace the lines the find text names, after the exact passes have already failed.
 * The file keeps its own line endings; a file without a final newline keeps that too.
 */
export function replaceLineBlock(fileText: string, findText: string, replaceText: string, all: boolean): LineMatch {
  const found = findLineBlocks(fileText, findText);
  if (!found.hits.length) return { ok: false, code: "find_not_present" };
  if (found.hits.length > 1 && !all) return { ok: false, code: "find_not_unique" };
  const chosen = all ? found.hits : [found.hits[0]];
  const crlf = fileText.includes("\r\n");
  const lines = splitLines(fileText);
  // An empty replacement deletes the block; it does not leave a blank line behind.
  const replacement = replaceText === "" ? [] : blockLines(replaceText);
  // Reverse order keeps every earlier index valid while splicing.
  for (const hit of [...chosen].reverse()) lines.splice(hit.start, hit.count, ...replacement);
  const text = crlf
    ? lines.map((line, index) => (index === lines.length - 1 ? line : line + "\r")).join("\n")
    : lines.join("\n");
  return { ok: true, text, replaced: chosen.length, pass: found.hits[0].pass };
}
