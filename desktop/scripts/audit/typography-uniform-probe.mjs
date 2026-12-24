/** Strict typography probe: the same role must have the same computed type on every page. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const EXPECTED = {
  title: { size: 20, line: 28 },
  lead: { size: 14, line: 22 },
  eyebrow: { size: 12, line: 18 },
  cardTitle: { size: 15, line: 22 },
  body: { size: 14, line: 22 },
  label: { size: 14, line: 22 },
  button: { size: 14, line: 20 },
  input: { size: 14, line: 20 },
  hint: { size: 12, line: 18 },
  nav: { size: 14, line: 20 },
  segmented: { size: 14, line: 20 },
  cardMeta: { size: 12, line: 18 },
};

const ROLE_SELECTORS = {
  title: ".page-head h2, .view-heading h2",
  lead: ".page-head p, .view-heading p",
  eyebrow: ".page-head > div > label, .view-heading > div > label",
  cardTitle: ".card-title, .view-page .card h3, .page .card h3, .section-heading h3, .plugin-card h3",
  body: ".empty-state span, .plugin-description, .release-item, .detail-grid > strong",
  label: ".setting-row > label",
  button: "button.btn",
  input: "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), textarea",
  hint: ".hint",
  nav: ".side-nav .side-row",
  segmented: ".segmented button, .section-tabs button strong, .tab-strip .tab, .model-tabs button",
  cardMeta: ".plugin-meta, .plugin-meta-row, .card .subtitle",
};

const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hx-type-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const failures = [];
const seen = {};
const measure = (roleSelectors) => {
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  const result = {};
  for (const [role, selector] of Object.entries(roleSelectors)) {
    const rows = [...document.querySelectorAll(selector)].filter(visible).map((el) => {
      const cs = getComputedStyle(el);
      return { size: Math.round(parseFloat(cs.fontSize) * 100) / 100, line: Math.round(parseFloat(cs.lineHeight) * 100) / 100, text: (el.textContent || "").trim().slice(0, 24), tag: el.tagName.toLowerCase(), cls: el.className && typeof el.className === "string" ? el.className.slice(0, 40) : "" };
    });
    if (rows.length) result[role] = rows;
  }
  return result;
};
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(document.querySelector(".side")), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(document.querySelector(".side-nav .side-row")), null, { timeout: 90000 });
  await win.waitForTimeout(300);
  const rows = win.locator(".side-nav .side-row");
  const count = await rows.count();
  const pages = [];
  for (let i = 0; i < count; i += 1) {
    const label = (await rows.nth(i).innerText()).trim().replace(/\s+/g, "-");
    await rows.nth(i).click(); await win.waitForTimeout(260);
    pages.push({ name: label, data: await win.evaluate(measure, ROLE_SELECTORS) });
  }
  await win.locator(".side button.side-row").last().click(); await win.waitForTimeout(300);
  pages.push({ name: "设置", data: await win.evaluate(measure, ROLE_SELECTORS) });
  for (const { name, data } of pages) {
    for (const [role, items] of Object.entries(data)) {
      const exp = EXPECTED[role];
      if (!exp) continue;
      for (const item of items) {
        if (Math.abs(item.size - exp.size) > 0.05 || Math.abs(item.line - exp.line) > 0.55) {
          failures.push({ page: name, role, expected: exp, got: item });
        }
      }
      if (!seen[role]) seen[role] = new Set();
      for (const item of items) seen[role].add(item.size + "/" + item.line);
    }
    console.log(name, Object.entries(data).map(([role, items]) => role + "=" + [...new Set(items.map((x) => x.size + "/" + x.line))].join(",")).join("  "));
  }
  if (failures.length) {
    console.log("FAIL: typography roles drifted (" + failures.length + ")");
    for (const f of failures.slice(0, 40)) console.log("  " + JSON.stringify(f));
    process.exitCode = 1;
  } else {
    console.log("PASS: typography roles match across " + pages.length + " pages " + JSON.stringify(Object.fromEntries(Object.entries(seen).map(([role, set]) => [role, [...set]]))));
  }
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
