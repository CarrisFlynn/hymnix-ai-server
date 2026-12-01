import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-approve-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.reduceMotion","0"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  // 走渲染层的 runTool（与模型同一条路径），而不是直调主进程：只读工具不应弹审批
  const out = await win.evaluate(async () => {
    const started = Date.now();
    const call = window.__hymnixDev.runTool("schedule.list", {});
    const raced = await Promise.race([
      call.then((value) => ({ settled: true, value })),
      new Promise((done) => setTimeout(() => done({ settled: false }), 4000)),
    ]);
    const drawer = Boolean(document.querySelector('.trace-row')) || document.body.innerText.includes('等待批准') || document.body.innerText.includes('Awaiting approval');
    return { settled: raced.settled, drawer, ms: Date.now() - started, value: raced.settled ? String(raced.value).slice(0, 80) : '' };
  });
  const ok = out.settled && !out.drawer;
  console.log((ok ? "PASS" : "FAIL") + ": a read-only schedule tool runs without asking for approval " + JSON.stringify(out));
  if (!ok) process.exitCode = 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}