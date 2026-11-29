/**
 * What an edit is about to do, in the approval drawer.
 *
 * A write request arrives as JSON: two long strings with the changed line buried
 * somewhere inside. Approving that means approving text nobody read. This turns the
 * same arguments into a small before/after block, so the decision is "these lines go,
 * those lines arrive" — the diff an editor would show.
 *
 * The renderer never reads the file here: the preview is exactly the change the call
 * declares, and when the arguments do not say (a whole-file write, a redacted record)
 * the caller keeps the JSON it showed before.
 */

const DEFAULT_MAX = 40;

/**
 * Line-level before/after from the common prefix and suffix. That is not a minimal
 * diff, but for a string replacement it is exactly the block that changed.
 */
export function diffLines(before, after, options = {}) {
  const max = Math.max(6, Math.floor(Number(options.max) || DEFAULT_MAX));
  const context = Math.max(0, Math.min(3, Number(options.context) || 1));
  const a = String(before ?? "").split(/\r?\n/);
  const b = String(after ?? "").split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const rows = [];
  // Nothing changed: no context rows either, or an untouched file would look edited.
  if (endA === start && endB === start) return { lines: [], truncated: false, removed: 0, added: 0 };
  for (let index = Math.max(0, start - context); index < start; index += 1) rows.push({ op: " ", text: a[index] });
  for (let index = start; index < endA; index += 1) rows.push({ op: "-", text: a[index] });
  for (let index = start; index < endB; index += 1) rows.push({ op: "+", text: b[index] });
  for (let index = 0; index < context && endA + index < a.length && endB + index < b.length; index += 1) rows.push({ op: " ", text: a[endA + index] });
  return { lines: rows.slice(0, max), truncated: rows.length > max, removed: endA - start, added: endB - start };
}

/** A preview for the tools whose arguments name their own change, or null. */
export function approvalPreview(tool, args, options = {}) {
  const name = String(tool || "");
  const source = args && typeof args === "object" ? args : {};
  if (name === "fs.edit") {
    const find = String(source.find ?? "");
    if (!find) return null;
    return { kind: "edit", hidden: 0, hunks: [{ path: String(source.path ?? ""), all: Boolean(source.all), ...diffLines(find, String(source.replace ?? ""), options) }] };
  }
  if (name === "patch.apply") {
    const edits = Array.isArray(source.edits)
      ? source.edits.filter((row) => row && typeof row === "object" && String(row.find ?? ""))
      : [];
    if (!edits.length) return null;
    const shown = edits.slice(0, 6);
    return {
      kind: "patch",
      hidden: Math.max(0, edits.length - shown.length),
      hunks: shown.map((row) => ({ path: String(row.path ?? ""), all: Boolean(row.all), ...diffLines(row.find, row.replace, options) })),
    };
  }
  return null;
}

/** The block the drawer prints: one line per diff row, prefixed the way editors do. */
export function previewText(preview, limit = 120) {
  if (!preview || !Array.isArray(preview.hunks)) return "";
  const rows = [];
  for (const hunk of preview.hunks) {
    const counts = [];
    if (hunk.removed) counts.push("-" + hunk.removed);
    if (hunk.added) counts.push("+" + hunk.added);
    rows.push((hunk.path || "(no path)") + (counts.length ? "  " + counts.join(" ") : "") + (hunk.all ? "  · every occurrence, not just this one" : ""));
    for (const line of hunk.lines || []) rows.push(line.op + line.text);
    if (hunk.truncated) rows.push("…");
    rows.push("");
  }
  if (preview.hidden) rows.push("… +" + preview.hidden);
  return rows.join("\n").trimEnd();
}
