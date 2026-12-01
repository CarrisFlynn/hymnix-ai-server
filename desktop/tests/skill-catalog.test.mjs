import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSkillCatalog,
  hasSkillCatalog,
  SKILL_CATALOG_MAX_CHARS,
  SKILL_CATALOG_MAX_DESCRIPTION,
  SKILL_CATALOG_TAG,
} from "../src/renderer/lib/skill-catalog.js";

/**
 * The catalog in the system prompt.
 *
 * DSH publishes one summary per skill before the first request and says the document
 * is not the summary (dsh-tool-skill README, "Skill catalog template"); Codex keeps a
 * bounded, fingerprinted skill catalog in session state. Orbit had skill.list and
 * skill.load and never told the model either existed. These tests pin the block, its
 * budgets, and the rule that an empty install adds nothing.
 */

const entries = (block) => block.split("\n").filter((line) => line.startsWith("- ") && !/more skill/.test(line));

test("nothing installed adds nothing to the prompt", () => {
  assert.equal(buildSkillCatalog([]), "");
  assert.equal(buildSkillCatalog(null), "");
  assert.equal(buildSkillCatalog([{ id: "  " }, null, 7]), "");
});

test("one skill becomes a tagged catalog with its id and description", () => {
  const block = buildSkillCatalog([{ id: "pdf", name: "pdf", description: "Read, split and fill PDF files." }]);
  assert.ok(block.includes(SKILL_CATALOG_TAG), block);
  assert.ok(block.includes("</available_skills>"), block);
  assert.ok(block.includes("- pdf: Read, split and fill PDF files."), block);
  assert.match(block, /call skill\.load with its id/, "the model must be told how to load it");
  assert.match(block, /summaries only/, "and that a summary is not the document");
  assert.equal(entries(block).length, 1);
});

test("a display name rides along without replacing the id skill.load needs", () => {
  const block = buildSkillCatalog([{ id: "office-xlsx", name: "Office: XLSX", description: "Spreadsheets." }]);
  assert.ok(block.includes("- office-xlsx (Office: XLSX): Spreadsheets."), block);
});

test("a multi-line description is folded into one row and capped", () => {
  const long = "line one\n\nline two " + "x".repeat(SKILL_CATALOG_MAX_DESCRIPTION * 2);
  const block = buildSkillCatalog([{ id: "fold", description: long }]);
  const rows = entries(block);
  assert.equal(rows.length, 1, "one skill, one row");
  assert.ok(!rows[0].includes("\n"));
  assert.ok(rows[0].length < SKILL_CATALOG_MAX_DESCRIPTION + 20, "the description is capped: " + rows[0].length);
  assert.ok(rows[0].includes("line one line two"), rows[0].slice(0, 80));
});

test("the same id twice is listed once, first one wins", () => {
  const block = buildSkillCatalog([
    { id: "dup", description: "first" },
    { id: "dup", description: "second" },
  ]);
  assert.equal(entries(block).length, 1);
  assert.ok(block.includes("first"));
  assert.ok(!block.includes("second"));
});

test("a skill without a description still gets a row", () => {
  const block = buildSkillCatalog([{ id: "bare" }]);
  assert.ok(block.includes("- bare: (no description)"), block);
});

test("more skills than the catalog lists are counted, not dropped", () => {
  const many = Array.from({ length: 45 }, (_, index) => ({ id: "skill-" + index, description: "does a thing" }));
  const block = buildSkillCatalog(many);
  assert.equal(entries(block).length, 40, "the entry cap");
  assert.ok(block.includes("5 more skills not listed here"), block.slice(-400));
});

test("the character budget stops the list before the entry cap", () => {
  const wide = Array.from({ length: 60 }, (_, index) => ({ id: "s" + index, description: "d".repeat(500) }));
  const block = buildSkillCatalog(wide);
  const listed = entries(block);
  assert.ok(listed.length < 40, "wide descriptions must hit the character budget first: " + listed.length);
  const spent = listed.reduce((sum, line) => sum + line.length + 1, 0);
  assert.ok(spent <= SKILL_CATALOG_MAX_CHARS, "entries stay inside the budget: " + spent);
  assert.ok(block.includes("call skill.list to see them"), "and the rest are named, not lost");
});

test("hasSkillCatalog recognizes the envelope and nothing else", () => {
  const block = buildSkillCatalog([{ id: "x", description: "y" }]);
  assert.equal(hasSkillCatalog(block), true);
  assert.equal(hasSkillCatalog("plain prompt"), false);
  assert.equal(hasSkillCatalog(""), false);
});
