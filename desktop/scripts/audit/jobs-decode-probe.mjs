import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for console decoding in the Jobs page: a Chinese console writes
// GBK, and the job output must read as Chinese instead of mojibake.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-jobs-decode" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "zh"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1000);

await win.evaluate(() => window.hymnix.jobs.start({ command: "echo 中文测试", title: "decode-probe" }).catch(() => null));
await win.waitForTimeout(2500);
const view = await win.evaluate(async () => {
  const list = await window.hymnix.jobs.list();
  const job = (list.jobs || []).find((row) => row.title === "decode-probe");
  return { found: Boolean(job), status: job ? job.status : "", output: job ? job.output.trim() : "" };
});
console.log("JOBS_DECODE " + JSON.stringify({
  found: view.found,
  status: view.status,
  output: view.output.slice(0, 60),
  decoded: view.output.includes("中文测试"),
  mojibake: /[\uFFFD]/.test(view.output) || /锟|\uFFFD/.test(view.output),
}));

await app.close();
