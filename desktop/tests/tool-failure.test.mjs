import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { describeToolFailure, isToolFailureCode } from "../src/main/tool-errors.ts";
import { toolFailurePayload } from "../src/renderer/lib/tool-failure.js";

/**
 * A local tool failure has to reach the model as something it can act on.
 *
 * The renderer used to read {message} from every error; a local tool returned a bare
 * code string, so "find_not_unique" arrived as "Tool failed". These tests hold the
 * whole chain: the code the tool returns, the sentence main makes of it, and the
 * payload the model finally sees.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-fail-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

test("a known code becomes a sentence, a code and a recovery hint", () => {
  const info = describeToolFailure("find_not_unique");
  assert.equal(info.code, "find_not_unique");
  assert.match(info.message, /more than once/i);
  assert.match(info.hint, /all: true/i);
});

test("an unknown code is reported, never invented away", () => {
  const info = describeToolFailure("brand_new_failure");
  assert.equal(info.code, "brand_new_failure");
  assert.ok(info.message.includes("brand_new_failure"), "the code itself must survive");
});

test("a raw message passes through and is not mistaken for a code", () => {
  assert.equal(isToolFailureCode("ENOENT: no such file, open 'x'"), false);
  const info = describeToolFailure("ENOENT: no such file, open 'x'");
  assert.equal(info.code, "tool_failed");
  assert.match(info.message, /ENOENT/);
});

test("an explicit hint wins over the built-in one", () => {
  const info = describeToolFailure("tool_timeout", "it has run for 120s");
  assert.equal(info.hint, "it has run for 120s");
});

test("the payload keeps code, message and hint for the model", () => {
  const payload = toolFailurePayload({ code: "out_of_scope", message: "That path is outside the workspace.", hint: "Stay inside." });
  assert.deepEqual(payload, { ok: false, error: "That path is outside the workspace.", code: "out_of_scope", hint: "Stay inside." });
});

test("a legacy string error still reads as a message", () => {
  assert.deepEqual(toolFailurePayload("denied_by_user"), { ok: false, error: "denied_by_user" });
  assert.deepEqual(toolFailurePayload(undefined, "Tool failed"), { ok: false, error: "Tool failed" });
});

test("a non-unique edit travels end to end without becoming 'Tool failed'", async () => {
  workspace({ "two.txt": "same\nsame\n" });
  await callLocalTool("fs.read", { path: "two.txt" });
  const raw = await callLocalTool("fs.edit", { path: "two.txt", find: "same", replace: "once" });
  assert.equal(raw.ok, false);
  assert.equal(raw.error, "find_not_unique", "the tool still answers with its stable code");
  // This is the exact expression the renderer used before: a string has no .message.
  assert.equal(raw.error && raw.error.message ? raw.error.message : "Tool failed", "Tool failed");
  const failure = toolFailurePayload(describeToolFailure(raw.error, raw.hint));
  assert.equal(failure.ok, false);
  assert.equal(failure.code, "find_not_unique");
  assert.match(failure.error, /more than once/i);
  assert.match(failure.hint, /all: true/i);
});

test("a missing file becomes not_found instead of an OS message", async () => {
  workspace({});
  const raw = await callLocalTool("fs.read", { path: "gone.txt" });
  assert.equal(raw.ok, false);
  assert.equal(raw.error, "not_found");
  assert.match(String(raw.hint), /ENOENT/);
  const failure = toolFailurePayload(describeToolFailure(raw.error, raw.hint));
  assert.equal(failure.code, "not_found");
  assert.match(failure.error, /no such file/i);
});
