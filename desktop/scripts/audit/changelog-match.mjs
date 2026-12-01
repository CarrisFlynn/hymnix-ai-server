import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-clog3-'));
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
  await win.waitForTimeout(700);
  const info = await win.evaluate(() => {
    const el = document.querySelector(".release-card-head");
    const hits = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        if (!rule.selectorText) continue;
        let match = false; try { match = el.matches(rule.selectorText); } catch { continue; }
        if (!match) continue;
        const pad = rule.style && (rule.style.padding || rule.style.paddingLeft || rule.style.paddingInline);
        if (pad) hits.push({ sel: rule.selectorText.slice(0, 80), pad });
      }
    }
    return { cls: el.className, tag: el.tagName, computed: getComputedStyle(el).padding, hits };
  });
  console.log("MATCH " + JSON.stringify(info));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}