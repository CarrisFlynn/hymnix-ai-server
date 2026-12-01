/**
 * One positive glob, the way a search filter is meant to be given.
 *
 * DSH's grep takes a single `include` glob and rejects the shapes people try when they
 * want a list: "whitespace-only values, comma-separated lists, and negated values" are
 * refused up front (`dsh-tool-fs-search` README). Refusing is kinder than silently
 * ignoring half of `{ts,tsx}`, which is how a search ends up "finding nothing" in files
 * the user can see on screen.
 *
 * A pattern with no slash matches the file name at any depth, so `*.ts` means the same
 * thing to the caller as it does in a shell at the project root.
 */

const SPECIAL = /[.+^${}()|[\]\\]/g;

/** Translate a glob (`*`, `**`, `?`) into an anchored regular expression. */
export function globToRegExp(pattern: string): RegExp {
  const source = String(pattern || "");
  let out = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "*") {
      const doubleStar = source[index + 1] === "*";
      if (doubleStar) {
        // "**/" spans zero or more directories; a trailing "**" spans everything.
        if (source[index + 2] === "/") { out += "(?:.*/)?"; index += 2; } else { out += ".*"; index += 1; }
      } else out += "[^/]*";
      continue;
    }
    if (char === "?") { out += "[^/]"; continue; }
    out += char.replace(SPECIAL, "\\$&");
  }
  return new RegExp("^" + out + "$");
}

/** Does this workspace-relative path (forward slashes) match the glob? */
export function matchesGlob(relPath: string, pattern: string): boolean {
  const path = String(relPath || "").replaceAll("\\", "/");
  const raw = String(pattern || "").trim();
  if (!raw) return true;
  return globToRegExp(raw.includes("/") ? raw : "**/" + raw).test(path);
}

/**
 * Read an `include` argument: `{ pattern }` for a usable glob, `{ error }` for a shape
 * that would silently do the wrong thing, `null` when the caller asked for no filter.
 */
export function parseInclude(raw: unknown): { pattern: string } | { error: string } | null {
  if (raw === undefined || raw === null) return null;
  const text = String(raw);
  if (!text.trim()) return null;
  if (text.startsWith("!")) return { error: "include_negated" };
  if (text.includes(",")) return { error: "include_list" };
  if (/\s/.test(text)) return { error: "include_whitespace" };
  return { pattern: text.trim() };
}
