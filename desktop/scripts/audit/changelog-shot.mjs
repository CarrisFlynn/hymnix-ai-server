import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-clog-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.reduceMotion","0"); localStorage.setItem("hymnix.appearance.v2", JSON.stringify({ mode: "dark", darkTheme: "aurora-cyan", lightTheme: "camellia-white" })); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.setViewportSize({ width: 1440, height: 1000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  await win.evaluate(() => window.__hymnixDev.navigate("Changelog"));
  await win.waitForTimeout(1000);
  console.log("CARDS " + JSON.stringify(await win.evaluate(() => ({ cards: document.querySelectorAll(".release-card").length, first: document.querySelector(".release-version")?.textContent, headline: document.querySelector(".release-headline")?.textContent, sections: [...document.querySelectorAll(".release-section h4")].map((h) => h.textContent) }))));
  await win.screenshot({ path: resolve(cwd, "../docs/audit-1.4.0/changelog-page.png") });
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}