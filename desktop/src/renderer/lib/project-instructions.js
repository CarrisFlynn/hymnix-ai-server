/**
 * The block a model reads when the workspace ships its own instructions.
 *
 * DSH keeps the AGENTS.md/CLAUDE.md chain in the model's context from the first request
 * (dsh-agent-instructions); the wording here is the same idea in one message: what the
 * files are, what was left out, and that they do not outrank the person asking.
 *
 * Pure, so the wording can be tested without a window or a model.
 */

export const INSTRUCTIONS_HEADING = "Project instructions from this workspace";

/** One block, or "" when the workspace has nothing to say. */
export function buildInstructionsBlock(set) {
  const files = Array.isArray(set && set.files) ? set.files.filter((file) => file && file.text && String(file.text).trim()) : [];
  if (!files.length) return "";
  const lines = [INSTRUCTIONS_HEADING + ":"];
  for (const file of files) {
    lines.push("", "--- " + (file.path || "instructions") + " ---", String(file.text).trim());
  }
  const dropped = Array.isArray(set && set.dropped) ? set.dropped.filter(Boolean) : [];
  if (dropped.length) lines.push("", "Not shown (too large for the prompt, empty, or a repeat of a file above): " + dropped.join(", ") + ".");
  if (set && set.truncated) lines.push("", "(At least one of these files was cut short to fit the prompt.)");
  lines.push("", "Follow these as this project's conventions. The user's request still wins when the two disagree.");
  return lines.join("\n");
}

/** Does this message already carry the block? Used to avoid adding it twice. */
export function hasInstructionsBlock(text) {
  return String(text || "").includes(INSTRUCTIONS_HEADING);
}
