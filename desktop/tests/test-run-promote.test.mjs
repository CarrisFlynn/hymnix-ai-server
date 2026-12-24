import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { setShellJobCenter } from "../src/main/agent-shell.ts";
import "../src/main/test-runner.ts";
import { JobCenter } from "../src/main/job-center.ts";

/**
 * test.run and shell.run answer a timeout the same way.
 *
 * A suite that needs four minutes used to be killed at its deadline, and the next
 * attempt started the same four minutes again. It is promoted into the job registry
 * instead; the parsed report is what the caller gets right away, and the rest of the
 * log lands in the job.
 */

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hx-test-promote-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "node slow-test.js" } }), "utf8");
  // The tool's own floor is five seconds, so the script outlives that, not one second.
  writeFileSync(join(dir, "slow-test.js"), 'setTimeout(() => { console.log("late test output"); }, 6500);', "utf8");
  configureTools(dir);
  return dir;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

test("a suite still running at its deadline becomes a job", async () => {
  workspace();
  const center = new JobCenter(() => {});
  setShellJobCenter(center);
  try {
    const run = await callLocalTool("test.run", { timeout_s: 5 });
    assert.equal(run.ok, true, run.error);
    assert.equal(run.result.timedOut, true);
    assert.equal(run.result.promoted, true, JSON.stringify(run.result));
    assert.ok(run.result.jobId, "the answer names the job");

    let job = center.get(run.result.jobId);
    for (let attempt = 0; attempt < 200 && job && job.status === "running"; attempt += 1) {
      await sleep(100);
      job = center.get(run.result.jobId);
    }
    assert.equal(job.status, "done", JSON.stringify(job));
    assert.match(String(job.output), /late test output/);
  } finally {
    setShellJobCenter(null);
  }
});

test("a fast suite still reports its own summary", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-test-fast-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "node fast-test.js" } }), "utf8");
  writeFileSync(join(dir, "fast-test.js"), 'console.log("ok");', "utf8");
  configureTools(dir);
  const center = new JobCenter(() => {});
  setShellJobCenter(center);
  try {
    const run = await callLocalTool("test.run", {});
    assert.equal(run.ok, true, run.error);
    assert.equal(run.result.promoted, undefined);
    assert.equal(run.result.timedOut, false);
    assert.equal(center.list().length, 0);
  } finally {
    setShellJobCenter(null);
  }
});
