import { test } from "node:test";
import assert from "node:assert/strict";
import { needsApproval } from "../src/renderer/lib/approval-gate.js";

/**
 * Which calls stop for the user.
 *
 * The answer has to come from the tool's own definition, because an MCP server's names
 * only exist at runtime and a user may trust one server and not another. The hardcoded
 * set stays as the fallback for calls whose definition has not arrived yet.
 */

const dangerSet = new Set(["fs.write", "shell.run", "access.request"]);
const defs = [
  { name: "fs.read", danger: false },
  { name: "fs.write", danger: true },
  { name: "mcp__files__list", danger: true },
  { name: "mcp__notes__search", danger: false },
];

test("the definition decides when it is there", () => {
  assert.equal(needsApproval("fs.read", defs, dangerSet), false);
  assert.equal(needsApproval("fs.write", defs, dangerSet), true);
});

test("a trusted MCP server's tools do not prompt", () => {
  assert.equal(needsApproval("mcp__notes__search", defs, dangerSet), false);
  assert.equal(needsApproval("mcp__files__list", defs, dangerSet), true, "an untrusted server still does");
});

test("an MCP name with no definition yet still prompts", () => {
  assert.equal(needsApproval("mcp__late__tool", [], dangerSet), true);
  assert.equal(needsApproval("mcp__late__tool", null, dangerSet), true);
});

test("the hardcoded set is the fallback for built-ins whose definition is missing", () => {
  assert.equal(needsApproval("fs.write", [], dangerSet), true);
  assert.equal(needsApproval("fs.read", [], dangerSet), false, "not every built-in is dangerous");
});

test("a definition without a boolean flag falls through, not into a guess", () => {
  assert.equal(needsApproval("fs.write", [{ name: "fs.write" }], dangerSet), true);
  assert.equal(needsApproval("fs.read", [{ name: "fs.read", danger: "yes" }], dangerSet), false);
});

test("an empty name is never an approval", () => {
  assert.equal(needsApproval("", defs, dangerSet), false);
});
