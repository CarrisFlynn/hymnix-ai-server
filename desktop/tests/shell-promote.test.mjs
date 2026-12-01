import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { setShellJobCenter } from "../src/main/agent-shell.ts";
import "../src/main/agent-shell.ts";
import { JobCenter } from "../src/main/job-center.ts";

/**
 * A command that outlives its timeout.
 *
 * DSH's bash tool keeps a foreground command that reaches its timeout running as its
 * background job (promoteOnTimeout, default true): killing a four-minute build at two
 * minutes and asking the model to start over is the worst of both worlds. shell.run
 * now does the same, through the registry the Jobs page already shows.
 */

function workspace(script) {
  const dir = mkdtempSync(join(tmpdir(), "hx-promote-"));
  writeFileSync(join(dir, "slow.js"), script, "utf8");
  configureTools(dir);
  return dir;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

test("a command still running at its timeout becomes a job, not a corpse", async () => {
  workspace('setTimeout(() => { console.log("late output"); }, 1500);');
  const center = new JobCenter(() => {});
  setShellJobCenter(center);
  try {
    const result = await callLocalTool("shell.run", { command: "node slow.js", timeout_s: 1 });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.result.timed_out, true);
    assert.equal(result.result.promoted, true, JSON.stringify(result.result));
    assert.ok(result.result.job_id, "the answer names the job");
    assert.match(String(result.result.note), /job\.output/);

    // The process keeps running: its later output lands in the job's log.
    let job = center.get(result.result.job_id);
    for (let attempt = 0; attempt < 60 && job && job.status === "running"; attempt += 1) {
      await sleep(100);
      job = center.get(result.result.job_id);
    }
    assert.equal(job.status, "done", JSON.stringify(job));
    assert.equal(job.exitCode, 0);
    assert.match(String(job.output), /late output/);
  } finally {
    setShellJobCenter(null);
  }
});

test("a fast command is untouched", async () => {
  workspace("");
  const center = new JobCenter(() => {});
  setShellJobCenter(center);
  try {
    const result = await callLocalTool("shell.run", { command: "node -e \"console.log(1+1)\"" });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.result.promoted, undefined);
    assert.equal(result.result.timed_out, false);
    assert.match(String(result.result.stdout), /2/);
    assert.equal(center.list().length, 0, "no job was created");
  } finally {
    setShellJobCenter(null);
  }
});

test("without a registry the old contract holds: the tree is killed", async () => {
  workspace('setTimeout(() => { console.log("never"); }, 5000);');
  setShellJobCenter(null);
  const result = await callLocalTool("shell.run", { command: "node slow.js", timeout_s: 1 });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.result.timed_out, true);
  assert.equal(result.result.promoted, undefined);
});
