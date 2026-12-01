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
  console.log("TOOLS " + JSON.stringify(out));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}