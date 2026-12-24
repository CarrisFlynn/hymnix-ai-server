/** Command palette probe: all sidebar pages and settings sections are searchable and open correctly. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-palette-pages-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([{ id: "probe-copy-session", name: "Probe Copy", createdAt: "2026-12-24T00:00:00.000Z", updatedAt: "2026-12-24T00:00:01.000Z", count: 2, model: "", draft: "", pinned: false, messages: [{ role: "user", content: "Hello clipboard" }, { role: "assistant", content: "Copied answer" }] }])); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const openPalette = async (query) => {
    let opened = false;
    for (let attempt = 0; attempt < 4 && !opened; attempt += 1) {
      await win.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyK", key: "k", ctrlKey: true, bubbles: true, cancelable: true })));
      try { await win.waitForSelector(".palette-input", { timeout: 1500 }); opened = true; } catch { await win.waitForTimeout(250); }
    }
    if (!opened) throw new Error("palette did not open");
    await win.locator(".palette-input").fill(query);
    await win.waitForTimeout(180);
    return win.locator(".palette-item").allInnerTexts();
  };
  let entries = await openPalette("上下文");
  if (!entries.some((text) => text.includes("上下文"))) problems.push("palette missing Context page: " + entries.join(" | "));
  await win.locator(".palette-input").press("Enter"); await win.waitForTimeout(200);
  let active = await win.locator(".side-row.active").first().innerText().catch(() => "");
  if (!active.includes("上下文")) problems.push("palette Context did not activate: " + active);
  entries = await openPalette("监控");
  if (!entries.some((text) => text.includes("监控"))) problems.push("palette missing Monitor page: " + entries.join(" | "));
  await win.locator(".palette-input").press("Enter"); await win.waitForTimeout(200);
  active = await win.locator(".side-row.active").first().innerText().catch(() => "");
  if (!active.includes("监控")) problems.push("palette Monitor did not activate: " + active);
  entries = await openPalette("共享");
  if (!entries.some((text) => text.includes("共享"))) problems.push("palette missing Sharing page: " + entries.join(" | "));
  await win.locator(".palette-input").press("Enter"); await win.waitForTimeout(250);
  const sharingSummary = await win.locator(".sharing-summary").innerText().catch(() => "");
  if (!sharingSummary.includes("网关版本") || !sharingSummary.includes("1.7.0")) problems.push("sharing summary missing gateway version: " + sharingSummary.slice(0, 160));
  entries = await openPalette("图像与视频");
  let settingsHit = win.locator(".palette-item").filter({ hasText: "设置 · 图像与视频" }).first();
  if (!(await settingsHit.count())) problems.push("palette missing settings section hit: " + entries.join(" | "));
  else { await settingsHit.click(); await win.waitForTimeout(250); }
  const settingsActive = await win.locator(".settings-nav button.active").innerText().catch(() => "");
  if (settingsActive !== "图像与视频") problems.push("palette settings section did not activate: " + settingsActive);
  const settingsSearch = win.locator('.settings-search input[aria-label="搜索设置"]');
  const allSettingsSections = await win.locator(".settings-nav button").allInnerTexts();
  await settingsSearch.fill("图像");
  await win.waitForTimeout(120);
  const filteredSettingsSections = await win.locator(".settings-nav button").allInnerTexts();
  if (!filteredSettingsSections.length || filteredSettingsSections.length >= allSettingsSections.length) problems.push("settings search did not filter navigation: " + filteredSettingsSections.join(" | "));
  await settingsSearch.dispatchEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
  await win.waitForTimeout(120);
  const settingsSearchValue = await settingsSearch.inputValue();
  const restoredSettingsSections = await win.locator(".settings-nav button").allInnerTexts();
  if (settingsSearchValue !== "") problems.push("settings Escape did not clear search: " + JSON.stringify(settingsSearchValue));
  if (restoredSettingsSections.join(" | ") !== allSettingsSections.join(" | ")) problems.push("settings Escape did not restore all navigation sections: " + restoredSettingsSections.join(" | "));
  await settingsSearch.fill("图像 视频");
  await win.waitForTimeout(120);
  const fuzzySettingsSections = await win.locator(".settings-nav button").allInnerTexts();
  if (!fuzzySettingsSections.includes("图像与视频") || fuzzySettingsSections.length >= allSettingsSections.length) problems.push("settings search did not fuzzy-match split terms: " + fuzzySettingsSections.join(" | "));
  await settingsSearch.fill("");
  await win.waitForTimeout(120);
  await win.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", code: "KeyF", ctrlKey: true, bubbles: true, cancelable: true })));
  await win.waitForTimeout(120);
  const focusLabel = await win.evaluate(() => document.activeElement?.getAttribute("aria-label") || "");
  if (focusLabel !== "搜索设置") problems.push("settings Ctrl+F did not focus search: " + focusLabel);
  await win.evaluate(() => { window.__copiedMarkdown = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__copiedMarkdown = text; } } }); });
  entries = await openPalette("复制会话为 Markdown");
  if (!entries.some((text) => text.includes("复制会话为 Markdown"))) problems.push("palette missing copy Markdown action: " + entries.join(" | "));
  else { await win.locator(".palette-item").filter({ hasText: "复制会话为 Markdown" }).first().click(); await win.waitForTimeout(300); }
  const copied = await win.evaluate(() => window.__copiedMarkdown || "");
  if (!copied.includes("Hello clipboard") || !copied.includes("Copied answer")) problems.push("copy Markdown did not reach clipboard: " + copied.slice(0, 120));
  entries = await openPalette("刷新网关");
  if (!entries.some((text) => text.includes("刷新网关"))) problems.push("palette missing refresh gateway action: " + entries.join(" | "));
  entries = await openPalette("重启网关");
  if (!entries.some((text) => text.includes("重启网关"))) problems.push("palette missing restart gateway action: " + entries.join(" | "));
  entries = await openPalette("复制上一条回复");
  if (!entries.some((text) => text.includes("复制上一条回复"))) problems.push("palette missing copy last reply action: " + entries.join(" | "));
  entries = await openPalette("导出为 JSON");
  if (!entries.some((text) => text.includes("导出为 JSON"))) problems.push("palette missing export JSON action: " + entries.join(" | "));
  entries = await openPalette("导出为 HTML");
  if (!entries.some((text) => text.includes("导出为 HTML"))) problems.push("palette missing export HTML action: " + entries.join(" | "));
  await win.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })));
  await win.waitForTimeout(120);
  entries = await openPalette("cxt");
  if (!entries.some((text) => text.includes("上下文"))) problems.push("palette fuzzy subsequence missing Context page: " + entries.join(" | "));
  await win.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })));
  await win.waitForTimeout(120);
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: palette pages probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: command palette finds Context/Monitor/Sharing pages and jumps to settings sections");
