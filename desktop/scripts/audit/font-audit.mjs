import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), "hx-font-audit-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const probe = () => {
  const pick = (sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); return { text: (el.textContent || "").trim().slice(0, 28), size: cs.fontSize, line: cs.lineHeight, weight: cs.fontWeight }; };
  return {
    h2: pick(".page-head h2, .view-heading h2"),
    lead: pick(".page-head p, .view-heading p"),
    eyebrow: pick(".page-head label, .view-heading label"),
    cardTitle: pick(".card-title, .card h3"),
    body: pick(".page p, .page .subtitle, .view-page p"),
    label: pick(".setting-row > label"),
    btn: pick("button.btn"),
    input: pick("input:not([type=hidden]), textarea"),
    nav: pick(".side-nav .side-row"),
    session: pick(".side-session"),
  };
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
  for (let i = 0; i < count; i += 1) { const label = (await rows.nth(i).innerText()).trim().replace(/\s+/g, "-"); await rows.nth(i).click(); await win.waitForTimeout(250); console.log(label, JSON.stringify(await win.evaluate(probe))); }
  await win.locator(".side button.side-row").last().click(); await win.waitForTimeout(250); console.log("设置", JSON.stringify(await win.evaluate(probe)));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
