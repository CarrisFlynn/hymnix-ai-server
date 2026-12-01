import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-schedtool-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  const out = await win.evaluate(async () => {
    const tools = await window.hymnix.tools.list();
    const names = (tools.tools || []).map((t) => t.name || t.function?.name).filter(Boolean);
    const offered = names.filter((n) => String(n).startsWith("schedule."));
    const created = await window.hymnix.tools.call({ tool: "schedule.create", args: { title: "工作日晨检", prompt: "检查部署状态并汇报", rule: { kind: "cron", expression: "0 9 * * 1-5" }, target: { kind: "new_once" } } });
    const rrule = await window.hymnix.tools.call({ tool: "schedule.create", args: { title: "每周一复盘", prompt: "总结本周", rule: { kind: "rrule", rrule: "DTSTART:20261201T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO" }, target: { kind: "session" } } });
    const listed = await window.hymnix.tools.call({ tool: "schedule.list", args: {} });
    const bad = await window.hymnix.tools.call({ tool: "schedule.create", args: { title: "坏表达式", prompt: "x", rule: { kind: "cron", expression: "every day" } } });
    return { offered, created: created.ok, createdId: created.result && created.result.id, rruleOk: rrule.ok, rruleError: rrule.error, rruleNext: rrule.result && rrule.result.nextAt, bad: bad.ok, badError: bad.error, count: listed.ok ? listed.result.length : null };
  });
  const problems = [];
  for (const name of ["schedule.create", "schedule.list", "schedule.view", "schedule.edit"]) {
    if (!out.offered.includes(name)) problems.push("not offered: " + name);
  }
  if (!out.created) problems.push("create failed");
  if (!out.rruleOk) problems.push("rrule create failed: " + (out.rruleError || ""));
  if (out.bad) problems.push("an invalid cron was accepted");
  if (out.count !== 2) problems.push("list returned " + out.count + " tasks, expected 2");
  console.log((problems.length ? "FAIL: " : "PASS: ") + (problems.length ? problems.join("; ") : "the agent can create, list and refuse schedule tasks"));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}