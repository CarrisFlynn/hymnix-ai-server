import { test } from "node:test";
import assert from "node:assert/strict";
import { callLocalTool } from "../src/main/agent-tools.ts";

/**
 * sysinfo answers without require().
 *
 * The tool reached for require("node:os") inside its handler, which works in the
 * packaged main process (CommonJS) and throws under the ESM test runner — so the one
 * tool that describes the machine could not be exercised at all.
 */

test("the machine is described", async () => {
  const info = await callLocalTool("sysinfo", {});
  assert.equal(info.ok, true, info.error);
  assert.equal(info.result.platform, process.platform);
  assert.equal(info.result.arch, process.arch);
  assert.ok(Number(info.result.cpus) >= 1, String(info.result.cpus));
  assert.ok(Number(info.result.totalMemGb) > 0, String(info.result.totalMemGb));
  assert.equal(info.result.node, process.versions.node);
});

test("the electron version only appears where there is one", async () => {
  const info = await callLocalTool("sysinfo", {});
  assert.equal(Boolean(info.result.electron), Boolean(process.versions.electron));
});
