/** Real Electron geometry check: the DSH-style conversation header and tabs must line up. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hx-header-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  await win.evaluate(() => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "99.99.99");
    localStorage.setItem("hymnix.lang", "zh");
    localStorage.setItem("hymnix.surface", "orbit");
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector(".chat-head")), null, { timeout: 90000 });
  await win.waitForTimeout(500);
  const m = await win.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const head = box(document.querySelector(".chat-head"));
    const textBox = (el) => { const range = document.createRange(); range.selectNodeContents(el); const r = range.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
    const brandName = document.querySelector(".side-brand-name");
    const brandVersion = document.querySelector(".side-brand-version");
    const brand = { name: textBox(brandName), version: textBox(brandVersion) };
    const navRows = [...document.querySelectorAll(".side-nav .side-row")];
    const nav = { count: navRows.length, visible: navRows.every((el) => { const r = el.getBoundingClientRect(); return r.height > 20 && getComputedStyle(el).visibility !== "hidden"; }) };
    const title = box(document.querySelector(".chat-title-row"));
    const tabs = box(document.querySelector(".chat-tabs"));
    const buttons = [...document.querySelectorAll(".chat-tabs button")].map((el) => {
      const r = box(el); const range = document.createRange(); range.selectNodeContents(el); const text = range.getBoundingClientRect(); const cs = getComputedStyle(el);
      return { text: el.textContent.trim(), ...r, textTop: text.top, textBottom: text.bottom, fontSize: cs.fontSize, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, display: cs.display, alignItems: cs.alignItems };
    });
    const loadedFonts = [...document.fonts].filter((face) => face.status === "loaded" && /Noto (Sans|Serif) SC/.test(face.family)).map((face) => face.family);
    const greeting = document.querySelector(".chat-landing-head h2");
    const gs = greeting ? getComputedStyle(greeting) : null;
    const cjk = { greeting: greeting?.textContent || "", family: gs?.fontFamily || "", size: gs?.fontSize || "", lineHeight: gs?.lineHeight || "", fonts: [...new Set(loadedFonts)], navClip: navRows.filter((el) => el.scrollWidth > el.clientWidth + 1).length };
    return { head, title, tabs, buttons, brand, nav, cjk };
  });
  const problems = [];
  const near = (a, b, tolerance = 0.75) => Math.abs(a - b) <= tolerance;
  const expectLeft = m.head.left + 20;
  if (!near(m.head.height, 76)) problems.push("header height is " + m.head.height + " not 76");
  if (!near(m.title.left, expectLeft)) problems.push("title row left " + m.title.left + " vs " + expectLeft);
  if (!near(m.tabs.left, expectLeft)) problems.push("tabs left " + m.tabs.left + " vs " + expectLeft);
  if (!near(m.title.width, m.tabs.width)) problems.push("title/tabs widths differ");
  if (!near(m.title.top, m.head.top + 9)) problems.push("title row top " + m.title.top + " vs " + (m.head.top + 9));
  if (!near(m.tabs.top, m.title.bottom)) problems.push("tabs top " + m.tabs.top + " vs title bottom " + m.title.bottom);
  if (m.tabs.bottom > m.head.bottom - 0.5) problems.push("tabs overflow header: " + m.tabs.bottom + " > " + (m.head.bottom - 0.5));
  if (!near(m.tabs.height, 35)) problems.push("tabs height is " + m.tabs.height + " not 35");
  const brandDelta = ((m.brand.name.top + m.brand.name.bottom) / 2) - ((m.brand.version.top + m.brand.version.bottom) / 2);
  if (Math.abs(brandDelta) > 0.75) problems.push("brand name/version centers differ by " + brandDelta.toFixed(2) + "px");
  if (m.nav.count !== 10 || !m.nav.visible) problems.push("global nav is not fully expanded: " + JSON.stringify(m.nav));
  if (m.buttons.length !== 4) problems.push("expected 4 Orbit tabs, got " + m.buttons.length);
  const first = m.buttons[0];
  for (const button of m.buttons) {
    if (!near(button.top, first.top, 0.25) || !near(button.bottom, first.bottom, 0.25)) problems.push(button.text + " vertical box differs");
    if (!near((button.textTop + button.textBottom) / 2, (first.textTop + first.textBottom) / 2, 0.5)) problems.push(button.text + " text baseline differs");
    if (!near(parseFloat(button.paddingTop), 0, 0.25) || !near(parseFloat(button.paddingBottom), 0, 0.25)) problems.push(button.text + " still carries uneven padding");
    if (button.display !== "flex" || button.alignItems !== "center") problems.push(button.text + " is not flex-centered");
  }
  for (let i = 1; i < m.buttons.length; i += 1) {
    const gap = m.buttons[i].left - m.buttons[i - 1].right;
    if (!near(gap, 24, 0.5)) problems.push("tab gap " + i + " is " + gap + " not 24");
  }
  if (!m.cjk.fonts.includes("Noto Sans SC")) problems.push("bundled Noto Sans SC did not load: " + JSON.stringify(m.cjk.fonts));
  if (!m.cjk.family.includes("Noto Sans SC")) problems.push("Chinese greeting is not using Noto Sans SC: " + m.cjk.family);
  if (m.cjk.greeting !== "今天想做点什么？") problems.push("Chinese greeting copy changed: " + m.cjk.greeting);
  if (!near(parseFloat(m.cjk.size), 34, 0.5) || !near(parseFloat(m.cjk.lineHeight), 46, 0.5)) problems.push("Chinese greeting typography drifted: " + m.cjk.size + "/" + m.cjk.lineHeight);
  if (m.cjk.navClip > 0) problems.push(m.cjk.navClip + " sidebar labels clip in Chinese");
  const ok = problems.length === 0;
  console.log((ok ? "PASS" : "FAIL") + ": header and tabs align " + JSON.stringify({ headHeight: m.head.height, left: m.title.left, tabTop: m.tabs.top, tabBottom: m.tabs.bottom, brandDelta: Number(brandDelta.toFixed(2)), nav: m.nav, labels: m.buttons.map((b) => b.text), zh: m.cjk }));
  if (!ok) { console.log("HEADER_PROBLEMS " + JSON.stringify(problems)); console.log(JSON.stringify(m)); process.exitCode = 1; }
} finally {
  try { await app.close(); } catch { /* already gone */ }
  rmSync(profile, { recursive: true, force: true });
}

