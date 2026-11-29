import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-pal-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.appearance.v2", JSON.stringify({ mode: "dark", darkTheme: "aurora-cyan", lightTheme: "camellia-white" })); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(700);
await win.click(".cb-chip.model");
await win.waitForTimeout(500);
await win.evaluate(() => document.querySelector(`.effort-stops button[data-level="high"]`)?.click());
await win.waitForTimeout(500);
await win.screenshot({ path: resolve(cwd, "../docs/audit-1.4.0/palette-dark.png") });
// 切浅色
await win.evaluate(() => { const p = JSON.parse(localStorage.getItem("hymnix.appearance.v2")); p.mode = "light"; localStorage.setItem("hymnix.appearance.v2", JSON.stringify(p)); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.waitForTimeout(1200);
for (let i = 0; i < 40; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(800);
await win.screenshot({ path: resolve(cwd, "../docs/audit-1.4.0/palette-light.png") });
console.log("DONE");
await app.close();