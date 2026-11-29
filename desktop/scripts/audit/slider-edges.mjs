import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-edge-")), "."], cwd, env });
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
const measure = () => win.evaluate(() => {
  const w = document.querySelector(".effort-slider-wrap").getBoundingClientRect();
  const t = document.querySelector(".effort-thumb").getBoundingClientRect();
  return { level: document.querySelector('.effort-slider-wrap').getAttribute('data-level'), overLeft: Math.round((w.left - t.left) * 100) / 100, overRight: Math.round((t.right - w.right) * 100) / 100 };
});
console.log("AT_LOW " + JSON.stringify(await measure()));
// 拖到最右
const box = await (await win.$('.effort-slider-wrap')).boundingBox();
await win.mouse.move(box.x + 20, box.y + box.height / 2);
await win.mouse.down();
await win.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 6 });
await win.waitForTimeout(200);
console.log("AT_HIGH " + JSON.stringify(await measure()));
await win.mouse.up();
await app.close();