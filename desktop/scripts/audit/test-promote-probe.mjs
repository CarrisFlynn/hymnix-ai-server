import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { setShellJobCenter } from "../../src/main/agent-shell.ts";
import "../../src/main/test-runner.ts";
import { JobCenter } from "../../src/main/job-center.ts";

// A suite that needs four minutes used to be killed at its deadline, and the next
// attempt started the same four minutes again. test.run now answers a timeout the way
// shell.run does: promote the running process to a job and report its id.

const root = mkdtempSync(join(tmpdir(), "hymnix-test-promote-probe-"));
configureTools(root);
writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node slow-test.js" } }), "utf8");
writeFileSync(join(root, "slow-test.js"), 'setTimeout(() => { console.log("late test output"); }, 6500);', "utf8");

const center = new JobCenter(() => {});
setShellJobCenter(center);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

let answer = null;
try {
  const run = await callLocalTool("test.run", { timeout_s: 5 });
  answer = run.ok ? run.result : null;
  check("the call answered", run.ok, String(run.error));
  check("it says it timed out", Boolean(answer && answer.timedOut), JSON.stringify(answer && answer.timedOut));
  check("it promoted instead of dying", Boolean(answer && answer.promoted === true), JSON.stringify(answer && answer.promoted));
  check("with a job id", Boolean(answer && answer.jobId), JSON.stringify(answer && answer.jobId));

  let job = answer && answer.jobId ? center.get(answer.jobId) : null;
  for (let attempt = 0; attempt < 80 && job && job.status === "running"; attempt += 1) {
    await sleep(100);
    job = center.get(answer.jobId);
  }
  check("the suite finished on its own", Boolean(job) && job.status === "done", JSON.stringify(job && job.status));
  check("and kept its late output", Boolean(job) && /late test output/.test(String(job.output)), String(job && job.output).slice(-60));
} finally {
  setShellJobCenter(null);
  rmSync(root, { recursive: true, force: true });
}

console.log("TESTPROMOTE " + JSON.stringify({ ok: problems.length === 0, problems, jobId: answer ? answer.jobId : null, promoted: answer ? answer.promoted : null }));
process.exit(problems.length ? 1 : 0);
