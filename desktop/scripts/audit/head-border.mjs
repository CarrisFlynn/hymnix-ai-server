import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-head-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(700);
const info = await win.evaluate(() => {
  const head = document.querySelector(".chat-head");
  const cs = getComputedStyle(head);
  const main = document.querySelector(".main"); const ms = getComputedStyle(main);
  return { headBorder: cs.borderBottomWidth + ' ' + cs.borderBottomStyle + ' ' + cs.borderBottomColor, mainBorder: ms.borderLeftWidth + ' ' + ms.borderLeftColor, mainShadow: ms.boxShadow.slice(0, 60) };
});
console.log("HEAD " + JSON.stringify(info));
await app.close();