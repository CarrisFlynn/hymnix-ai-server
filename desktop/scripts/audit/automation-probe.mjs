import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-auto-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.setViewportSize({ width: 1440, height: 900 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  const created = await win.evaluate(async () => {
    const a = await window.hymnix.automation.create({ title: "工作日巡检", prompt: "检查部署状态", rule: { kind: "cron", expression: "0 9 * * 1-5" }, target: { kind: "new_once" } });
    const b = await window.hymnix.automation.create({ title: "每次新对话", prompt: "总结昨天", rule: { kind: "cron", expression: "30 8 * * *" }, target: { kind: "new" } });
    const c = await window.hymnix.automation.create({ title: "太快的", prompt: "x", rule: { kind: "every", seconds: 30 }, target: { kind: "new" } });
    return { a: a.ok, b: b.ok, fast: c.ok, fastError: c.error, tasks: (await window.hymnix.automation.list()).tasks.map((t) => ({ title: t.title, kind: t.rule.kind, target: t.target, next: t.nextAt })) };
  });
  console.log("CREATED " + JSON.stringify(created));
  await win.evaluate(() => window.__hymnixDev.navigate("Automation"));
  await win.waitForTimeout(800);
  console.log("ROWS " + JSON.stringify(await win.evaluate(() => [...document.querySelectorAll(".automation-row")].map((r) => r.innerText.replace(/\s+/g, " ").slice(0, 90)))));
  await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-automation-page.png") });
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}