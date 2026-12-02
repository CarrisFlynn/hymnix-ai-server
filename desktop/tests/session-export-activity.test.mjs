import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionToMarkdown } from "../src/renderer/lib/session-export.js";

/**
 * The export carries what the agent did, not only what it said.
 *
 * A shared transcript listed the prose and dropped every tool run, so the reader could
 * not see what was read, run or written on the way to the answer.
 */

const session = {
  name: "Fix the build",
  model: "m",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:05:00.000Z",
  messages: [
    { role: "user", content: "the build fails", at: "2026-12-02T00:01:00.000Z" },
    { role: "assistant", content: "found it", at: "2026-12-02T00:05:00.000Z" },
  ],
};

test("without activity the document is the conversation alone", () => {
  const markdown = sessionToMarkdown(session, { now: new Date("2026-12-02T01:00:00.000Z") });
  assert.match(markdown, /^# Fix the build/m);
  assert.equal(/Tool activity/.test(markdown), false);
});

test("tool runs are listed with their outcome and time", () => {
  const markdown = sessionToMarkdown(session, {
    now: new Date("2026-12-02T01:00:00.000Z"),
    activity: [
      { title: "shell.run", detail: "npm run build", status: "ok", durationMs: 1840 },
      { title: "fs.edit", detail: "src/app.ts", status: "error", durationMs: null },
    ],
  });
  assert.match(markdown, /## Tool activity/);
  assert.ok(markdown.includes("shell.run"), markdown.slice(-200));
  assert.ok(markdown.includes("npm run build"));
  assert.ok(markdown.includes("(1840 ms)"));
  assert.ok(markdown.includes("fs.edit"));
  assert.ok(markdown.includes("[error]"));
  assert.equal(markdown.trimEnd().endsWith("[error]"), true, "the section is last");
});

test("an empty activity list adds no section", () => {
  const markdown = sessionToMarkdown(session, { activity: [] });
  assert.equal(/Tool activity/.test(markdown), false);
});
