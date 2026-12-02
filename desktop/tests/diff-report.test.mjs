import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDiffReport } from "../src/renderer/lib/diff-report.js";

/**
 * /diff answers both questions: what is unstaged, and what is already staged.
 *
 * git diff alone answers "since the last add", so a user who staged everything was
 * told there were no changes. The report names both views and only says clean when
 * both are empty.
 */

const view = (patch, files = 1) => ({ clean: false, files, added: 1, removed: 0, patch });

test("both empty is the only clean answer", () => {
  assert.equal(buildDiffReport({ working: { clean: true, files: 0 }, staged: { clean: true, files: 0 } }), "Diff: no uncommitted changes.");
  assert.equal(buildDiffReport({}), "Diff: this workspace is not a git repository.");
});

test("a staged-only change still shows up", () => {
  const report = buildDiffReport({ working: { clean: true, files: 0 }, staged: view("+added line") });
  assert.match(report, /Diff \(staged\): 1 file/);
  assert.equal(/working tree/.test(report), false);
  assert.ok(report.includes("+added line"));
});

test("both views are labelled when both have changes", () => {
  const report = buildDiffReport({ working: view("+work"), staged: view("+index") });
  assert.match(report, /Diff \(working tree\): 1 file/);
  assert.match(report, /Diff \(staged\): 1 file/);
  assert.ok(report.indexOf("+work") < report.indexOf("+index"), "working tree first");
});

test("a long patch is cut and says so", () => {
  const report = buildDiffReport({ working: view("x".repeat(9000)), limit: 3000 });
  assert.match(report, /first 3000 of 9000 characters/);
  assert.ok(report.length < 4000, String(report.length));
});
