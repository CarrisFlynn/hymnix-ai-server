import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-search-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  // 造三条会话：标题命中、正文命中、不命中
  const made = await win.evaluate(async () => {
    const rows = [
      { name: "部署脚本笔记", messages: [{ role: "user", content: "无关内容" }] },
      { name: "杂项", messages: [{ role: "user", content: "今天聊了部署脚本要改" }] },
      { name: "别的", messages: [{ role: "user", content: "完全无关" }] },
    ];
    const out = [];
    for (const row of rows) out.push(await window.hymnix.sessions.importFile ? null : null);
    return out.length;
  });
  console.log("MADE " + made);
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}