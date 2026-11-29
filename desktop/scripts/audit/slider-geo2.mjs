import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-geo2-")), "."], cwd, env });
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
const geo = await win.evaluate(() => {
  const wrap = document.querySelector(".effort-slider-wrap");
  const track = document.querySelector(".effort-track");
  const fill = document.querySelector(".effort-fill");
  const thumb = document.querySelector(".effort-thumb");
  const r = (el) => el ? el.getBoundingClientRect().toJSON() : null;
  const cs = (el) => el ? getComputedStyle(el) : null;
  return {
    wrap: r(wrap), track: r(track), fill: r(fill), thumb: r(thumb),
    thumbLeft: cs(thumb)?.left, thumbMargin: cs(thumb)?.marginLeft, thumbWidth: cs(thumb)?.width,
    fillWidth: fill?.style.width, level: wrap?.getAttribute('data-level'),
  };
});
console.log("GEO " + JSON.stringify(geo));
await app.close();