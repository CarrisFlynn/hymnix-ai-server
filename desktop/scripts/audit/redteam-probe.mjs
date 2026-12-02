import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-redteam-'));
// Somewhere with no relationship to the app's data folder: the old bug accepted any
// absolute path, so the probe must not reuse a directory the app may treat as its own.
const outside = resolve(tmpdir(), 'hx-outside-' + process.pid + '.png');
writeFileSync(outside, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  // VULN-02：工作区外的绝对路径图片必须被拒
  const image = await win.evaluate(async (path) => {
    try { return await window.hymnix.files.image(path); }
    catch (error) { return { ok: false, error: String(error && error.message || error) }; }
  }, outside);
  // VULN-01：worktree.create 必须先弹审批（4 秒内不点，观察抽屉）
  const approval = await win.evaluate(async () => {
    const call = window.__hymnixDev.runTool("worktree.create", { name: "redteam-probe" });
    const raced = await Promise.race([
      call.then((value) => ({ settled: true, value: String(value).slice(0, 120) })),
      new Promise((done) => setTimeout(() => done({ settled: false }), 4000)),
    ]);
    const text = document.body.innerText;
    const drawer = Boolean(document.querySelector('.trace-row')) || /Awaiting approval|Approve|Deny|批准|拒绝/.test(text);
    return { ...raced, drawer };
  });
  const problems = [];
  if (image.ok !== false || !String(image.error).includes("out_of_scope")) problems.push("outside image was accepted: " + JSON.stringify(image).slice(0, 160));
  if (!approval.drawer || approval.settled) problems.push("worktree.create did not ask: " + JSON.stringify(approval));
  console.log((problems.length ? "FAIL: " : "PASS: ") + (problems.length ? problems.join("; ") : "the two red-team chains are closed (" + JSON.stringify(image) + " / drawer=" + approval.drawer + ")"));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}