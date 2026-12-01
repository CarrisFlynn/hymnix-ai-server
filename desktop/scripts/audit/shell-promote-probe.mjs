import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import { setShellJobCenter } from "../../src/main/agent-shell.ts";
import "../../src/main/agent-shell.ts";
import { JobCenter } from "../../src/main/job-center.ts";

// DSH's bash tool promotes a command that reaches its timeout into a background job
// (promoteOnTimeout, default true) instead of killing it. This probe runs a script that
// prints after its timeout and checks that the answer names a job and that the job
// later holds the output the killed version would have lost.

const root = mkdtempSync(join(tmpdir(), "hymnix-shell-promote-probe-"));
configureTools(root);
writeFileSync(join(root, "slow.js"), 'setTimeout(() => { console.log("late output"); }, 1500);', "utf8");
const center = new JobCenter(() => {});
setShellJobCenter(center);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

let answer = null;
try {
  const result = await callLocalTool("shell.run", { command: "node slow.js", timeout_s: 1 });
  answer = result.ok ? result.result : null;
  check("the call answered", result.ok, String(result.error));
  check("it says it timed out", Boolean(answer && answer.timed_out), JSON.stringify(answer && answer.timed_out));
  check("it promoted instead of dying", Boolean(answer && answer.promoted === true), JSON.stringify(answer && answer.promoted));
  check("with a job id", Boolean(answer && answer.job_id), JSON.stringify(answer && answer.job_id));

  let job = answer && answer.job_id ? center.get(answer.job_id) : null;
  for (let attempt = 0; attempt < 60 && job && job.status === "running"; attempt += 1) {
    await sleep(100);
    job = center.get(answer.job_id);
  }
  check("the job finished on its own", Boolean(job) && job.status === "done", JSON.stringify(job && job.status));
  check("and kept the late output", Boolean(job) && /late output/.test(String(job.output)), String(job && job.output).slice(-60));
} finally {
  setShellJobCenter(null);
  rmSync(root, { recursive: true, force: true });
}

console.log("SHELLPROMOTE " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  jobId: answer ? answer.job_id : null,
  promoted: answer ? answer.promoted : null,
  note: answer ? String(answer.note || "").slice(0, 60) : "",
}));
process.exit(problems.length ? 1 : 0);
