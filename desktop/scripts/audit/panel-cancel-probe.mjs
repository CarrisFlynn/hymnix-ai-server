import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for stopping a job from the session panel: a real long-running job
// is started, the panel's own Cancel button is clicked, and the job must actually end.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-panel-cancel" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1000);

await win.evaluate(() => window.hymnix.jobs.start({ command: "ping -n 30 127.0.0.1", title: "panel-cancel-probe" }).catch(() => null));
await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(1200);

const before = await win.evaluate(async () => {
  const list = await window.hymnix.jobs.list();
  const job = (list.jobs || []).find((row) => row.title === "panel-cancel-probe" || (row.command || "").includes("ping -n 30"));
  const rows = [...document.querySelectorAll(".session-section")].flatMap((section) => [...section.querySelectorAll(".subagent-row")]);
  const row = rows.find((el) => (el.textContent || "").includes("panel-cancel-probe"));
  return { status: job ? job.status : "missing", rowShown: Boolean(row), hasCancel: Boolean(row && [...row.querySelectorAll("button")].some((b) => /^cancel$/i.test((b.textContent || "").trim()))) };
});
console.log("BEFORE " + JSON.stringify(before));

const clicked = await win.evaluate(() => {
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const row = rows.find((el) => (el.textContent || "").includes("panel-cancel-probe"));
  const button = row && [...row.querySelectorAll("button")].find((b) => /^cancel$/i.test((b.textContent || "").trim()));
  button?.click();
  return Boolean(button);
});
await win.waitForTimeout(2500);

const after = await win.evaluate(async () => {
  const list = await window.hymnix.jobs.list();
  const job = (list.jobs || []).find((row) => row.title === "panel-cancel-probe" || (row.command || "").includes("ping -n 30"));
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const row = rows.find((el) => (el.textContent || "").includes("panel-cancel-probe"));
  return {
    status: job ? job.status : "missing",
    rowText: row ? (row.innerText || "").replace(/\s+/g, " ").slice(0, 80) : "",
    cancelGone: row ? ![...row.querySelectorAll("button")].some((b) => /^cancel$/i.test((b.textContent || "").trim())) : true,
  };
});
console.log("AFTER " + JSON.stringify({ clicked, ...after }));

await app.close();
