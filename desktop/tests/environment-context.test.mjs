import { test } from "node:test";
import assert from "node:assert/strict";
import { environmentContextText } from "../src/renderer/lib/environment-context.js";

/**
 * The prompt says which machine the tools run on.
 *
 * Without it a model invents absolute paths, and every invented one fails as
 * out_of_scope. DSH and Codex both put the working directory and platform in front of
 * the model; this is the same fact, stated once.
 */

test("the line names the platform, the shell and the root", () => {
  const line = environmentContextText({ root: "D:/Work/Orbit", platform: "win32" });
  assert.match(line, /^Environment: Windows/);
  assert.match(line, /shell cmd\.exe/);
  assert.ok(line.includes("workspace D:/Work/Orbit"), line);
  assert.match(line, /relative to this root/);
});

test("a POSIX platform gets a POSIX shell", () => {
  const line = environmentContextText({ root: "/home/me/project", platform: "linux" });
  assert.match(line, /^Environment: Linux/);
  assert.match(line, /shell \/bin\/sh/);
});

test("no root, no line", () => {
  assert.equal(environmentContextText({ root: "", platform: "win32" }), "");
  assert.equal(environmentContextText(), "");
});

test("an unknown platform is written as it is", () => {
  const line = environmentContextText({ root: "/x", platform: "freebsd" });
  assert.match(line, /^Environment: freebsd/);
});
