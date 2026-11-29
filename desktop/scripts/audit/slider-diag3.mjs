import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-diag3-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(600);
await win.click(".cb-chip.model");
await win.waitForTimeout(600);
const snap = () => win.evaluate(() => {
  const wrap = document.querySelector(".effort-slider-wrap").getBoundingClientRect();
  const fill = document.querySelector(".effort-fill");
  const fillRect = fill.getBoundingClientRect();
  const stars = [...document.querySelectorAll(".effort-star")];
  const dots = [...document.querySelectorAll(".effort-star-dot")];
  const anims = dots.flatMap((d) => d.parentElement.getAnimations()).map((a) => ({ state: a.playState, t: Math.round(a.currentTime || 0) }));
  return {
    level: document.querySelector(".effort-slider-wrap").getAttribute("data-level"),
    overRight: Math.round((fillRect.right - wrap.right) * 100) / 100,
    fillRadius: getComputedStyle(fill).borderRadius,
    stars: stars.length, dots: dots.length,
    starsOpacity: stars[0] ? getComputedStyle(stars[0].parentElement).opacity : null,
    anims: anims.slice(0, 3),
  };
});
for (const key of ['low', 'medium', 'high']) {
  await win.evaluate(([k]) => document.querySelector(`.effort-stops button[data-level="${k}"]`)?.click(), [key]);
  await win.waitForTimeout(400);
  const a = await snap();
  await win.waitForTimeout(400);
  const b = await snap();
  console.log("LVL " + key + " " + JSON.stringify({ ...a, animTimeChanged: a.anims[0] && b.anims[0] ? a.anims[0].t !== b.anims[0].t : null }));
}
await app.close();