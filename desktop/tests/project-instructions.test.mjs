import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectInstructions } from "../src/main/project-instructions.ts";
import { buildInstructionsBlock, hasInstructionsBlock } from "../src/renderer/lib/project-instructions.js";

// A repository's conventions belong in the model's context, not in its guesses: DSH reads
// the AGENTS.md/CLAUDE.md chain for the first request (dsh-agent-instructions), renders a
// duplicate once, and bounds it with a byte budget. This is the same contract for one
// workspace root.

const root = mkdtempSync(join(tmpdir(), "hymnix-instructions-"));
const set = (files) => {
  for (const name of Object.keys(files)) writeFileSync(join(root, name), files[name], "utf8");
};
const clear = () => { for (const name of ["AGENTS.md", "CLAUDE.md", "AGENTS.local.md", "CLAUDE.local.md"]) { try { rmSync(join(root, name)); } catch { /* not there */ } } };

test("the files are read in broad-to-specific order", () => {
  clear();
  set({ "AGENTS.md": "Build with pnpm.\n", "AGENTS.local.md": "Use the local database.\n" });
  const found = readProjectInstructions(root);
  assert.equal(found.ok, true);
  assert.deepEqual(found.files.map((file) => file.path), ["AGENTS.md", "AGENTS.local.md"]);
  assert.equal(found.files[0].text, "Build with pnpm.");
  assert.equal(found.truncated, false);
  assert.deepEqual(found.dropped, []);
});

test("a copied CLAUDE.md is rendered once", () => {
  clear();
  set({ "AGENTS.md": "Never touch release/.\n", "CLAUDE.md": "  Never touch release/.\n" });
  const found = readProjectInstructions(root);
  assert.deepEqual(found.files.map((file) => file.path), ["AGENTS.md"], "the duplicate costs no prompt space");
  assert.deepEqual(found.dropped, ["CLAUDE.md"]);
  const block = buildInstructionsBlock(found);
  assert.equal(block.split("Never touch release/").length - 1, 1);
});

test("an empty or blank file contributes nothing", () => {
  clear();
  set({ "AGENTS.md": "   \n\n", "CLAUDE.md": "Real guidance\n" });
  const found = readProjectInstructions(root);
  assert.deepEqual(found.files.map((file) => file.path), ["CLAUDE.md"]);
  assert.ok(found.dropped.includes("AGENTS.md"));
});

test("the budget is spent specific-first, and a cut file is admitted", () => {
  clear();
  const long = "x".repeat(700);
  set({ "AGENTS.md": long + "BASE-TAIL", "AGENTS.local.md": long + "LOCAL-TAIL" });
  const found = readProjectInstructions(root, { totalMax: 1024 });
  assert.deepEqual(found.files.map((file) => file.path), ["AGENTS.md", "AGENTS.local.md"], "both still render, broad first");
  const local = found.files.find((file) => file.path === "AGENTS.local.md");
  const base = found.files.find((file) => file.path === "AGENTS.md");
  assert.ok(local.text.endsWith("LOCAL-TAIL"), "the most specific file survived whole");
  assert.equal(base.text.length, 1024 - local.text.length, "the base file took what was left");
  assert.equal(found.truncated, true);
  assert.deepEqual(found.dropped, [], "a cut file is still shown, only shorter");
});

test("a file that cannot fit at all is named as dropped", () => {
  clear();
  set({ "AGENTS.md": "y".repeat(900), "AGENTS.local.md": "z".repeat(300) });
  const found = readProjectInstructions(root, { totalMax: 1024, fileMax: 1024 });
  assert.deepEqual(found.files.map((file) => file.path), ["AGENTS.md", "AGENTS.local.md"]);
  const tight = readProjectInstructions(root, { totalMax: 1024, fileMax: 1024 });
  assert.ok(tight.files.length >= 1);
  // A tiny total budget leaves the specific file alone: the base is then dropped outright.
  clear();
  set({ "AGENTS.local.md": "s".repeat(1024), "AGENTS.md": "base" });
  const onlyLocal = readProjectInstructions(root, { totalMax: 1024, fileMax: 1024 });
  assert.deepEqual(onlyLocal.files.map((file) => file.path), ["AGENTS.local.md"]);
  assert.deepEqual(onlyLocal.dropped, ["AGENTS.md"]);
});

test("a workspace with no instruction files says so", () => {
  clear();
  const none = readProjectInstructions(root);
  assert.deepEqual(none.files, []);
  assert.equal(buildInstructionsBlock(none), "");
  const missing = readProjectInstructions(join(root, "does-not-exist"));
  assert.deepEqual(missing.files, []);
});

test("the block names the files, what was left out, and who wins", () => {
  const block = buildInstructionsBlock({
    files: [{ path: "AGENTS.md", text: "Run pnpm check before committing." }, { path: "AGENTS.local.md", text: "Use the local database." }],
    dropped: ["CLAUDE.md"],
    truncated: true,
  });
  assert.ok(block.startsWith("Project instructions from this workspace:"));
  assert.ok(block.includes("--- AGENTS.md ---\nRun pnpm check before committing."));
  assert.ok(block.includes("--- AGENTS.local.md ---\nUse the local database."));
  assert.ok(block.indexOf("AGENTS.md ---") < block.indexOf("AGENTS.local.md ---"), "broad before specific");
  assert.ok(block.includes("Not shown (too large for the prompt, empty, or a repeat of a file above): CLAUDE.md."));
  assert.ok(block.includes("cut short"));
  assert.ok(block.trimEnd().endsWith("The user's request still wins when the two disagree."));
  assert.equal(hasInstructionsBlock(block), true);
  assert.equal(hasInstructionsBlock("plain prompt"), false);
});
