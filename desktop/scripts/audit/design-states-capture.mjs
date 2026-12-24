/** Capture secondary states (Discover, Appearance, Shortcuts) in Chinese. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const cwd = resolve(process.cwd());
const out = resolve(cwd, "..", "docs", "redesign-1.7.0", "zh-pages");
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(resolve(tmpdir(), "hx-zh-states-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector(".side-nav .side-row")), null, { timeout: 90000 });
  await win.waitForTimeout(350);
  await win.locator(".side-nav .side-row").filter({ hasText: "模型" }).first().click();
  await win.waitForTimeout(350);
  await win.locator(".models-page .tab, .models-page .section-tabs button, .models-page button").filter({ hasText: /^发现$/ }).first().click();
  await win.waitForTimeout(500);
  await win.screenshot({ path: resolve(out, "11-模型发现.png") }); console.log("captured discover");
  await win.locator(".side button.side-row").last().click();
  await win.waitForTimeout(350);
  await win.locator(".settings-nav button").filter({ hasText: /^外观$/ }).first().click();
  await win.waitForTimeout(350);
  await win.screenshot({ path: resolve(out, "12-设置外观.png") }); console.log("captured appearance");
  await win.locator(".settings-nav button").filter({ hasText: /^快捷键$/ }).first().click();
  await win.waitForTimeout(350);
  await win.screenshot({ path: resolve(out, "13-设置快捷键.png") }); console.log("captured shortcuts");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }