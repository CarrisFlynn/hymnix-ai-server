import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-hit-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(800);
const info = await win.evaluate(() => {
  const probeAt = (x, y) => { const el = document.elementFromPoint(x, y); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { tag: el.tagName, cls: String(el.className).slice(0, 50), x: Math.round(r.x), w: Math.round(r.width), borderLeft: cs.borderLeftWidth + ' ' + cs.borderLeftColor, borderTop: cs.borderTopWidth + ' ' + cs.borderTopColor, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor }; };
  return { edge: probeAt(279, 400), edge2: probeAt(281, 400), top: probeAt(700, 47), ink: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), border: getComputedStyle(document.documentElement).getPropertyValue('--border').trim() };
});
console.log("HIT " + JSON.stringify(info));
await app.close();