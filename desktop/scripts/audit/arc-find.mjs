import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-arc-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(800);
await win.screenshot({ path: resolve(cwd, "../docs/audit-1.4.0/arc-before.png") });
// 找出侧栏与主区交界处、圆角很大的元素
const info = await win.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 200 || r.height < 100) continue;
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const hasPseudo = cs.backgroundImage.includes('gradient') || cs.boxShadow !== 'none';
    if (radius >= 20 || (hasPseudo && r.x < 400)) out.push({ cls: String(el.className).slice(0, 40), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), radius, bg: cs.backgroundImage.slice(0, 40), shadow: cs.boxShadow.slice(0, 30) });
  }
  return out.slice(0, 12);
});
console.log("SHAPES " + JSON.stringify(info));
await app.close();