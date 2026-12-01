import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-clog2-'));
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
  await win.waitForTimeout(800);
  const geo = await win.evaluate(() => {
    const page = document.querySelector(".changelog-page");
    const head = document.querySelector(".changelog-head");
    const card = document.querySelector(".release-card");
    const pill = document.querySelector(".release-version");
    const r = (el) => el ? el.getBoundingClientRect().toJSON() : null;
    const cs = (el) => el ? { pad: getComputedStyle(el).padding, margin: getComputedStyle(el).margin, maxW: getComputedStyle(el).maxWidth, display: getComputedStyle(el).display } : null;
    return { page: r(page), pageCss: cs(page), head: r(head), card: r(card), cardCss: cs(card), headCss: cs(document.querySelector(".release-card-head")), listCss: cs(document.querySelector(".release-list")), pill: r(pill) };
  });
  console.log("GEO " + JSON.stringify(geo));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}