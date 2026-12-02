/**
 * The /diff report: the working tree and the index, not just one of them.
 *
 * git diff alone answers "what changed since the last add": a user who staged
 * everything was told there were no changes. The report names both views, keeps them
 * apart, and only says "clean" when both are empty.
 */

function section(title, diff, limit) {
  const patch = String((diff && diff.patch) || "");
  const head = title + ": " + String((diff && diff.files) || 0) + " file" + ((diff && diff.files) === 1 ? "" : "s")
    + " · +" + String((diff && diff.added) || 0) + " −" + String((diff && diff.removed) || 0);
  const kept = patch.length > limit ? patch.slice(0, limit) : patch;
  const truncated = kept.length < patch.length;
  return [
    head + (truncated ? " · first " + kept.length + " of " + patch.length + " characters" : ""),
    "",
    "```diff",
    kept,
    "```",
  ].join("\n");
}

/** Both views, in one answer. `null` means the tool refused (not a repository). */
export function buildDiffReport(input) {
  const working = input && input.working ? input.working : null;
  const staged = input && input.staged ? input.staged : null;
  const limit = Math.max(200, Math.floor(Number(input && input.limit) || 3000));
  if (!working && !staged) return "Diff: this workspace is not a git repository.";
  const parts = [];
  if (working && working.clean !== true && Number(working.files) > 0) parts.push(section("Diff (working tree)", working, limit));
  if (staged && staged.clean !== true && Number(staged.files) > 0) parts.push(section("Diff (staged)", staged, limit));
  if (!parts.length) return "Diff: no uncommitted changes.";
  return parts.join("\n\n");
}
