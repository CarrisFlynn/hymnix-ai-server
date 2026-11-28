import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for the panel's output shortcut: a job prints a marker, the panel
// links to it, and the Jobs page must open on that job with its output on screen.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-panel-output" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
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

await win.evaluate(() => window.hymnix.jobs.start({ command: "echo panel-output-probe && ping -n 8 127.0.0.1", title: "panel-output-probe" }).catch(() => null));
await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(2000);

const linked = await win.evaluate(() => {
  const rows = [...document.querySelectorAll(".session-section .subagent-row")];
  const row = rows.find((el) => (el.textContent || "").includes("panel-output-probe"));
  const button = row && [...row.querySelectorAll("button")].find((b) => /^view output$/i.test((b.textContent || "").trim()));
  button?.click();
  return Boolean(button);
});
await win.waitForTimeout(1500);
const view = await win.evaluate(() => ({
  page: (document.querySelector(".page-head h2")?.textContent || "").trim(),
  output: (document.querySelector(".job-output")?.textContent || "").trim(),
  selectedRow: (document.querySelector(".job-row.selected .job-text strong")?.textContent || "").trim(),
  detailTitle: (document.querySelector(".job-detail .card-title")?.textContent || "").trim(),
  rows: document.querySelectorAll(".job-row").length,
}));
console.log("PANEL_OUTPUT " + JSON.stringify({ linked, page: view.page, rows: view.rows, selectedRow: view.selectedRow, detailTitle: view.detailTitle, showsMarker: view.output.includes("panel-output-probe"), outputTail: view.output.slice(-60) }));

await app.close();
