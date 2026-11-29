import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-slider-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(700);
await win.click(".cb-chip.model");
await win.waitForTimeout(800);
const panel = await win.$('.model-panel');
console.log('PANEL ' + Boolean(panel));
const slider = await win.$('.effort-slider-wrap');
console.log('SLIDER_PRESENT ' + Boolean(slider));
if (slider) {
  const b = await slider.boundingBox();
  const info = await win.evaluate(() => ({ cls: document.querySelector('.effort-slider-wrap')?.className, html: document.querySelector('.effort-slider-wrap')?.outerHTML.slice(0, 300) }));
  console.log("DOM " + JSON.stringify(info));
  await win.mouse.move(b.x + b.width * 0.12, b.y + b.height / 2);
  await win.mouse.down();
  await win.mouse.move(b.x + b.width * 0.78, b.y + b.height / 2, { steps: 10 });
  await win.waitForTimeout(500);
  const all = await win.evaluate(() => [...document.querySelectorAll(".effort-slider-wrap")].map((w) => { const f = w.querySelector(".effort-fill"); const t = w.querySelector(".effort-thumb"); return { level: w.getAttribute("data-level"), valuenow: w.getAttribute("aria-valuenow"), fill: f?.style.width, thumb: t?.style.left, rect: w.getBoundingClientRect().toJSON() }; }));
  console.log("ALL " + JSON.stringify(all));
  const st = await win.evaluate(() => { const w = document.querySelector('.effort-slider-wrap'); const e = document.querySelector('.effort-energy'); const stars = document.querySelectorAll('.effort-star').length; return { level: w?.getAttribute('data-level'), energy: e ? getComputedStyle(e).opacity : null, stars, label: document.querySelector('.mp-level')?.textContent, labelColor: getComputedStyle(document.querySelector('.mp-level')).color }; });
  console.log("STATE " + JSON.stringify(st));
  const p = await panel.boundingBox();
  await win.screenshot({ path: resolve(cwd, '../docs/audit-1.4.0/slider-crop.png'), clip: { x: p.x - 8, y: p.y - 8, width: p.width + 16, height: p.height + 16 } });
  await win.mouse.up();
}
await app.close();