import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for the panel's job rows: a running job's newest output line shows
// up without opening the Jobs page.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-job-tail" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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
await win.waitForTimeout(900);

// Prints a first line, waits, then a marker we look for while it still runs.
await win.evaluate(() => window.hymnix.jobs.start({ command: "echo marker-one && ping -n 4 127.0.0.1 >nul && echo marker-two-marker && ping -n 10 127.0.0.1 >nul", title: "tail-probe" }).catch(() => null));
await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(2500);
const early = await win.evaluate(() => {
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const row = rows.find((el) => (el.textContent || "").includes("tail-probe"));
  return { text: row ? (row.innerText || "").replace(/\s+/g, " ").slice(0, 120) : "" };
});
await win.waitForTimeout(5000);
const later = await win.evaluate(() => {
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const row = rows.find((el) => (el.textContent || "").includes("tail-probe"));
  const status = [...document.querySelectorAll(".session-section .subagent-row")].length;
  return { text: row ? (row.innerText || "").replace(/\s+/g, " ").slice(0, 140) : "", rows: status };
});
console.log("JOB_TAIL " + JSON.stringify({ early, later, showsFirst: early.text.includes("marker-one"), showsLatest: later.text.includes("marker-two-marker"), stillRunning: later.text.includes("Running") }));

await app.close();
