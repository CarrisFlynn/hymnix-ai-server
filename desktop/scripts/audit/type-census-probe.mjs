/** Exhaustive type + control census over every page, settings tab and secondary state. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hx-type-census-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const OK_TYPE = new Set(["12/18", "14/20", "14/22", "15/22", "20/28", "22/28", "32/40", "34/46", "14/24", "12/20", "18/24"]);
const OK_WEIGHT = new Set(["400", "500", "600"]);
const scan = () => {
  const OK_TYPE = new Set(["12/18", "14/20", "14/22", "15/22", "20/28", "22/28", "32/40", "34/46", "14/24", "12/20", "18/24"]);
  const OK_WEIGHT = new Set(["400", "500", "600"]);
  const visible = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && s.display !== "none" && parseFloat(s.opacity) !== 0; };
  const role = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const bad = new Map();
  for (const el of document.querySelectorAll("body *")) {
    if (el.children.length) continue;
    if (el.closest("[aria-hidden=\"true\"], .xterm, script, style, svg, canvas")) continue;
    const text = (el.textContent || "").trim(); if (!text) continue;
    if (/^[\p{P}\p{S}\p{Z}\s]+$/u.test(text)) continue; // icon glyphs and separators are not interface copy
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const fs = (parseFloat(cs.fontSize) || 0).toFixed(2).replace(/\.00$/, "");
    const lh = cs.lineHeight === "normal" ? "normal" : (parseFloat(cs.lineHeight) || 0).toFixed(2).replace(/\.00$/, "");
    const wt = String(cs.fontWeight);
    if (!OK_TYPE.has(fs + "/" + lh) || !OK_WEIGHT.has(wt)) {
      const key = fs + "/" + lh + " w" + wt + " " + role(el);
      if (!bad.has(key)) bad.set(key, role(el) + " 「" + text.slice(0, 22).replace(/\n/g, " ") + "」");
    }
  }
  const controls = [];
  const controlSelectors = ".view-page input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=file]), .page input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=file]), .view-page select, .page select";
  for (const el of document.querySelectorAll(controlSelectors)) {
    if (!visible(el)) continue; const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (Math.abs(r.height - 36) > 0.6 || cs.borderRadius !== "8px") controls.push("control " + role(el) + " h=" + r.height.toFixed(1) + " r=" + cs.borderRadius);
  }
  for (const el of document.querySelectorAll(".view-page textarea, .page textarea")) {
    if (!visible(el)) continue; const cs = getComputedStyle(el); if (cs.borderRadius !== "8px" || el.getBoundingClientRect().height < 83) controls.push("textarea " + role(el) + " h=" + el.getBoundingClientRect().height.toFixed(1) + " r=" + cs.borderRadius);
  }
  for (const el of document.querySelectorAll(".btn")) { if (!visible(el)) continue; const cs = getComputedStyle(el); if (String(cs.fontWeight) !== "500") controls.push("button " + el.textContent.trim().slice(0, 16) + " weight=" + cs.fontWeight); }
  const pageTitle = document.querySelector(".page-head:not(.chat-head) h2");
  if (pageTitle) { const s = getComputedStyle(pageTitle); if (s.fontSize !== "20px" || s.lineHeight !== "28px" || s.fontWeight !== "600") controls.push("page title " + s.fontSize + "/" + s.lineHeight + " w" + s.fontWeight); }
  const nav = document.querySelector(".side-foot .side-row");
  if (nav) { const s = getComputedStyle(nav); if (s.fontSize !== "14px" || s.lineHeight !== "20px") controls.push("settings nav row " + s.fontSize + "/" + s.lineHeight); }
  const status = document.querySelector(".statusbar");
  if (status) { const s = getComputedStyle(status); if (s.fontSize !== "12px" || s.lineHeight !== "18px") controls.push("statusbar " + s.fontSize + "/" + s.lineHeight); }
  return { bad: [...bad.entries()].map(([k, v]) => k + " :: " + v), controls };
};
const problems = [];
try {
  const win = await app.firstWindow(); await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  async function setLang(lang) {
    await win.evaluate((value) => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", value); localStorage.setItem("hymnix.surface", "orbit"); }, lang);
    await win.reload(); await win.waitForFunction(() => Boolean(document.querySelector(".side-nav .side-row")), null, { timeout: 90000 }); await win.waitForTimeout(350);
  }
  async function collect(state) {
    const data = await win.evaluate(scan);
    for (const line of data.bad) problems.push(state + " | type " + line);
    for (const line of data.controls) problems.push(state + " | " + line);
  }
  for (const lang of ["zh", "en"]) {
    await setLang(lang);
    await collect(lang + " / landing");
    const greeting = await win.locator(".chat-landing-head h2").first().evaluate((el) => { const s = getComputedStyle(el); return { family: s.fontFamily, size: s.fontSize, line: s.lineHeight, weight: s.fontWeight, text: el.textContent.trim() }; });
    if (lang === "zh") {
      if (!greeting.family.includes("Noto Sans SC") || greeting.size !== "34px" || greeting.line !== "46px" || greeting.weight !== "500") problems.push("zh greeting typography " + JSON.stringify(greeting));
    } else if (!greeting.family.includes("Source Serif 4") || greeting.size !== "32px" || greeting.line !== "40px" || greeting.weight !== "400") problems.push("en greeting typography " + JSON.stringify(greeting));
    const rows = win.locator(".side-nav .side-row"); const count = await rows.count();
    for (let i = 0; i < count; i += 1) { await rows.nth(i).click(); await win.waitForTimeout(240); await collect(lang + " / page-" + (i + 1)); }
    await win.locator(".side button.side-row").last().click(); await win.waitForTimeout(300); await collect(lang + " / settings-general");
    const sections = win.locator(".settings-nav button"); const sectionCount = await sections.count();
    for (let i = 1; i < sectionCount; i += 1) { await sections.nth(i).click(); await win.waitForTimeout(240); await collect(lang + " / settings-" + (i + 1)); }
    await rows.nth(0).click(); await win.waitForTimeout(300);
    const discover = win.locator(".models-page .tab").filter({ hasText: lang === "zh" ? /^发现$/ : /^Discover$/ }).first();
    if (await discover.count()) { await discover.click(); await win.waitForTimeout(320); await collect(lang + " / discover"); } else problems.push(lang + " discover tab missing");
    const cloud = win.locator(".models-page .section-tabs button").nth(1);
    if (await cloud.count()) { await cloud.click(); await win.waitForTimeout(260); const add = win.locator("button").filter({ hasText: lang === "zh" ? /添加供应商/ : /Add provider/ }).first(); if (await add.count()) { await add.click(); await win.waitForTimeout(320); await collect(lang + " / provider-form"); } else problems.push(lang + " add provider button missing"); } else problems.push(lang + " cloud tab missing");
  }
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: type or control drift (" + problems.length + ")"); for (const p of problems.slice(0, 40)) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: every visible text run and form control follows the shared type and geometry grid (zh + en)");