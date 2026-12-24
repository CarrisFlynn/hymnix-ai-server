/** Capture every sidebar page in Chinese for visual review. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const cwd = resolve(process.cwd());
const out = resolve(cwd, "..", "docs", "redesign-1.7.0", "zh-pages");
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(resolve(tmpdir(), "hx-zh-pages-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "99.99.99");
    localStorage.setItem("hymnix.lang", "zh");
    localStorage.setItem("hymnix.surface", "orbit");
    localStorage.setItem("hymnix.surface", "ai");
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector(".side-nav .side-row")), null, { timeout: 90000 });
  await win.waitForTimeout(450);
  await win.screenshot({ path: resolve(out, "00-ai-landing.png") });
  await win.locator(".surface-switch-btn").nth(1).click();
  await win.waitForTimeout(250);
  const rows = win.locator(".side-nav .side-row");
  const count = await rows.count();
  for (let i = 0; i < count; i += 1) {
    const label = (await rows.nth(i).innerText()).trim().replace(/\s+/g, "-");
    await rows.nth(i).click();
    await win.waitForTimeout(450);
    await win.screenshot({ path: resolve(out, String(i + 1).padStart(2, "0") + "-" + label + ".png") });
    console.log("captured", i + 1, label);
  }
  await win.locator(".side button.side-row").last().click();
  await win.waitForTimeout(450);
  await win.screenshot({ path: resolve(out, "10-设置.png") });
  console.log("captured settings");
} finally {
  try { await app.close(); } catch {}
  rmSync(profile, { recursive: true, force: true });
}
