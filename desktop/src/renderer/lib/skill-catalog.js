/**
 * The skill catalog a model reads before it starts a task.
 *
 * Orbit could load a skill, but nothing told the model that skills existed: it had to
 * guess that skill.list was worth calling before every task, which is the same as not
 * having them. DSH injects a catalog of summaries before the first request
 * (dsh-tool-skill's available_skills template: one entry per sorted skill, followed by
 * "This catalog contains summaries only; do not infer or follow a skill's instructions
 * until it has been loaded"), and Codex keeps a bounded skill catalog in its session
 * state (its world_state carries cloud_skills with a token budget and instructionsSent).
 * This is the same idea for Orbit's system prompt: name and one-line description now,
 * the document only when skill.load is called.
 *
 * Pure, so the wording and the budgets can be tested without a window or a model.
 */

export const SKILL_CATALOG_TAG = "<available_skills>";

/** Most entries one catalog lists; the rest are counted, not silently dropped. */
export const SKILL_CATALOG_MAX_ENTRIES = 40;
/** Longest description one entry keeps. */
export const SKILL_CATALOG_MAX_DESCRIPTION = 220;
/** Characters the whole catalog may spend. */
export const SKILL_CATALOG_MAX_CHARS = 6000;

const OPENING = [
  "A skill is a reusable set of task-specific instructions. The following skills are available in this session:",
  "",
  SKILL_CATALOG_TAG,
].join("\n");

const CLOSING = [
  "</" + "available_skills>",
  "",
  "If the user names a skill, or the task clearly matches a skill's description, call skill.load with its id before taking task actions, then follow the document it returns. This catalog is summaries only: do not infer a skill's instructions from its description.",
].join("\n");

/** One line per skill, whitespace folded, so a multi-line description cannot break the list. */
function entryFor(skill) {
  const id = String(skill.id || "").trim();
  const name = String(skill.name || "").trim();
  const description = String(skill.description || "").replace(/\s+/g, " ").trim().slice(0, SKILL_CATALOG_MAX_DESCRIPTION);
  const label = name && name !== id ? id + " (" + name + ")" : id;
  return "- " + label + ": " + (description || "(no description)");
}

/** The catalog block, or "" when there is nothing installed. */
export function buildSkillCatalog(skills) {
  const rows = [];
  const seen = new Set();
  let used = 0;
  let omitted = 0;
  for (const skill of Array.isArray(skills) ? skills : []) {
    if (!skill || typeof skill !== "object") continue;
    const id = String(skill.id || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const line = entryFor(skill);
    if (rows.length >= SKILL_CATALOG_MAX_ENTRIES || used + line.length + 1 > SKILL_CATALOG_MAX_CHARS) {
      omitted += 1;
      continue;
    }
    rows.push(line);
    used += line.length + 1;
  }
  if (!rows.length) return "";
  if (omitted) rows.push("- " + omitted + " more skill" + (omitted === 1 ? "" : "s") + " not listed here; call skill.list to see them.");
  return [OPENING, ...rows, CLOSING].join("\n");
}

/** Does this text already carry the catalog? */
export function hasSkillCatalog(text) {
  return String(text || "").includes(SKILL_CATALOG_TAG);
}
