import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-c131-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.reduceMotion","0"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.setViewportSize({ width: 1440, height: 1000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  await win.evaluate(() => window.__hymnixDev.navigate("Changelog"));
  await win.waitForTimeout(900);
  const info = await win.evaluate(() => {
    const cards = [...document.querySelectorAll(".release-card")];
    const c = cards.find((el) => el.querySelector(".release-version")?.textContent?.includes("1.3.1"));
    if (!c) return { found: false, versions: cards.map((x) => x.querySelector(".release-version")?.textContent) };
    c.scrollIntoView({ block: "start" });
    return { found: true, headline: c.querySelector(".release-headline")?.textContent, items: [...c.querySelectorAll("li")].map((li) => li.textContent.slice(0, 60)) };
  });
  console.log("C131 " + JSON.stringify(info));
  await win.waitForTimeout(600);
  await win.screenshot({ path: resolve(cwd, "../docs/audit-1.4.0/changelog-131.png") });
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}