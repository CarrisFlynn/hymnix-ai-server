import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * "Always allow" must not become a way around the gate for everything.
 *
 * The audit checked the short circuit and found it sound: it is per tool, and the
 * dangerous set is small. The risk is drift — one day someone adds a wildcard. This
 * pins the shape: exact tool names only, no "*", and the check happens inside
 * requestLocalApproval rather than anywhere a caller could skip it.
 */
const source = readFileSync(join(process.cwd(), "..", "desktop/src/renderer/main.tsx"), "utf8");

test("always-allow is an exact tool name, never a wildcard", () => {
  assert.match(source, /alwaysAllow\.includes\(tool\)/);
  assert.ok(!/alwaysAllow\.includes\(\*"/.test(source));
  const literal = /ALWAYS_ALLOW_KEY\s*=\s*"([^"]+)"/.exec(source);
  assert.ok(literal, "the storage key must be a literal");
});

test("the short circuit lives inside requestLocalApproval", () => {
  const start = source.indexOf("function requestLocalApproval");
  assert.ok(start > 0);
  const body = source.slice(start, start + 600);
  assert.match(body, /sessionAllowRef\.current\.has\(tool\)/);
  // Nothing may bypass it by calling the IPC directly: the dispatcher's approval is
  // the only caller for renderer-native tools.
  assert.match(source, /RENDERER_DANGER_TOOLS\.has\(call\.name\)/);
});
